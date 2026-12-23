import { join, resolve } from "path";
import { readFile } from "fs/promises";
import fg from "fast-glob";
import { findMissingKeys } from "./i18n.js";
import { fileExists } from "../utils.js";
import type {
    ResolvedConfig,
    PageDescriptor,
    I18nData,
    ValidationWarning,
    PageRegistry,
} from "../types.js";

/** Regex to match slug hygiene (clean lowercase URL path) */
const CLEAN_SLUG_REGEX = /^[a-z0-9/_.-]*$/;

/** Asset extensions to ignore when checking internal HTML links */
const ASSET_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|avif|ico|pdf|css|js|mjs|woff2?|ttf|eot|xml|json|webmanifest|txt)$/i;

/** Checks if a path or href matches any configured ignore route pattern */
function isRouteIgnored(pathOrHref: string, ignorePatterns?: string[]): boolean {
    if (!ignorePatterns || ignorePatterns.length === 0) return false;
    const clean = pathOrHref.split("?")[0].split("#")[0];
    for (const pattern of ignorePatterns) {
        if (pattern === clean) return true;
        if (pattern.endsWith("/*")) {
            const prefix = pattern.slice(0, -2);
            if (clean === prefix || clean.startsWith(prefix + "/")) return true;
        } else if (pattern.endsWith("*")) {
            const prefix = pattern.slice(0, -1);
            if (clean.startsWith(prefix)) return true;
        } else if (clean === pattern || clean === `${pattern}/`) {
            return true;
        }
    }
    return false;
}

/**
 * Validate the site configuration, pages, and translations before rendering.
 * Throws a fatal Error on slug collisions or duplicate identifiers.
 * Returns non-fatal warnings for other issues.
 */
