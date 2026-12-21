import type { Plugin } from "vite";
import type { Liquid } from "liquidjs";

/** Type for LiquidJS plugins */
type LiquidPlugin = Parameters<Liquid["plugin"]>[0];

export interface LlmsConfig {
    /** Project-relative path to the standalone Liquid template outside pagesDir. */
    template: string;
    /** Stable page identifiers in display order. Defaults to all eligible pages. */
    include?: readonly (string | number)[];
}

/**
 * Configuration for the static site builder.
 * Loaded from `build.config.js` or `build.config.ts` in the consumer project root.
 */
export interface StaticSiteConfig {
    /** The production domain, used for canonical URLs and sitemap. e.g. 'https://navelo.app' */
    domain: string;

    /** The default language code, used for root redirect. e.g. 'en' */
    defaultLanguage: string;

    /** Generate a curated multilingual /llms.txt. Disabled by default. */
    llms?: false | LlmsConfig;

    /** Directory containing .liquid page templates. Default: 'src/liquid/pages' */
    pagesDir?: string;

    /** Directory containing .liquid partial components. Default: 'src/liquid/components' */
    componentsDir?: string;

    /** Directory containing SVG icons to generate a spritemap (Vite plugin only). Default: 'src/icons' */
    iconsDir?: string;

    /** Directory containing .liquid layout templates. Default: 'src/liquid/layouts' */
    layoutsDir?: string;

    /** Directory containing locale JSON files. Default: 'src/liquid/locales' */
    localesDir?: string;

    /** Output directory for generated HTML files. Default: '.' (project root) */
    outputDir?: string;

    /** Global variables available in every Liquid template via {{ globals.key }}. Optional. */
    globals?: Record<string, unknown>;

    /** Custom LiquidJS plugins to register */
    liquidPlugins?: LiquidPlugin[];

    /** Integrated SiteBuilder plugins (combining Vite + Liquid add-ons) */
    plugins?: SiteBuilderPlugin[];

    /**
     * If true, warns when hardcoded direct internal links (e.g. href="/de/...") are used
     * instead of the resilient {{ 'identifier' | page_url }} filter. Default: true.
     */
    warnDirectLinks?: boolean;

    /**
     * If true, fails the build when broken internal links or broken anchors are detected.
     * Default: false (outputs warnings).
     */
    strictLinks?: boolean;

    /**
     * If true, validates internal #anchor fragments against id/name attributes in the target HTML.
     * Default: true.
     */
    checkAnchors?: boolean;

    /**
     * Route patterns to exempt from direct-link warnings and dead-link crawling.
     * Useful for dynamic SPA app routes, external dashboards, or portal entrypoints (e.g. ['/hub/*', '/app/*']).
     * Default: [].
     */
    ignoreRoutes?: string[];

    /**
     * If true, validates rendered HTML head elements (canonical, title, x-default).
     * Default: true.
     */
    checkHead?: boolean;

    /**
     * If true, validates that each rendered page has exactly one <h1> heading.
     * Default: true.
     */
    checkHeadings?: boolean;

    /**
     * If true, validates JSON-LD syntax in <script type="application/ld+json"> blocks.
     * Default: true.
     */
    checkJsonLd?: boolean;

    /**
     * Injects `<meta name="generator" content="3c3e">` into `<head>` during rendering
     * unless the template already defines a generator meta tag.
     * Set to `false` to disable, or pass a custom string value. Default: `true`.
     */
    generator?: boolean | string;
}

/** Resolved config with all defaults applied */
export interface ResolvedConfig extends Required<Omit<StaticSiteConfig, "globals" | "liquidPlugins" | "llms">> {
    globals?: Record<string, unknown>;
    liquidPlugins?: LiquidPlugin[];
    llms?: StaticSiteConfig["llms"];
    /** Absolute path to the project root */
    root: string;
    /** All detected language codes */
    languages: string[];
}

/** Frontmatter parsed from a .liquid page file */
export interface Frontmatter {
    /**
     * Unique stable identifier for the page (e.g. 'about', 'pricing', or a numeric ID 42).
     * If omitted, defaults to the canonical route slug derived from the file path.
     */
    identifier?: string | number;

    /**
     * Custom slug override or localized slugs dictionary.
     * Examples:
     *   slug: "custom-path"
     *   slug: { en: "about-us", de: "ueber-uns" }
     */
    slug?: string | Record<string, string>;

    /**
     * Additional lookup aliases for this page that can be resolved via `page_url`.
     */
    aliases?: (string | number)[];

    /** Layout to use. Default: 'default' */
    layout: string;

    /** Sitemap priority (0.0 - 1.0). Default: 0.5 */
    priority: number;

    /** If true, page is excluded from sitemap. Default: false */
    noindex?: boolean;

    /** If false, page is excluded from sitemap. Default: true */
    sitemap?: boolean;

    /** Set to false to omit this page from llms.txt in all languages. */
    llms?: boolean;

    /** Optional translation key override for <title>. If not set, uses i18n.meta.title */
    title?: string;

    /** Optional translation key override for meta description */
    description?: string;

    /** Any additional custom frontmatter fields */
    [key: string]: unknown;
}

