import { Liquid, TagToken, Context, Emitter } from "liquidjs";
import { ImagePluginConfig, defaultConfig } from "./config.js";
import { ImageStore, ImageRequest } from "./store.js";
import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape characters that are unsafe inside HTML attribute values. */
function escapeHtml(str: string): string {
    return str
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

type Dimensions = { width: number; height: number };

function parseAspectRatio(aspectRatio: string): Dimensions | undefined {
    const parts = aspectRatio.split(':');
    if (parts.length !== 2) {
        console.warn(`[vite-plugin-liquid-image] Invalid aspect ratio format: "${aspectRatio}". Expected W:H (e.g. 16:9).`);
        return undefined;
    }
    const w = parseInt(parts[0], 10);
    const h = parseInt(parts[1], 10);
    if (isNaN(w) || isNaN(h)) return undefined;
    if (w <= 0 || h <= 0) return undefined;
    return { width: w, height: h };
}

/** Limit both axes before emitting the filename and srcset width for a cover crop. */
function presetDimensions(width: number, aspectRatio: string | undefined, native: Dimensions | undefined, allowUpscale: boolean) {
    const ratio = aspectRatio ? parseAspectRatio(aspectRatio) : native;
    if (!allowUpscale && native) {
        width = Math.min(width, native.width);
        if (ratio && width * ratio.height > native.height * ratio.width) {
            return { width: Math.max(1, Math.round(native.height * ratio.width / ratio.height)), height: native.height };
        }
    }
    return { width, height: ratio ? Math.round(width * ratio.height / ratio.width) : undefined };
}

/** Pick the best non-modern format for the fallback <img> tag. */
function pickFallbackFormat(formats: string[]): string {
    if (formats.includes('jpg')) return 'jpg';
    if (formats.includes('png')) return 'png';
    return 'webp';
}

/** Safely parse an integer, returning undefined for NaN / non-numeric. */
function safeParseInt(value: string | undefined): number | undefined {
    if (!value) return undefined;
    const n = parseInt(value, 10);
    return isNaN(n) || n <= 0 ? undefined : n;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ImageTagContext {
    src: string;
    isSrcVariable: boolean;
    attributes: Record<string, string>;
    unquotedKeys: Set<string>;
}

// ---------------------------------------------------------------------------
// Liquid tag factory
// ---------------------------------------------------------------------------

export function imageTag(config: ImagePluginConfig = {}, providedStore?: ImageStore) {
    const baseDir = config.baseDir || defaultConfig.baseDir || process.cwd();
    const finalConfig = { ...defaultConfig, ...config, baseDir };
    const store = providedStore || new ImageStore();

    // Per-plugin-instance cache so metadata is read from disk only once per file,
    // avoiding global multi-tenant leaks.
    const dimensionCache = new Map<string, Dimensions>();

    if (finalConfig.widths.some(w => w <= 0) || finalConfig.multipliers.some(m => m <= 0)) {
        console.warn("[vite-plugin-liquid-image] Warning: Configured widths or multipliers contain zero or negative values.");
    }

    return function (this: Liquid) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const engine = this;
        this.registerTag(finalConfig.tagName, {
            parse(token: TagToken) {
                const self = this as unknown as ImageTagContext;
                const argsString = token.args.trim();

                self.attributes = {};
                self.unquotedKeys = new Set<string>();

                // 1. Extract the positional src first (quoted or unquoted),
                //    then determine the remaining string for attribute parsing.
                const quotedMatch = argsString.match(/^(?:'|")([^'"]+)(?:'|")/);
                let remaining: string;

                if (quotedMatch) {
                    // Quoted positional: "path/to/image.jpg" or 'path/to/image.jpg'
                    self.src = quotedMatch[1];
                    self.isSrcVariable = false;
                    remaining = argsString.slice(quotedMatch[0].length).trim();
                } else {
                    // Unquoted positional: could be a variable, a path, or a Liquid expression.
                    // Find the boundary: the first key=value pattern marks where attributes begin.
                    const attrStart = argsString.search(/(?:^|\s)[a-zA-Z_][a-zA-Z0-9_-]*=(?:"|'|[^\s])/);

                    if (attrStart > 0) {
                        self.src = argsString.slice(0, attrStart).trim();
                        self.isSrcVariable = true;
                        remaining = argsString.slice(attrStart).trim();
                    } else if (attrStart === 0) {
                        // No positional argument — all key=value pairs
                        self.src = '';
                        self.isSrcVariable = false;
                        remaining = argsString;
                    } else {
                        // No attributes found — entire string is the src expression
                        self.src = argsString;
                        self.isSrcVariable = true;
                        remaining = '';
                    }
                }

                // 2. Parse key=value attributes from the remaining string
                if (remaining) {
                    const attrRegex = /([a-zA-Z_][a-zA-Z0-9_-]*)=(?:"([^"\\]*)"|'([^'\\]*)'|([^\s'"{}]+))/g;
                    let match;

                    while ((match = attrRegex.exec(remaining)) !== null) {
                        const key = match[1];
                        const val = match[2] ?? match[3] ?? match[4] ?? "";
                        const isUnquoted = match[4] !== undefined;

                        self.attributes[key] = val;
                        if (isUnquoted) self.unquotedKeys.add(key);
                    }
                }

                // 3. If no positional src was found, fall back to explicit src= attribute
                if (!self.src && self.attributes.src) {
                    self.src = self.attributes.src;
                    self.isSrcVariable = self.unquotedKeys.has('src');
                    delete self.attributes.src;
                    self.unquotedKeys.delete('src');
                }

                if (!self.src) {
                    throw new Error(
                        `Invalid format for {% ${finalConfig.tagName} %}. Expected image source.`
                    );
                }
            },

            async render(ctx: Context, emitter: Emitter) {
                const self = this as unknown as ImageTagContext;
                const srcPathRaw = self.src;
                const rawAttributes = self.attributes;
                const unquotedKeys = self.unquotedKeys;

                // Evaluate SRC if it's a variable or liquid expression
                let src = srcPathRaw;
                if (self.isSrcVariable) {
                    try {
                        src = await engine.parseAndRender(`{{ ${srcPathRaw} }}`, ctx.getAll());
                        if (!src) {
                            console.warn(`[vite-plugin-liquid-image] Expression "${srcPathRaw}" evaluated to empty string.`);
                            return;
                        }
                    } catch {
                        src = srcPathRaw;
                    }
                }

                // Evaluate all attributes
                const attributes: Record<string, string> = {};
                for (const [key, value] of Object.entries(rawAttributes)) {
                    let finalValue = value;

                    if (value.includes("{{") && value.includes("}}")) {
                        // Style 1: alt="{{ var }}" (Any attribute with brackets)
                        try {
                            finalValue = await engine.parseAndRender(value, ctx.getAll());
                        } catch {
                            finalValue = value;
                        }
                    } else if (unquotedKeys.has(key) && /^[a-zA-Z_][a-zA-Z0-9._-]*$/.test(value)) {
                        // Style 2: alt=var (Unquoted potential variable)
                        try {
                            const rendered = await engine.parseAndRender(
                                `{{ ${value} }}`,
                                ctx.getAll()
                            );
                            finalValue = rendered;
                        } catch {
                            finalValue = value;
                        }
                    }
                    attributes[key] = finalValue;
                }

                const presetName = attributes.preset;

                // Security: validate src stays within baseDir
                const fullPath = path.resolve(finalConfig.baseDir, src);
                const resolvedBase = path.resolve(finalConfig.baseDir);
                if (!fullPath.startsWith(resolvedBase + path.sep) && fullPath !== resolvedBase) {
                    throw new Error(
                        `[vite-plugin-liquid-image] Path traversal detected in src: "${src}"`
                    );
                }

                // Read native image dimensions once — needed for smart aspect-ratio fallback
                // and for injecting width/height on the fallback <img>.
                let nativeDims: Dimensions | undefined;
                if (fs.existsSync(fullPath)) {
                    try {
                        let dims = dimensionCache.get(fullPath);
                        if (!dims) {
                            const metadata = await sharp(fullPath).metadata();
                            if (metadata.width && metadata.height) {
                                dims = { width: metadata.width, height: metadata.height };
                                dimensionCache.set(fullPath, dims);
                            }
                        }
                        nativeDims = dims;
                    } catch {
                        // Non-fatal: silently skip if file cannot be read
                    }
                }

                // Build extra attribute string — filter managed attrs to avoid duplication
                const managedAttrs = new Set(["sizes", "loading", "preset", "width", "height"]);
                const extraAttributes = Object.entries(attributes)
                    .filter(([key]) => !managedAttrs.has(key))
                    .map(([key, value]) => `${escapeHtml(key)}="${escapeHtml(value)}"`)
                    .join(" ");

                const loading = attributes.loading || finalConfig.defaultLoading;
                const parsedPath = path.parse(src);
                const basename = parsedPath.name;

                // Manual width/height from tag attributes — safely parsed with NaN guard
                const manualWidth = safeParseInt(attributes.width);
                const manualHeight = safeParseInt(attributes.height);

                let html = `<picture>\n`;

                if (presetName && finalConfig.presets[presetName]) {
                    const breakpoints = finalConfig.presets[presetName];

                    for (const breakpoint of breakpoints) {
                        const bpSizes = breakpoint.sizes || '100vw';
                        const variants = new Map<number, number | undefined>();
                        for (const m of finalConfig.multipliers) {
                            const { width, height } = presetDimensions(
                                breakpoint.width * m, breakpoint.aspectRatio, nativeDims, finalConfig.allowUpscale
                            );
                            variants.set(width, height);
                        }

                        for (const format of finalConfig.formats) {
                            if (format === "original") continue;

                            const srcset = Array.from(variants)
                                .map(([w, h]) => {
                                    const filename = h
                                        ? `${basename}-${w}w-${h}h.${format}`
                                        : `${basename}-${w}w.${format}`;
                                    const outputPath = `/${finalConfig.outDir}/${filename}`;

                                    store.add({
                                        src,
                                        width: w,
                                        height: h,
                                        position: breakpoint.position,
                                        format: format as ImageRequest["format"],
                                        outputPath,
                                    });

                                    return `${outputPath} ${w}w`;
                                })
                                .join(", ");

                            const mimeType = format === "jpg" ? "jpeg" : format;
                            const mediaAttr = breakpoint.media !== "default"
                                ? ` media="${breakpoint.media}"`
                                : "";
                            html += `  <source type="image/${mimeType}"${mediaAttr} srcset="${srcset}" sizes="${bpSizes}">\n`;
                        }
                    }

                    // Fallback <img> — use the 'default' breakpoint or last one
                    const defaultBreakpoint =
                        breakpoints.find((b) => b.media === "default") ||
                        breakpoints[breakpoints.length - 1];
                    const fallbackFormat = pickFallbackFormat(finalConfig.formats);

                    const { width: presetW, height: presetH } = presetDimensions(
                        defaultBreakpoint.width, defaultBreakpoint.aspectRatio, nativeDims, finalConfig.allowUpscale
                    );

                    // Manual tag overrides win over preset-derived values
                    const finalW = manualWidth ?? presetW;
                    const finalH = manualHeight ?? presetH;
                    const dimStr = finalW && finalH ? `width="${finalW}" height="${finalH}"` : "";

                    const fallbackFilename = presetH
                        ? `${basename}-${presetW}w-${presetH}h.${fallbackFormat}`
                        : `${basename}-${presetW}w.${fallbackFormat}`;
                    const fallbackSrc = `/${finalConfig.outDir}/${fallbackFilename}`;

                    const parts = [
                        `src="${fallbackSrc}"`,
                        extraAttributes,
                        dimStr,
                        `loading="${loading}"`,
                    ]
                        .filter(Boolean)
                        .join(" ");
                    html += `  <img ${parts} />\n`;
                } else {
                    // Standard logic (no preset)
                    const sizes = attributes.sizes ? escapeHtml(attributes.sizes) : "100vw";

                    // Determine which widths to generate.
                    // If no explicit widths were configured, apply multipliers to the image's original width.
                    const baseWidths = (finalConfig.widths && finalConfig.widths.length > 0)
                        ? finalConfig.widths
                        : (nativeDims ? [nativeDims.width] : [1200]);

                    const targetWidths = new Set<number>();
                    for (const w of baseWidths) {
                        for (const m of finalConfig.multipliers) {
                            const width = w * m;
                            targetWidths.add(!finalConfig.allowUpscale && nativeDims ? Math.min(width, nativeDims.width) : width);
                        }
                    }
                    const sortedWidths = Array.from(targetWidths).sort((a, b) => a - b);

                    for (const format of finalConfig.formats) {
                        if (format === "original") continue;

                        const srcset = sortedWidths
                            .map((w) => {
                                const filename = `${basename}-${w}w.${format}`;
                                const outputPath = `/${finalConfig.outDir}/${filename}`;

                                store.add({
                                    src,
                                    width: w,
                                    format: format as ImageRequest["format"],
                                    outputPath,
                                });

                                return `${outputPath} ${w}w`;
                            })
                            .join(", ");

                        const mimeType = format === "jpg" ? "jpeg" : format;
                        html += `  <source type="image/${mimeType}" srcset="${srcset}" sizes="${sizes}">\n`;
                    }

                    // Smart dimension injection for standard (non-preset) mode
                    let dimStr = "";
                    if (manualWidth && manualHeight) {
                        // Always respect user's explicit values
                        dimStr = `width="${manualWidth}" height="${manualHeight}"`;
                    } else if (manualWidth) {
                        // Only auto-fill missing height if explicitly allowed
                        if (finalConfig.injectDimensions && nativeDims) {
                            const smartH = Math.round(
                                manualWidth * (nativeDims.height / nativeDims.width)
                            );
                            dimStr = `width="${manualWidth}" height="${smartH}"`;
                        } else {
                            dimStr = `width="${manualWidth}"`;
                        }
                    } else if (manualHeight) {
                        // Only auto-fill missing width if explicitly allowed
                        if (finalConfig.injectDimensions && nativeDims) {
                            const smartW = Math.round(
                                manualHeight * (nativeDims.width / nativeDims.height)
                            );
                            dimStr = `width="${smartW}" height="${manualHeight}"`;
                        } else {
                            dimStr = `height="${manualHeight}"`;
                        }
                    } else if (finalConfig.injectDimensions && nativeDims) {
                        // Inject full native dimensions if explicitly enabled
                        dimStr = `width="${nativeDims.width}" height="${nativeDims.height}"`;
                    }

                    // Standard Mode Fallback <img>: use the largest generated optimized image
                    const fallbackW = sortedWidths[sortedWidths.length - 1] ?? 1200;
                    const fallbackFormat = pickFallbackFormat(finalConfig.formats);
                    const fallbackSrc = `/${finalConfig.outDir}/${basename}-${fallbackW}w.${fallbackFormat}`;

                    const parts = [
                        `src="${fallbackSrc}"`,
                        extraAttributes,
                        dimStr,
                        `loading="${loading}"`,
                        `sizes="${sizes}"`,
                    ]
                        .filter(Boolean)
                        .join(" ");
                    html += `  <img ${parts} />\n`;
                }

                html += `</picture>`;
                emitter.write(html);
            },
        });
    };
}