export async function validate(
    config: ResolvedConfig,
    pages: PageDescriptor[],
    i18nData: I18nData,
    registry?: PageRegistry,
    allPages?: PageDescriptor[]
): Promise<ValidationWarning[]> {
    const warnings: ValidationWarning[] = [];

    // 1. Slug Collisions Guard (FATAL ERROR)
    if (registry) {
        const collisions = registry.findCollisions();
        if (collisions.length > 0) {
            const details = collisions
                .map(
                    ({ path, pages: pList, lang }) =>
                        `  - Route collision for language '${lang}' at '${path}':\n${pList
                            .map((p) => `      • ${p.sourcePath}`)
                            .join("\n")}`
                )
                .join("\n");
            throw new Error(`Fatal: URL route collisions detected:\n${details}`);
        }
    }

    // 2. Slug Hygiene Guard
    for (const page of pages) {
        if (!page.slugs) continue;
        for (const [lang, slug] of Object.entries(page.slugs)) {
            if (slug && !CLEAN_SLUG_REGEX.test(slug)) {
                warnings.push({
                    type: "slug-hygiene",
                    message: `Slug '${slug}' for language '${lang}' in '${page.sourcePath}' contains uppercase letters, spaces, or invalid URL characters. Prefer lowercase kebab-case.`,
                    file: page.sourcePath,
                });
            }
        }
    }

    // 3. Cross-Platform Case Sensitivity Guard (always scan all discovered pages even in incremental builds)
    const lowercasedPaths = new Map<string, string[]>();
    const globalPages = allPages ?? pages;
    for (const page of globalPages) {
        const lower = page.sourcePath.toLowerCase();
        const existing = lowercasedPaths.get(lower) || [];
        existing.push(page.sourcePath);
        lowercasedPaths.set(lower, existing);
    }
    for (const [, fileList] of lowercasedPaths.entries()) {
        if (fileList.length > 1) {
            warnings.push({
                type: "case-clash",
                message: `Source files differ only by letter case:\n${fileList.map((f) => `  • ${f}`).join("\n")}\nThis causes fatal collisions on case-sensitive filesystems (Linux / CI).`,
            });
        }
    }

    // 4. Missing translation keys across languages
    const missingKeys = findMissingKeys(i18nData);
    for (const [key, langs] of missingKeys) {
        warnings.push({
            type: "missing-translation",
            message: `Translation key '${key}' is missing in: ${langs.join(", ")}`,
        });
    }

    // Collect template sources for broken-include and direct-link checks (pages + layouts + components)
    const componentsDir = resolve(config.root, config.componentsDir);
    const layoutsDir = resolve(config.root, config.layoutsDir);
    const scannedSources: Array<{ sourcePath: string; content: string }> = pages.map((p) => ({
        sourcePath: p.sourcePath,
        content: p.content,
    }));
    const seenSourcePaths = new Set(scannedSources.map((s) => resolve(s.sourcePath)));

    for (const extraDir of [layoutsDir, componentsDir]) {
        const pattern = join(extraDir, "**/*.liquid").replace(/\\/g, "/");
        const extraFiles = await fg(pattern, { onlyFiles: true, absolute: true });
        extraFiles.sort();
        for (const file of extraFiles) {
            const abs = resolve(file);
            if (seenSourcePaths.has(abs)) continue;
            seenSourcePaths.add(abs);
            try {
                scannedSources.push({ sourcePath: abs, content: await readFile(abs, "utf-8") });
            } catch {
                // Ignore unreadable template files
            }
        }
    }

    // 5. Broken {% render %} / {% include %} references
    const includePattern = /\{%[-\s]*(?:render|include)\s+['"]([^'"]+)['"]/g;

    const partialChecks: Array<{
        partialName: string;
        partialPath: string;
        sourcePath: string;
    }> = [];

    for (const source of scannedSources) {
        const matches = source.content.matchAll(includePattern);
        for (const match of matches) {
            const partialName = match[1];
            const partialPath = resolve(componentsDir, `${partialName}.liquid`);
            partialChecks.push({ partialName, partialPath, sourcePath: source.sourcePath });
        }
    }

    const partialResults = await Promise.all(
        partialChecks.map(async ({ partialName, partialPath, sourcePath }) => {
            const exists = await fileExists(partialPath);
            if (!exists) {
                return {
                    type: "broken-include" as const,
                    message: `Partial '${partialName}' referenced in ${sourcePath} not found at ${partialPath}`,
                    file: sourcePath,
                };
            }
            return null;
        })
    );

    for (const result of partialResults) {
        if (result) warnings.push(result);
    }

    // 6. Check layout files exist
    const usedLayouts = new Set(pages.map((p) => p.frontmatter.layout));

    const layoutResults = await Promise.all(
        [...usedLayouts].map(async (layout) => {
            const layoutPath = resolve(layoutsDir, `${layout}.liquid`);
            const exists = await fileExists(layoutPath);
            if (!exists) {
                return {
                    type: "broken-include" as const,
                    message: `Layout '${layout}' not found at ${layoutPath}`,
                };
            }
            return null;
        })
    );

    for (const result of layoutResults) {
        if (result) warnings.push(result);
    }

    // 7. Direct Link Usage Detector (source code scan)
    if (config.warnDirectLinks !== false) {
        const directLinkRegex = /<a\s+[^>]*href=["'](\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]*|\/\{\{\s*lang\s*\}\}\/[^"']*)["']/g;

        for (const source of scannedSources) {
            const matches = source.content.matchAll(directLinkRegex);
            for (const match of matches) {
                const href = match[1];
                // Ignore static asset links
                if (ASSET_EXTENSIONS.test(href)) continue;
                // Ignore configured exempt routes (e.g. SPA app routes)
                if (isRouteIgnored(href, config.ignoreRoutes)) continue;

                warnings.push({
                    type: "direct-link",
                    message: `Direct internal link 'href="${href}"' detected in source template. Use '{{ "identifier" | page_url }}' instead to ensure links remain resilient to slug changes.`,
                    file: source.sourcePath,
                });
            }
        }
    }

    // 8. Plugin validation hooks
    if (config.plugins && config.plugins.length > 0) {
        for (const plugin of config.plugins) {
            if (typeof plugin.validate === "function") {
                const pluginWarnings = await plugin.validate({
                    config,
                    pages,
                    i18nData,
                    registry,
                });
                if (Array.isArray(pluginWarnings)) {
                    warnings.push(...pluginWarnings);
                }
            }
        }
    }

    return warnings;
}

/**
 * Validates rendered HTML output files for dead links and broken anchor fragments.
 */
export async function validateRenderedLinks(
    config: ResolvedConfig,
    pages: PageDescriptor[],
    registry: PageRegistry
): Promise<ValidationWarning[]> {
    const warnings: ValidationWarning[] = [];
    const validRoutes = registry.getAllRoutes();
    const outputDir = resolve(config.root, config.outputDir);

    // Cache of file contents to check anchor hashes
    const htmlCache = new Map<string, string>();

    const anchorRegex = /<a\s+[^>]*href=["']([^"']+)["']/gi;
    const internalPathRegex = /^\/([^?#]*)(?:[?][^#]*)?(?:#([^"'>\s]+))?$/;

    for (const page of pages) {
        for (const lang of config.languages) {
            const relPath = page.outputPaths[lang];
            const fullPath = resolve(outputDir, relPath);

            if (!(await fileExists(fullPath))) continue;

            const html = await readFile(fullPath, "utf-8");
            htmlCache.set(relPath, html);

            const matches = html.matchAll(anchorRegex);
            for (const match of matches) {
                const href = match[1];

                // Only root-relative links can point at a route in this registry.
                if (!href.startsWith("/") || href.startsWith("//")) continue;

                // Skip assets
                if (ASSET_EXTENSIONS.test(href)) {
                    continue;
                }

                // Skip configured exempt routes (e.g. SPA app routes)
                if (isRouteIgnored(href, config.ignoreRoutes)) {
                    continue;
                }

                const pathMatch = href.match(internalPathRegex);
                if (!pathMatch) continue;

                const targetPath = "/" + pathMatch[1];
                const targetHash = pathMatch[2];

                // Normalize target path with trailing slash if not present
                let targetPathNormalized = targetPath;
                if (!targetPathNormalized.endsWith("/") && !targetPathNormalized.includes(".")) {
                    targetPathNormalized += "/";
                }

                // Check route validity
                const isValid =
                    validRoutes.has(targetPath) ||
                    validRoutes.has(targetPathNormalized) ||
                    validRoutes.has(targetPathNormalized.replace(/\/$/, ""));

                if (!isValid) {
                    warnings.push({
                        type: "broken-link",
                        message: `Dead internal link 'href="${href}"' does not match any generated route.`,
                        file: relPath,
                    });
                    continue;
                }

                // Validate anchor hash if target is valid and hash is present
                if (targetHash && config.checkAnchors !== false) {
                    // Determine which HTML file corresponds to this route
                    const trimmed = targetPathNormalized.replace(/^\/+|\/+$/g, "");
                    const targetFileRel = trimmed ? `${trimmed}/index.html` : "index.html";
                    const targetFileAbs = resolve(outputDir, targetFileRel);

                    let targetHtml = htmlCache.get(targetFileRel);
                    if (!targetHtml && (await fileExists(targetFileAbs))) {
                        targetHtml = await readFile(targetFileAbs, "utf-8");
                        htmlCache.set(targetFileRel, targetHtml);
                    }

                    if (targetHtml) {
                        const hasIdOrName =
                            targetHtml.includes(`id="${targetHash}"`) ||
                            targetHtml.includes(`id='${targetHash}'`) ||
                            targetHtml.includes(`name="${targetHash}"`) ||
                            targetHtml.includes(`name='${targetHash}'`);

                        if (!hasIdOrName) {
                            warnings.push({
                                type: "broken-anchor",
                                message: `Broken anchor '#${targetHash}' in 'href="${href}"' was not found on the target page '${targetFileRel}'.`,
                                file: relPath,
                            });
                        }
                    }
                }
            }
        }
    }

    return warnings;
}

/**
 * Validates rendered HTML output files for SEO head elements, heading hierarchy, and JSON-LD syntax.
 */
export async function validateRenderedHtml(
    config: ResolvedConfig,
    pages: PageDescriptor[]
): Promise<ValidationWarning[]> {
    const warnings: ValidationWarning[] = [];
    const outputDir = resolve(config.root, config.outputDir);

    for (const page of pages) {
        const is404 =
            page.canonicalSlug === "404" ||
            page.slug === "404" ||
            page.canonicalSlug?.endsWith("/404") ||
            (typeof page.slug === "string" && page.slug.endsWith("/404"));
        const isNoIndex = page.frontmatter.noindex === true || is404;

        for (const lang of config.languages) {
            const relPath = page.outputPaths?.[lang];
            if (!relPath) continue;

            const fullPath = resolve(outputDir, relPath);
            if (!(await fileExists(fullPath))) continue;

            const html = await readFile(fullPath, "utf-8");

            // 1. Head & Meta Validation (checkHead) — scoped strictly to <head>...</head>
            // so inline <svg><title> elements in <body> never trigger false duplicate <title> warnings.
            if (config.checkHead !== false) {
                const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
                const headHtml = headMatch ? headMatch[1] : "";

                // Title Check
                const titleMatches = [...headHtml.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)];
                if (titleMatches.length === 0) {
                    warnings.push({
                        type: "missing-meta",
                        message: "Missing <title> tag in <head>.",
                        file: relPath,
                    });
                } else if (titleMatches.length > 1) {
                    warnings.push({
                        type: "duplicate-meta",
                        message: `Multiple (${titleMatches.length}) <title> tags detected in <head>.`,
                        file: relPath,
                    });
                } else {
                    const titleText = titleMatches[0][1].trim();
                    if (!titleText) {
                        warnings.push({
                            type: "missing-meta",
                            message: "Empty <title> tag in <head>.",
                            file: relPath,
                        });
                    }
                }

                // Canonical Check (for indexable pages)
                if (!isNoIndex) {
                    const canonicalMatches = [...headHtml.matchAll(/<link\s+[^>]*rel=["']canonical["'][^>]*>/gi)];
                    if (canonicalMatches.length === 0) {
                        warnings.push({
                            type: "missing-meta",
                            message: "Missing <link rel=\"canonical\"> tag in <head>.",
                            file: relPath,
                        });
                    } else if (canonicalMatches.length > 1) {
                        warnings.push({
                            type: "duplicate-meta",
                            message: `Multiple (${canonicalMatches.length}) <link rel="canonical"> tags detected in <head>.`,
                            file: relPath,
                        });
                    }

                    // x-default Check (multi-language sites only)
                    if (config.languages.length > 1) {
                        const hasXDefault =
                            /<link\s+[^>]*rel=["']alternate["'][^>]*hreflang=["']x-default["'][^>]*>/i.test(headHtml) ||
                            /<link\s+[^>]*hreflang=["']x-default["'][^>]*rel=["']alternate["'][^>]*>/i.test(headHtml);

                        if (!hasXDefault) {
                            warnings.push({
                                type: "missing-meta",
                                message: "Missing <link rel=\"alternate\" hreflang=\"x-default\"> tag in <head>. Multi-language sites should specify an x-default fallback.",
                                file: relPath,
                            });
                        }
                    }
                }
            }

            // 2. Heading Hierarchy Validation (checkHeadings)
            if (config.checkHeadings !== false && !is404) {
                const h1Matches = html.match(/<h1[\s>]/gi) || [];
                if (h1Matches.length === 0) {
                    warnings.push({
                        type: "heading-hierarchy",
                        message: "No <h1> heading found on page. Every page should have exactly one main <h1> heading for accessibility and SEO.",
                        file: relPath,
                    });
                } else if (h1Matches.length > 1) {
                    warnings.push({
                        type: "heading-hierarchy",
                        message: `Multiple (${h1Matches.length}) <h1> headings found on page. Avoid multiple <h1> tags for accessibility and SEO.`,
                        file: relPath,
                    });
                }
            }

            // 3. JSON-LD Syntax Validation (checkJsonLd)
            if (config.checkJsonLd !== false) {
                const jsonLdRegex = /<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
                const jsonLdMatches = [...html.matchAll(jsonLdRegex)];
                for (const match of jsonLdMatches) {
                    const rawJson = match[1].trim();
                    if (!rawJson) {
                        warnings.push({
                            type: "invalid-json-ld",
                            message: "Empty JSON-LD script block detected in <script type=\"application/ld+json\">.",
                            file: relPath,
                        });
                        continue;
                    }
                    try {
                        JSON.parse(rawJson);
                    } catch (err) {
                        warnings.push({
                            type: "invalid-json-ld",
                            message: `Malformed JSON-LD syntax: ${(err as Error).message}`,
                            file: relPath,
                        });
                    }
                }
            }
        }
    }

    return warnings;
}

/**
 * Print validation warnings to console with colored output.
 */
export function printWarnings(warnings: ValidationWarning[]): void {
    if (warnings.length === 0) return;

    console.warn("\n⚠️  Build Warnings & Guardrail Notices:");
    console.warn("─".repeat(50));

    for (const warning of warnings) {
        let icon = "⚠️";
        switch (warning.type) {
            case "missing-translation":
                icon = "🌐";
                break;
            case "missing-page":
                icon = "📄";
                break;
            case "broken-include":
                icon = "🔗";
                break;
            case "slug-hygiene":
                icon = "🧼";
                break;
            case "case-clash":
                icon = "🔠";
                break;
            case "direct-link":
                icon = "💡";
                break;
            case "broken-link":
                icon = "❌";
                break;
            case "broken-anchor":
                icon = "⚓";
                break;
            case "missing-meta":
                icon = "🏷️";
                break;
            case "duplicate-meta":
                icon = "♊";
                break;
            case "heading-hierarchy":
                icon = "📑";
                break;
            case "invalid-json-ld":
                icon = "🪪";
                break;
        }

        const location = warning.file ? ` (${warning.file})` : "";
        console.warn(`  ${icon} ${warning.message}${location}`);
    }

    console.warn("─".repeat(50));
    console.warn(`  Total: ${warnings.length} notice(s)\n`);
}
