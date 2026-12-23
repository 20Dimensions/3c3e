import { Liquid, TagToken, Context, Emitter } from "liquidjs";
import { ImagePluginConfig, defaultConfig } from "./config.js";
import { ImageStore, ImageRequest } from "./store.js";
import { createHash } from "node:crypto";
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

/** Calculate height based on width and aspectRatio string like "16:9" */
function calculateHeight(width: number, aspectRatio: string): number | undefined {
    const parts = aspectRatio.split(':');
    if (parts.length !== 2) {
        console.warn(`[vite-plugin-liquid-image] Invalid aspect ratio format: "${aspectRatio}". Expected W:H (e.g. 16:9).`);
        return undefined;
    }
    const w = parseInt(parts[0], 10);
    const h = parseInt(parts[1], 10);
    if (isNaN(w) || isNaN(h)) return undefined;
    if (w <= 0 || h <= 0) return undefined;
    return Math.round((width * h) / w);
}

/** Map a source file extension to a supported concrete output format. */
function resolveOriginalFormat(ext: string): ImageRequest["format"] {
    const lower = ext.toLowerCase();
    if (lower === ".png") return "png";
    if (lower === ".webp") return "webp";
    if (lower === ".avif") return "avif";
    return "jpg";
}

/** Resolve configured formats (expanding 'original') and deduplicate preserving order. */
function resolveFormats(
    formats: NonNullable<ImagePluginConfig["formats"]>,
    ext: string
): ImageRequest["format"][] {
    const seen = new Set<ImageRequest["format"]>();
    const out: ImageRequest["format"][] = [];
    for (const format of formats) {
        const concrete: ImageRequest["format"] =
            format === "original" ? resolveOriginalFormat(ext) : format;
        if (!seen.has(concrete)) {
            seen.add(concrete);
            out.push(concrete);
        }
    }
    return out.length > 0 ? out : ["webp"];
}

/** Pick the best fallback format strictly from the formats actually being generated. */
function pickFallbackFormat(resolvedFormats: ImageRequest["format"][]): ImageRequest["format"] {
    if (resolvedFormats.includes("jpg")) return "jpg";
    if (resolvedFormats.includes("png")) return "png";
    if (resolvedFormats.includes("webp")) return "webp";
    return resolvedFormats[resolvedFormats.length - 1] ?? "webp";
}

/**
 * Build a collision-safe output filename.
 * Root-level files with default crop keep clean `<name>-<w>w.<ext>` names;
 * nested paths or non-default crop positions get a deterministic 8-char hash prefix.
 */
