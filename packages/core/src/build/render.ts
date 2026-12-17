import { resolve } from "path";
import { readFile, writeFile, mkdir } from "fs/promises";
import type { Liquid } from "liquidjs";
import { getLiquidEngine } from "./engine.js";
import { createPageRegistry } from "./registry.js";
import type {
    ResolvedConfig,
    PageDescriptor,
    I18nData,
    RenderContext,
    TranslationData,
    PageRegistry,
} from "../types.js";

/** Maximum number of concurrent render+write operations per build pass */
const RENDER_CHUNK_SIZE = 50;

/** Layout names must match this pattern to prevent template injection */
const SAFE_LAYOUT_NAME = /^[a-zA-Z0-9_-]+$/;

/** Escape characters that could break out of a double-quoted HTML attribute */
function escapeHtmlAttr(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/**
 * Injects `<meta name="generator" content="...">` before `</head>` unless disabled,
 * empty, missing `<head>`, or already declared inside `<head>`.
 */
export function injectGeneratorMeta(
    html: string,
    generator: boolean | string | undefined
): string {
    if (generator === false) {
        return html;
    }

    const content = typeof generator === "string" ? generator.trim() : "3c3e";
    if (!content) {
        return html;
    }

    const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
    if (!headMatch) {
        return html;
    }

    if (/<meta\b[^>]*\bname\s*=\s*(?:"generator"|'generator'|generator(?=[\s/>]))/i.test(headMatch[1])) {
        return html;
    }

    const tag = `<meta name="generator" content="${escapeHtmlAttr(content)}">`;
    return html.replace(/<\/head>/i, (closing) => `    ${tag}\n${closing}`);
}

/** Merge page-local JSON into a private copy of the global translations. */
export function mergeTranslations(target: TranslationData, source: TranslationData): TranslationData {
    for (const [key, value] of Object.entries(source)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            const previous = Object.hasOwn(target, key) ? target[key] : undefined;
            const base = previous !== null && typeof previous === "object" && !Array.isArray(previous)
                ? previous as TranslationData : {};
            target[key] = mergeTranslations(base, value as TranslationData);
        } else {
            target[key] = value;
        }
    }
    return target;
}

/**
 * Render all pages for all languages and write the output HTML files.
 * Uses chunked concurrency to avoid exhausting file descriptors.
 */
export async function renderPages(
    config: ResolvedConfig,
    pages: PageDescriptor[],
    i18nData: I18nData,
    existingRegistry?: PageRegistry
): Promise<{ filesWritten: number; registry: PageRegistry; brokenPageRefs: Array<{ target: string | number; sourceFile?: string }> }> {
    const layoutsDir = resolve(config.root, config.layoutsDir);
    const componentsDir = resolve(config.root, config.componentsDir);

    const liquid = getLiquidEngine(layoutsDir, componentsDir, config.liquidPlugins || []);
    const registry = existingRegistry ?? createPageRegistry(pages, config.languages);
    const brokenPageRefs: Array<{ target: string | number; sourceFile?: string }> = [];

    // Collect all render tasks as { lang, page } tuples
    const tasks: Array<{ lang: string; page: PageDescriptor }> = [];
    for (const lang of config.languages) {
        for (const page of pages) {
            tasks.push({ lang, page });
        }
    }

    // Process in bounded chunks to prevent EMFILE / resource exhaustion
    for (let i = 0; i < tasks.length; i += RENDER_CHUNK_SIZE) {
        const chunk = tasks.slice(i, i + RENDER_CHUNK_SIZE);
        await Promise.all(
            chunk.map(async ({ lang, page }) => {
                let translations = i18nData[lang];
                if (page.pageLocales[lang]) {
                    try {
                        const pageLocalesRaw = await readFile(page.pageLocales[lang], "utf-8");
                        const pageLocales = JSON.parse(pageLocalesRaw) as TranslationData;
                        // Deep clone to avoid mutating the global translations for other pages
                        translations = mergeTranslations(structuredClone(translations), pageLocales);
                    } catch (err) {
                        // Only ignore ENOENT (file not found); re-warn on parse errors
                        if (err instanceof SyntaxError) {
                            console.warn(`⚠️  Invalid JSON in page locale: ${page.pageLocales[lang]}`);
                        } else if (err instanceof Error && "code" in err && (err as NodeJS.ErrnoException).code !== "ENOENT") {
                            console.warn(`⚠️  Error reading page locale: ${page.pageLocales[lang]}: ${err.message}`);
                        }
                    }
                }
                const html = await renderSinglePage(
                    liquid,
                    config,
                    page,
                    lang,
                    translations,
                    registry,
                    brokenPageRefs
                );

                const relativeOutputPath =
                    page.outputPaths?.[lang] ??
                    (page.outputPattern
                        ? page.outputPattern.replace("{lang}", lang)
                        : `${lang}/${page.canonicalSlug}/index.html`);

                const outputPath = resolve(
                    config.root,
                    config.outputDir,
                    relativeOutputPath
                );

                const outputDir = resolve(outputPath, "..");
                await mkdir(outputDir, { recursive: true });
                await writeFile(outputPath, html, "utf-8");
            })
        );
    }

    return { filesWritten: tasks.length, registry, brokenPageRefs };
}

