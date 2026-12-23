import { trimTrailingSlashes } from "../utils.js";
import { resolve, sep } from "path";
import type { StaticSiteConfig, ResolvedConfig, I18nData } from "../types.js";
import { loadI18n } from "./i18n.js";

// ─── Defaults ───────────────────────────────────────────────────────

const DEFAULTS = {
    pagesDir: "src/liquid/pages",
    componentsDir: "src/liquid/components",
    layoutsDir: "src/liquid/layouts",
    localesDir: "src/liquid/locales",
    outputDir: "dist",
} as const;

// ─── Validation helpers ─────────────────────────────────────────────

/** Ensure the domain is a valid http(s) URL. */
function validateDomain(domain: string | undefined): asserts domain is string {
    if (!domain) {
        throw new Error("liquidSitePlugin: 'domain' is required in plugin options.");
    }

    try {
        const parsed = new URL(domain);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            throw new Error("liquidSitePlugin: 'domain' must use http or https protocol.");
        }
    } catch (err) {
        if (err instanceof Error && err.message.includes("protocol")) {
            throw err;
        }
        throw new Error(
            "liquidSitePlugin: 'domain' must be a valid URL (e.g. 'https://example.com').",
            { cause: err }
        );
    }
}

/** Ensure the default language exists and has a matching locale. */
function validateDefaultLanguage(
    defaultLanguage: string | undefined,
    languages: string[],
    localesDir: string
): asserts defaultLanguage is string {
    if (!defaultLanguage) {
        throw new Error("liquidSitePlugin: 'defaultLanguage' is required in plugin options.");
    }

    if (!languages.includes(defaultLanguage)) {
        throw new Error(
            `defaultLanguage '${defaultLanguage}' has no matching locale file in ${localesDir}. ` +
            `Available: ${languages.join(", ")}`
        );
    }
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Resolve the static site configuration from inline plugin options.
 *
 * 1. Validate required fields
 * 2. Load i18n data from locale files
 * 3. Return the resolved config with defaults applied
 */
export async function loadConfig(
    root: string,
    userConfig: StaticSiteConfig
): Promise<{ config: ResolvedConfig; i18nData: I18nData }> {
    // Validate required fields
    validateDomain(userConfig.domain);

    // Load i18n and detect languages
    const localesDir = userConfig.localesDir ?? DEFAULTS.localesDir;
    const i18nData = await loadI18n(resolve(root, localesDir));
    const languages = Object.keys(i18nData);

    if (languages.length === 0) {
        throw new Error(
            `No locale files found in ${localesDir}. Add at least one .json file (e.g. en.json).`
        );
    }

    validateDefaultLanguage(userConfig.defaultLanguage, languages, localesDir);

    const pagesDir = userConfig.pagesDir ?? DEFAULTS.pagesDir;
    const outputDir = userConfig.outputDir ?? DEFAULTS.outputDir;
    const llms = userConfig.llms ?? false;
    if (llms !== false) {
        if (typeof llms.template !== "string" || !llms.template.trim()) {
            throw new Error("llms.template must be a non-empty path to a Liquid template.");
        }
        const template = resolve(root, llms.template);
        if (template.startsWith(resolve(root, pagesDir) + sep)) {
            throw new Error("Move llms.template outside pagesDir so it is not discovered as an HTML page.");
        }
        const resolvedOut = resolve(root, outputDir);
        const resolvedRoot = resolve(root);
        if (
            (resolvedOut !== resolvedRoot && template.startsWith(resolvedOut + sep)) ||
            template === resolve(resolvedOut, "llms.txt")
        ) {
            throw new Error("Move llms.template outside outputDir to avoid overwriting the template with /llms.txt.");
        }
        if (llms.include !== undefined && !Array.isArray(llms.include)) {
            throw new Error("llms.include must be an array of page identifiers.");
        }
    }

    // Merge user config with defaults
    const config: ResolvedConfig = {
        domain: trimTrailingSlashes(userConfig.domain),
        defaultLanguage: userConfig.defaultLanguage,
        pagesDir,
        llms,
        componentsDir: userConfig.componentsDir ?? DEFAULTS.componentsDir,
        layoutsDir: userConfig.layoutsDir ?? DEFAULTS.layoutsDir,
        localesDir,
        outputDir,
        globals: userConfig.globals,
        liquidPlugins: userConfig.liquidPlugins,
        plugins: userConfig.plugins || [],
        root,
        languages,
        iconsDir: userConfig.iconsDir ?? "src/icons",
        warnDirectLinks: userConfig.warnDirectLinks ?? true,
        strictLinks: userConfig.strictLinks ?? false,
        checkAnchors: userConfig.checkAnchors ?? true,
        ignoreRoutes: userConfig.ignoreRoutes ?? [],
        checkHead: userConfig.checkHead ?? true,
        checkHeadings: userConfig.checkHeadings ?? true,
        checkJsonLd: userConfig.checkJsonLd ?? true,
        generator: userConfig.generator ?? true,
    };

    return { config, i18nData };
}
