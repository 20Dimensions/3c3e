import fs from "node:fs/promises";
import path from "node:path";
import { defaultConfig, type ImagePluginConfig } from "./config.js";

export interface ImageValidationWarning {
    type: "unoptimized-image";
    message: string;
    file: string;
    line?: number;
}

export interface PluginValidationContext {
    config?: {
        root?: string;
        pagesDir?: string;
        componentsDir?: string;
        layoutsDir?: string;
    };
    pages?: Array<{ sourcePath: string; content?: string }>;
}

const IMG_TAG_REGEX = /<img\s+([^>]*?)>/gi;
const OPT_OUT_REGEX = /\bdata-(?:no-optimize|unoptimized|skip-optimize)\b/i;
const SVG_REGEX = /\.svg(?:\?.*)?$/i;
const EXTERNAL_URL_REGEX = /^(?:(?:https?:)?\/\/)/i;
const DATA_URI_REGEX = /^data:image\//i;

/**
 * Checks if a given image source matches any configured ignore patterns.
 */
function isIgnored(src: string, ignorePatterns?: (string | RegExp)[]): boolean {
    if (!ignorePatterns || ignorePatterns.length === 0) return false;
    for (const pattern of ignorePatterns) {
        if (typeof pattern === "string") {
            if (pattern === src) return true;
            if (pattern.endsWith("/*") && src.startsWith(pattern.slice(0, -2))) return true;
            if (pattern.endsWith("*") && src.startsWith(pattern.slice(0, -1))) return true;
            if (src.includes(pattern)) return true;
        } else if (pattern instanceof RegExp) {
            if (pattern.test(src)) return true;
        }
    }
    return false;
}

/**
 * Scans a single template's content for raw <img> tags using raster images.
 */
export function findUnoptimizedImagesInContent(
    content: string,
    filePath: string,
    userConfig: ImagePluginConfig = {}
): ImageValidationWarning[] {
    const config = { ...defaultConfig, ...userConfig };
    if (config.warnUnoptimizedImages === false) {
        return [];
    }

    const warnings: ImageValidationWarning[] = [];
    const matches = content.matchAll(IMG_TAG_REGEX);

    for (const match of matches) {
        const attrs = match[1];

        // 1. Check for explicit opt-out attribute on the <img> tag
        if (OPT_OUT_REGEX.test(attrs)) {
            continue;
        }

        // 2. Extract src attribute
        const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i) || attrs.match(/\bsrc=([^\s>]+)/i);
        if (!srcMatch) {
            continue;
        }

        const src = srcMatch[1].trim();

        // 3. Ignore external URLs (e.g. https://example.com/pic.jpg, //cdn.com/...)
        if (EXTERNAL_URL_REGEX.test(src)) {
            continue;
        }

        // 4. Ignore base64 data URIs
        if (DATA_URI_REGEX.test(src)) {
            continue;
        }

        // 5. Ignore SVG vector images (not raster, don't need Sharp processing)
        if (SVG_REGEX.test(src)) {
            continue;
        }

        // 6. Ignore already optimized images (e.g. from outDir or cache)
        const outDir = config.outDir || "assets/images";
        if (src.includes(outDir) || src.includes("_optimized_images")) {
            continue;
        }

        // 7. Check user-configured ignore patterns
        if (isIgnored(src, config.ignoreImages)) {
            continue;
        }

        // Calculate line number
        const matchIndex = match.index ?? 0;
        const line = content.slice(0, matchIndex).split("\n").length;

        const tagName = config.tagName || "optimized_image";
        warnings.push({
            type: "unoptimized-image",
            message: `Raw <img> tag for '${src}' detected in source template. Use '{% ${tagName} "${src}" %}' instead to generate responsive WebP/AVIF variants and prevent layout shifts (CLS).`,
            file: filePath,
            line,
        });
    }

    return warnings;
}

/**
 * Recursively discovers all .liquid files in a directory.
 */
async function discoverLiquidFiles(dir: string): Promise<string[]> {
    const results: string[] = [];
    try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                const subFiles = await discoverLiquidFiles(fullPath);
                results.push(...subFiles);
            } else if (entry.isFile() && entry.name.endsWith(".liquid")) {
                results.push(fullPath);
            }
        }
    } catch {
        // Directory may not exist; ignore
    }
    return results;
}

/**
 * Validates all templates in a liquid-site-builder project for unoptimized <img> tags.
 */
export async function validateUnoptimizedImages(
    context: PluginValidationContext = {},
    userConfig: ImagePluginConfig = {}
): Promise<ImageValidationWarning[]> {
    const config = { ...defaultConfig, ...userConfig };
    if (config.warnUnoptimizedImages === false) {
        return [];
    }

    const warnings: ImageValidationWarning[] = [];
    const scannedFiles = new Set<string>();

    // 1. Scan pages provided directly in context
    if (context.pages && Array.isArray(context.pages)) {
        for (const page of context.pages) {
            scannedFiles.add(page.sourcePath);
            let content = page.content;
            if (content === undefined) {
                try {
                    content = await fs.readFile(page.sourcePath, "utf-8");
                } catch {
                    continue;
                }
            }
            warnings.push(...findUnoptimizedImagesInContent(content, page.sourcePath, config));
        }
    }

    // 2. Discover and scan layouts and components if directories are provided
    const root = context.config?.root || process.cwd();
    const extraDirs: string[] = [];

    if (context.config?.componentsDir) {
        extraDirs.push(path.resolve(root, context.config.componentsDir));
    }
    if (context.config?.layoutsDir) {
        extraDirs.push(path.resolve(root, context.config.layoutsDir));
    }

    for (const dir of extraDirs) {
        const files = await discoverLiquidFiles(dir);
        for (const file of files) {
            if (scannedFiles.has(file)) continue;
            scannedFiles.add(file);

            try {
                const content = await fs.readFile(file, "utf-8");
                warnings.push(...findUnoptimizedImagesInContent(content, file, config));
            } catch {
                // Ignore unreadable files
            }
        }
    }

    return warnings;
}