/** A discovered page in the site */
export interface PageDescriptor {
    /** Absolute path to the source .liquid file */
    sourcePath: string;

    /**
     * Unique stable identifier for the page (string or number).
     */
    identifier: string | number;

    /**
     * Canonical slug derived from the file path, e.g. 'pricing' or 'about/team'.
     * Empty string for index pages.
     */
    canonicalSlug: string;

    /** Backward-compatible alias for canonicalSlug */
    slug: string;

    /**
     * Localized slugs for each supported language, e.g. { en: "about", de: "ueber-uns" }.
     */
    slugs: Record<string, string>;

    /**
     * Localized output file paths relative to outputDir, keyed by language.
     * E.g. { en: "en/about/index.html", de: "de/ueber-uns/index.html" }.
     */
    outputPaths: Record<string, string>;

    /** Registered lookup aliases for this page */
    aliases: (string | number)[];

    /** Backward-compatible output path pattern, e.g. '{lang}/pricing/index.html' */
    outputPattern: string;

    /** Parsed frontmatter from the page */
    frontmatter: Frontmatter;

    /** Raw Liquid content (without frontmatter) */
    content: string;

    /** Absolute paths to page-specific translation files, keyed by language code */
    pageLocales: Record<string, string>;

    /** Colocated JSON read during discovery, before merging with global translations. */
    pageLocaleData?: I18nData;
}

/** Translation data for a single language */
export type TranslationData = Record<string, unknown>;

/** Map of language code to translation data */
export type I18nData = Record<string, TranslationData>;

/** Context injected into every Liquid template during rendering */
export interface RenderContext {
    /** Full translation object for the current language */
    i18n: TranslationData;

    /** Current language code */
    lang: string;

    /** All available language codes */
    allLangs: string[];

    /** Global variables from build.config.js */
    globals: Record<string, unknown>;

    /** Full canonical URL for this page + language combo */
    canonicalUrl: string;

    /** Map of language code to full URL, for hreflang tags */
    alternateUrls: Record<string, string>;

    /** Full URL for hreflang="x-default" (points to root domain for homepage, or defaultLanguage URL for subpages) */
    xDefaultUrl: string;

    /** Map of language code to its relative path representation (for site navigation) */
    alternatePaths: Record<string, string>;

    /** The slug of the current page. Empty string for index pages. */
    slug: string;

    /** Frontmatter data for the current page */
    page: Frontmatter;
}

/** Warning types emitted during site validation and guardrail checks */
export type ValidationWarningType =
    | "missing-translation"
    | "missing-page"
    | "broken-include"
    | "slug-collision"
    | "missing-slug"
    | "slug-hygiene"
    | "direct-link"
    | "broken-link"
    | "broken-anchor"
    | "case-clash"
    | "missing-meta"
    | "duplicate-meta"
    | "heading-hierarchy"
    | "invalid-json-ld"
    | "unoptimized-image"
    | (string & {});

/** Validation warning emitted during the build */
export interface ValidationWarning {
    /** Warning type */
    type: ValidationWarningType;

    /** Human-readable message */
    message: string;

    /** Source file path (if applicable) */
    file?: string;

    /** Line number in source file (if applicable) */
    line?: number;
}

/** Registry that indexes all pages, resolves localized links, and detects collisions */
export interface PageRegistry {
    /** All registered pages */
    pages: PageDescriptor[];

    /** Look up a page by its identifier, canonical slug, or alias */
    getByIdentifier(id: string | number): PageDescriptor | undefined;

    /** Resolve an identifier (and optional hash fragment) to its localized URL for the given language */
    resolveUrl(id: string | number, lang: string, hash?: string): string | undefined;

    /** Get a set of all valid root-relative paths generated by the site (e.g. '/en/', '/de/ueber-uns/') */
    getAllRoutes(): Set<string>;

    /** Detect if any pages collide on the exact same localized output route */
    findCollisions(): Array<{ path: string; pages: PageDescriptor[]; lang: string }>;
}

/** Build result returned after a successful build */
export interface BuildResult {
    /** All discovered pages */
    pages: PageDescriptor[];

    /** All detected languages */
    languages: string[];

    /** Validation warnings encountered */
    warnings: ValidationWarning[];

    /** Number of HTML files written */
    filesWritten: number;
}

/** Vite plugin factory signature */
export type StaticSitePluginFactory = (
    options: StaticSiteConfig
) => Plugin[];

/** Context provided to plugin validation hooks */
export interface PluginValidationContext {
    /** Resolved static site configuration */
    config: ResolvedConfig;
    /** All discovered pages */
    pages: PageDescriptor[];
    /** All loaded translation data */
    i18nData: I18nData;
    /** Page registry for route lookups */
    registry?: PageRegistry;
}

/** A unified plugin interface for @20dimensions/3c3e */
export interface SiteBuilderPlugin {
    /** Unique name of the plugin */
    name: string;
    /** Vite plugins to include in the build pipeline */
    vitePlugins?: Plugin[];
    /** Liquid tags/filters to register with the engine */
    liquidPlugins?: LiquidPlugin[];
    /** Optional validation hook called during guardrail validation */
    validate?: (context: PluginValidationContext) => Promise<ValidationWarning[]> | ValidationWarning[];
}
