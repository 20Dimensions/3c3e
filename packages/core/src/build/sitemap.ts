import { resolve } from "path";
import { writeFile, stat, mkdir } from "fs/promises";
import { execFile } from "child_process";
import { promisify } from "util";
import { escapeXml } from "../utils.js";
import { localizedPath } from "./registry.js";
import type { ResolvedConfig, PageDescriptor } from "../types.js";

const execFileAsync = promisify(execFile);

/**
 * Stat a file and return its mtime as a YYYY-MM-DD string.
 * Uses `git log` first for accurate commit dates, then falls back to `fs.stat`.
 */
async function getFileLastmod(filePath: string, cwd: string, fallback: string): Promise<string> {
    try {
        // Try git log first
        const { stdout } = await execFileAsync("git", ["log", "-1", "--format=%aI", "--", filePath], { cwd });
        const dateStr = stdout.trim();
        if (dateStr) {
            return dateStr.split("T")[0];
        }
    } catch {
        // Fallthrough
    }

    try {
        // Fallback to fs.stat
        const s = await stat(filePath);
        return s.mtime.toISOString().split("T")[0];
    } catch {
        return fallback;
    }
}

export function isSitemapPage(page: PageDescriptor): boolean {
    return !page.frontmatter.noindex && page.frontmatter.sitemap !== false &&
        ![page.canonicalSlug, page.slug].some(slug => slug === "404" || slug?.endsWith("/404"));
}

/**
 * Generate a sitemap.xml from discovered pages.
 * Respects frontmatter `noindex` (excluded) and `priority`.
 * Generates <xhtml:link> alternates for all languages.
 */
export async function generateSitemap(
    config: ResolvedConfig,
    pages: PageDescriptor[],
    log: (msg: string) => void = () => { }
): Promise<void> {
    const indexablePages = pages.filter(isSitemapPage);

    const fallbackDate = new Date().toISOString().split("T")[0];

    // Pre-cache page source lastmods and page locale lastmods to batch operations concurrently
    const pageSourceLastmodMap = new Map<string, string>();
    const pageLocaleLastmodMap = new Map<string, string>();

    await Promise.all(
        indexablePages.map(async (page) => {
            pageSourceLastmodMap.set(page.sourcePath, await getFileLastmod(page.sourcePath, config.root, fallbackDate));

            await Promise.all(config.languages.map(async (lang) => {
                if (page.pageLocales && page.pageLocales[lang]) {
                    pageLocaleLastmodMap.set(page.pageLocales[lang], await getFileLastmod(page.pageLocales[lang], config.root, fallbackDate));
                }
            }));
        })
    );

    const urlEntries: string[] = [];

    for (const page of indexablePages) {
        const pageSourceLastmod = pageSourceLastmodMap.get(page.sourcePath) ?? fallbackDate;

        for (const lang of config.languages) {
            const fullUrl = config.domain + localizedPath(page, lang);

            // Calculate final lastmod for this lang x page combination
            let lastmod = pageSourceLastmod;
            if (page.pageLocales && page.pageLocales[lang]) {
                const pageLocaleLastmod = pageLocaleLastmodMap.get(page.pageLocales[lang]) ?? fallbackDate;
                if (pageLocaleLastmod > lastmod) {
                    lastmod = pageLocaleLastmod;
                }
            }

            const isHomePage = (page.canonicalSlug ?? page.slug ?? "") === "";
            const defPath = localizedPath(page, config.defaultLanguage);
            const xDefaultUrl = isHomePage ? `${config.domain}/` : `${config.domain}${defPath}`;

            // Generate alternate links for all languages plus x-default
            const alternatesList = config.languages
                .map((altLang) => {
                    const altPath = localizedPath(page, altLang);
                    return `    <xhtml:link rel="alternate" hreflang="${escapeXml(altLang)}" href="${escapeXml(config.domain + altPath)}"/>`;
                });
            alternatesList.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(xDefaultUrl)}"/>`);
            const alternates = alternatesList.join("\n");

            urlEntries.push(
`  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${page.frontmatter.priority}</priority>
${alternates}
  </url>`);
        }
    }

    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urlEntries.join("\n")}
</urlset>`;

    const outputPath = resolve(config.root, config.outputDir, "sitemap.xml");
    const outputDir = resolve(outputPath, "..");
    await mkdir(outputDir, { recursive: true });
    await writeFile(outputPath, sitemap, "utf-8");
    log("✅ sitemap.xml generated");
}
