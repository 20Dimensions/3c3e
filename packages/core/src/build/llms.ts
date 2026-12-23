import { readFile, writeFile } from "fs/promises";
import { resolve } from "path";
import type { I18nData, PageDescriptor, PageRegistry, ResolvedConfig } from "../types.js";
import { fileExists } from "../utils.js";
import { getLiquidEngine } from "./engine.js";
import { localizedPath } from "./registry.js";
import { pageTranslations } from "./render.js";
import { isSitemapPage } from "./sitemap.js";

function selectPages(pages: PageDescriptor[], include?: readonly (string | number)[]) {
    // The page_url registry also accepts aliases and slugs. Only stable IDs belong here.
    const byId = new Map(pages.map(page => [page.identifier, page]));
    const selected = include?.map((id, index) => {
        const page = byId.get(id);
        if (!page) {
            throw new Error(`llms.include[${index}]: unknown page identifier '${id}'. Use the page's stable identifier.`);
        }
        return page;
    }) ?? pages;
    return selected.filter(page => isSitemapPage(page) && page.frontmatter.llms !== false &&
        !page.frontmatter.redirect && !page.frontmatter.redirectTo);
}

function languageName(lang: string): string {
    try {
        return new Intl.DisplayNames([lang], { type: "language" }).of(lang) ?? lang;
    } catch {
        return lang;
    }
}

function text(value: unknown): string {
    return typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
}

function field(data: unknown, key: string): string {
    return data && typeof data === "object" ? text((data as Record<string, unknown>)[key]) : "";
}

function escapeMarkdown(value: string): string {
    return value.replace(/[\\[\]*_`<>~]/g, "\\$&");
}

function pageLink(page: PageDescriptor, lang: string, i18nData: I18nData, url: string): string {
    const translations = pageTranslations(page, lang, i18nData);
    const local = page.pageLocaleData?.[lang];
    const overrides = local?.llms;
    const title = field(overrides, "title") || field(local?.meta, "title") ||
        text(local?.title) || text(page.frontmatter.title) ||
        field(translations.meta, "title") || text(translations.title) ||
        text(String(page.identifier));
    const description = field(overrides, "description") || field(local?.meta, "description") ||
        text(local?.description) || text(page.frontmatter.description) ||
        field(translations.meta, "description") || text(translations.description);
    const href = url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/[\s<>\\]/gu, encodeURIComponent);
    return `- [${escapeMarkdown(title)}](${href})` + (description ? `: ${escapeMarkdown(description)}` : "");
}

/** Render the authored text once, including all selected routes even during incremental builds. */
export async function generateLlms(
    config: ResolvedConfig,
    pages: PageDescriptor[],
    i18nData: I18nData,
    registry: PageRegistry,
    publicDir: string | false = "public",
    brokenPageRefs?: Array<{ target: string | number; sourceFile?: string }>
): Promise<string | undefined> {
    if (!config.llms) return;
    if (publicDir && await fileExists(resolve(config.root, publicDir, "llms.txt"))) {
        throw new Error(
            `Cannot generate /llms.txt: ${publicDir}/llms.txt already exists. ` +
            "Move the introduction into llms.template and remove the public file, or set llms: false."
        );
    }

    const selected = selectPages(pages, config.llms.include);
    const languages = [config.defaultLanguage, ...config.languages.filter(lang => lang !== config.defaultLanguage)];
    const sections: string[] = [];
    const seen = new Set<string>();
    for (const lang of languages) {
        const links: string[] = [];
        for (const page of selected) {
            const path = localizedPath(page, lang);
            const url = config.domain + path;
            if (path.endsWith("/404/") || seen.has(url)) continue;
            seen.add(url);
            links.push(pageLink(page, lang, i18nData, url));
        }
        if (links.length) sections.push(`## ${languageName(lang)}\n\n${links.join("\n")}`);
    }

    const liquid = getLiquidEngine(
        resolve(config.root, config.layoutsDir), resolve(config.root, config.componentsDir), config.liquidPlugins
    );
    const templatePath = resolve(config.root, config.llms.template);
    const template = await readFile(templatePath, "utf-8").catch(cause => {
        throw new Error(`Cannot read llms.template at ${templatePath}.`, { cause });
    });
    const context = {
        llms: { sections: sections.join("\n\n") },
        globals: config.globals ?? {},
        lang: config.defaultLanguage,
        allLangs: languages,
        i18n: i18nData[config.defaultLanguage],
        _pageRegistry: registry,
        _currentSourcePath: templatePath,
        _brokenPageRefs: brokenPageRefs,
    };
    const output = await liquid.parseAndRender(template, context, { globals: context });
    await writeFile(resolve(config.root, config.outputDir, "llms.txt"), output, "utf-8");
    return output;
}