/**
 * Render a single page for a single language.
 */
async function renderSinglePage(
    liquid: Liquid,
    config: ResolvedConfig,
    page: PageDescriptor,
    lang: string,
    translations: TranslationData,
    registry: PageRegistry,
    brokenPageRefs: Array<{ target: string | number; sourceFile?: string }>
): Promise<string> {
    const currentSlug = page.slugs?.[lang] ?? page.canonicalSlug ?? "";
    const pagePath = currentSlug ? `/${lang}/${currentSlug}/` : `/${lang}/`;
    const canonicalUrl = `${config.domain}${pagePath}`;

    const alternateUrls: Record<string, string> = {};
    const alternatePaths: Record<string, string> = {};
    for (const l of config.languages) {
        const altSlug = page.slugs?.[l] ?? page.canonicalSlug ?? "";
        const altPath = altSlug ? `/${l}/${altSlug}/` : `/${l}/`;
        alternateUrls[l] = `${config.domain}${altPath}`;
        alternatePaths[l] = altPath;
    }

    const isHomePage = (page.canonicalSlug ?? "") === "";
    const defSlug = page.slugs?.[config.defaultLanguage] ?? page.canonicalSlug ?? "";
    const defPath = defSlug ? `/${config.defaultLanguage}/${defSlug}/` : `/${config.defaultLanguage}/`;
    const xDefaultUrl = isHomePage ? `${config.domain}/` : `${config.domain}${defPath}`;
    alternateUrls["x-default"] = xDefaultUrl;

    const context: RenderContext & Record<string, unknown> = {
        i18n: translations,
        lang,
        allLangs: config.languages,
        globals: config.globals ?? {},
        canonicalUrl,
        alternateUrls,
        alternatePaths,
        xDefaultUrl,
        slug: currentSlug,
        page: page.frontmatter,
        _pageRegistry: registry,
        _currentSourcePath: page.sourcePath,
        _brokenPageRefs: brokenPageRefs,
    };

    const layoutName = page.frontmatter.layout;

    // Prevent template injection: layout names must be alphanumeric with hyphens/underscores
    if (!SAFE_LAYOUT_NAME.test(layoutName)) {
        throw new Error(
            `Invalid layout name '${layoutName}' in ${page.sourcePath}. Layout names may only contain letters, numbers, hyphens, and underscores.`
        );
    }

    // Extract any explicitly defined {% block ... %} ... {% endblock %} tags so they
    // sit at the root level of the template and are parsed correctly by Liquid's layout engine.
    let explicitBlocks = "";
    let implicitContent = page.content;
    let hasExplicitContentBlock = false;

    // Matches {% block name %} ... {% endblock %} across multiple lines non-greedily
    const blockRegex = /\{%\s*block\s+([a-zA-Z0-9_-]+)\s*%\}([\s\S]*?)\{%\s*endblock\s*%\}/g;

    implicitContent = implicitContent.replace(blockRegex, (match, blockName) => {
        if (blockName === "content") {
            hasExplicitContentBlock = true;
        }
        explicitBlocks += match + "\n";
        return ""; // remove from implicit content so it doesn't get double-rendered
    });

    let liquidTemplateStr = `{% layout '${layoutName}' %}\n${explicitBlocks}`;

    // Auto-wrap any stranded/implicit content into the default {% block content %}
    if (!hasExplicitContentBlock && implicitContent.trim().length > 0) {
        liquidTemplateStr += `{% block content %}${implicitContent}{% endblock %}`;
    }

    // Render the natively structured template
    const html = await liquid.parseAndRender(liquidTemplateStr, context, { globals: context });
    return injectGeneratorMeta(html, config.generator);
}
