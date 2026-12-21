import { resolve, relative, join } from "path";
import fg from "fast-glob";
import { readFile, stat } from "fs/promises";
import { parseFrontmatter } from "./frontmatter.js";
import type { I18nData, PageDescriptor, ResolvedConfig } from "../types.js";

/**
 * Discover all .liquid page files in the pages directory.
 * Returns page descriptors with parsed frontmatter, localized slugs, and identifiers.
 */
export async function discoverPages(
    config: ResolvedConfig
): Promise<PageDescriptor[]> {
    const pagesDir = resolve(config.root, config.pagesDir);
    const pattern = join(pagesDir, "**/*.liquid").replace(/\\/g, "/");

    const files = await fg(pattern, {
        onlyFiles: true,
        absolute: true,
    });

    files.sort();
    const pages: PageDescriptor[] = [];
    const chunkSize = 50; // Process in chunks to prevent EMFILE max open files limit

    for (let i = 0; i < files.length; i += chunkSize) {
        const chunk = files.slice(i, i + chunkSize);
        const chunkPages = await Promise.all(
            chunk.map(async (file) => {
                const raw = await readFile(file, "utf-8");
                const { frontmatter, content } = parseFrontmatter(raw);

                const rel = relative(pagesDir, file);
                const canonicalSlug = deriveSlug(rel);

                // Discover page-specific translations (colocated {lang}.json files)
                const pageLocales: Record<string, string> = {};
                const pageLocaleData: I18nData = {};

                for (const lang of config.languages) {
                    const localePath = join(file, "..", `${lang}.json`);
                    try {
                        const fileStat = await stat(localePath);
                        if (fileStat.isFile()) {
                            pageLocales[lang] = localePath;
                            // Share one snapshot between slug discovery, HTML and llms.txt.
                            try {
                                const localeRaw = await readFile(localePath, "utf-8");
                                const parsed = JSON.parse(localeRaw);
                                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                                    pageLocaleData[lang] = parsed;
                                }
                            } catch (error) {
                                const reason = error instanceof SyntaxError ? "Invalid JSON in" : "Error reading";
                                console.warn(`⚠️  ${reason} page locale: ${localePath}`);
                            }
                        }
                    } catch {
                        // File doesn't exist, ignore
                    }
                }

                // Determine identifier
                const identifier =
                    frontmatter.identifier !== undefined
                        ? frontmatter.identifier
                        : canonicalSlug === ""
                            ? "index"
                            : canonicalSlug;

                // Determine aliases
                const rawAliases = frontmatter.aliases ?? frontmatter.alias;
                const aliases: (string | number)[] = Array.isArray(rawAliases)
                    ? rawAliases
                    : rawAliases !== undefined
                        ? [rawAliases]
                        : [];

                // Resolve localized slugs per language
                const slugs: Record<string, string> = {};
                const outputPaths: Record<string, string> = {};

                for (const lang of config.languages) {
                    let localizedSlug = canonicalSlug;

                    // Priority 1: Colocated locale JSON slug (e.g. de.json: { "slug": "ueber-uns" })
                    const localeSlug = pageLocaleData[lang]?.slug;
                    if (typeof localeSlug === "string") {
                        localizedSlug = sanitizeSlug(localeSlug);
                    }
                    // Priority 2: Frontmatter localized slug mapping (e.g. slug: { de: "ueber-uns" })
                    else if (
                        frontmatter.slug &&
                        typeof frontmatter.slug === "object" &&
                        typeof frontmatter.slug[lang] === "string"
                    ) {
                        localizedSlug = sanitizeSlug(frontmatter.slug[lang]);
                    }
                    // Priority 3: Frontmatter scalar slug override
                    else if (typeof frontmatter.slug === "string") {
                        localizedSlug = sanitizeSlug(frontmatter.slug);
                    }

                    slugs[lang] = localizedSlug;
                    outputPaths[lang] =
                        localizedSlug === ""
                            ? `${lang}/index.html`
                            : `${lang}/${localizedSlug}/index.html`;
                }

                const outputPattern =
                    canonicalSlug === ""
                        ? "{lang}/index.html"
                        : `{lang}/${canonicalSlug}/index.html`;

                return {
                    sourcePath: file,
                    identifier,
                    canonicalSlug,
                    slug: canonicalSlug, // Backward compatibility
                    slugs,
                    outputPaths,
                    aliases,
                    outputPattern,
                    frontmatter,
                    content,
                    pageLocales,
                    pageLocaleData,
                };
            })
        );
        pages.push(...chunkPages);
    }

    return pages;
}

/**
 * Derive a URL slug from a file path relative to the pages directory.
 *
 * Examples:
 *   'index.liquid'          → ''
 *   'pricing.liquid'        → 'pricing'
 *   'about/index.liquid'    → 'about'
 *   'about/team.liquid'     → 'about/team'
 */
function deriveSlug(relativePath: string): string {
    const withoutExt = relativePath.replace(/\.liquid$/, "");
    const normalized = withoutExt.replace(/\\/g, "/");

    if (normalized === "index") {
        return "";
    }

    if (normalized.endsWith("/index")) {
        return normalized.slice(0, -"/index".length);
    }

    return normalized;
}

/**
 * Clean and normalize a slug string.
 */
function sanitizeSlug(raw: string): string {
    const trimmed = raw.replace(/^\/+|\/+$/g, "").trim();
    if (trimmed === "index") return "";
    return trimmed;
}