function buildVariantFilename(
    basename: string,
    normalizedSrc: string,
    dirPart: string,
    width: number,
    height: number | undefined,
    position: string | undefined,
    format: ImageRequest["format"]
): string {
    const needsHash = Boolean(dirPart) || (Boolean(position) && position !== "center");
    const sizePart = height ? `${width}w-${height}h` : `${width}w`;
    if (needsHash) {
        const hash = createHash("sha256")
            .update(`${normalizedSrc}|${position || ""}`)
            .digest("hex")
            .slice(0, 8);
        return `${hash}-${basename}-${sizePart}.${format}`;
    }
    return `${basename}-${sizePart}.${format}`;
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
    const dimensionCache = new Map<string, { width: number; height: number }>();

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
                    // Match `key=value` or comma-preceded `, key: value` (so Liquid filters like
                    // `filename | append: "-hero"` are not mistaken for attributes).
                    const attrStart = argsString.search(
                        /(?:(?:^|\s)[a-zA-Z_][a-zA-Z0-9_-]*=(?:"|'|[^\s])|,\s*[a-zA-Z_][a-zA-Z0-9_-]*\s*:\s*(?:"|'|[^\s,]))/
                    );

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

                // 2. Parse key=value and comma/space-separated key: value attributes from remaining
                if (remaining) {
                    const attrRegex = /,?\s*([a-zA-Z_][a-zA-Z0-9_-]*)\s*[:=]\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^\s,'"{}]+))/g;
                    let match;
                    let consumed = "";

                    while ((match = attrRegex.exec(remaining)) !== null) {
                        const key = match[1];
                        const val = match[2] ?? match[3] ?? match[4] ?? "";
                        const isUnquoted = match[4] !== undefined;

                        self.attributes[key] = val;
                        if (isUnquoted) self.unquotedKeys.add(key);
                        consumed += match[0];
                    }

                    const cleanedRemaining = remaining.replace(/[\s,]+/g, "");
                    const cleanedConsumed = consumed.replace(/[\s,]+/g, "");
                    if (cleanedRemaining && cleanedRemaining !== cleanedConsumed) {
                        console.warn(
                            `[vite-plugin-liquid-image] Could not parse attributes in {% ${finalConfig.tagName} %}: "${remaining}"`
                        );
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

                // Security: resolve against the shared Vite/plugin baseDir and block traversal.
                // staticImagePlugin already resolves config.baseDir relative to viteConfig.root on the store.
                const activeBaseDir =
                    store.getBaseDir() ||
                    (config.baseDir ? path.resolve(process.cwd(), config.baseDir) : process.cwd());
                const fullPath = path.resolve(activeBaseDir, src);
                const resolvedBase = path.resolve(activeBaseDir);
                if (!fullPath.startsWith(resolvedBase + path.sep) && fullPath !== resolvedBase) {
                    throw new Error(
                        `[vite-plugin-liquid-image] Path traversal detected in src: "${src}"`
                    );
                }

                // Read native image dimensions once — needed for smart aspect-ratio fallback
                // and for injecting width/height on the fallback <img>.
                let nativeDims: { width: number; height: number } | undefined;
                if (fs.existsSync(fullPath)) {
                    try {
                        let dims = dimensionCache.get(fullPath);
                        if (!dims) {
                            const metadata = await sharp(fullPath).metadata();
                            if (metadata.width && metadata.height) {
                                const swapped = metadata.orientation !== undefined && metadata.orientation >= 5;
                                dims = swapped
                                    ? { width: metadata.height, height: metadata.width }
                                    : { width: metadata.width, height: metadata.height };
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

                const loading = escapeHtml(attributes.loading || finalConfig.defaultLoading);
                const normalizedSrc = src.replace(/\\/g, "/");
                const parsedPath = path.posix.parse(normalizedSrc);
                const basename = parsedPath.name;
                const dirPart = parsedPath.dir === "." ? "" : parsedPath.dir;
                const resolvedFormats = resolveFormats(finalConfig.formats, parsedPath.ext);

                // Manual width/height from tag attributes — safely parsed with NaN guard
                const manualWidth = safeParseInt(attributes.width);
                const manualHeight = safeParseInt(attributes.height);

                let html = `<picture>\n`;

                if (presetName && finalConfig.presets[presetName]) {
                    const breakpoints = finalConfig.presets[presetName];

                    for (const breakpoint of breakpoints) {
                        const bpSizes = escapeHtml(breakpoint.sizes || '100vw');

                        for (const format of resolvedFormats) {
                            const srcset = finalConfig.multipliers
                                .map((m) => {
                                    const w = breakpoint.width * m;
                                    let h: number | undefined;
                                    if (breakpoint.aspectRatio) {
                                        h = calculateHeight(w, breakpoint.aspectRatio);
                                    } else if (nativeDims) {
                                        // Smart fallback: maintain original image aspect ratio
                                        h = Math.round(w * (nativeDims.height / nativeDims.width));
                                    }
                                    const filename = buildVariantFilename(
                                        basename,
                                        normalizedSrc,
                                        dirPart,
                                        w,
                                        h,
                                        breakpoint.position,
                                        format
                                    );
                                    const outputPath = `/${finalConfig.outDir}/${filename}`;

                                    store.add({
                                        src,
                                        width: w,
                                        height: h,
                                        position: breakpoint.position,
                                        format,
                                        outputPath,
                                    });

                                    return `${outputPath} ${w}w`;
                                })
                                .join(", ");

                            const mimeType = format === "jpg" ? "jpeg" : format;
                            const mediaAttr = breakpoint.media !== "default"
                                ? ` media="${escapeHtml(breakpoint.media)}"`
                                : "";
                            html += `  <source type="image/${mimeType}"${mediaAttr} srcset="${srcset}" sizes="${bpSizes}">\n`;
                        }
                    }

                    // Fallback <img> — use the 'default' breakpoint or last one, and always register in store
                    const defaultBreakpoint =
                        breakpoints.find((b) => b.media === "default") ||
                        breakpoints[breakpoints.length - 1];
                    const fallbackFormat = pickFallbackFormat(resolvedFormats);

                    // Derive preset height from aspectRatio or original image ratio
                    const presetW = defaultBreakpoint.width;
                    let presetH: number | undefined;
                    if (defaultBreakpoint.aspectRatio) {
                        presetH = calculateHeight(presetW, defaultBreakpoint.aspectRatio);
                    } else if (nativeDims) {
                        presetH = Math.round(presetW * (nativeDims.height / nativeDims.width));
                    }

                    // Manual tag overrides win over preset-derived values
                    const finalW = manualWidth ?? presetW;
                    const finalH = manualHeight ?? presetH;
                    const dimStr = finalW && finalH ? `width="${finalW}" height="${finalH}"` : "";

                    const fallbackFilename = buildVariantFilename(
                        basename,
                        normalizedSrc,
                        dirPart,
                        presetW,
                        presetH,
                        defaultBreakpoint.position,
                        fallbackFormat
                    );
                    const fallbackSrc = `/${finalConfig.outDir}/${fallbackFilename}`;
                    store.add({
                        src,
                        width: presetW,
                        height: presetH,
                        position: defaultBreakpoint.position,
                        format: fallbackFormat,
                        outputPath: fallbackSrc,
                    });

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
                            targetWidths.add(w * m);
                        }
                    }
                    const sortedWidths = Array.from(targetWidths).sort((a, b) => a - b);

                    for (const format of resolvedFormats) {
                        const srcset = sortedWidths
                            .map((w) => {
                                const filename = buildVariantFilename(
                                    basename,
                                    normalizedSrc,
                                    dirPart,
                                    w,
                                    undefined,
                                    undefined,
                                    format
                                );
                                const outputPath = `/${finalConfig.outDir}/${filename}`;

                                store.add({
                                    src,
                                    width: w,
                                    format,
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
                    // (no sizes attr on <img> because <img> itself has no srcset; <source> carries sizes).
                    const fallbackW = sortedWidths[sortedWidths.length - 1] ?? 1200;
                    const fallbackFormat = pickFallbackFormat(resolvedFormats);
                    const fallbackFilename = buildVariantFilename(
                        basename,
                        normalizedSrc,
                        dirPart,
                        fallbackW,
                        undefined,
                        undefined,
                        fallbackFormat
                    );
                    const fallbackSrc = `/${finalConfig.outDir}/${fallbackFilename}`;
                    store.add({
                        src,
                        width: fallbackW,
                        format: fallbackFormat,
                        outputPath: fallbackSrc,
                    });

                    const parts = [
                        `src="${fallbackSrc}"`,
                        extraAttributes,
                        dimStr,
                        `loading="${loading}"`,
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
