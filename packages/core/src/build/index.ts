import { resolve } from "path";
import { loadConfig } from "./config.js";
import { discoverPages } from "./discover.js";
import { createPageRegistry } from "./registry.js";
import { validate, validateRenderedLinks, validateRenderedHtml, printWarnings } from "./validate.js";
import { renderPages } from "./render.js";
import { generateSitemap } from "./sitemap.js";
import { generateLlms } from "./llms.js";
import { buildMutex } from "./mutex.js";
import { acquireFileLock } from "./lockfile.js";
import type {
    BuildResult,
    ResolvedConfig,
    PageDescriptor,
    StaticSiteConfig,
    PageRegistry,
    ValidationWarning,
} from "../types.js";

/** Extended build result that also exposes the resolved config and pages for Vite plugin reuse */
export interface BuildResultInternal extends BuildResult {
    config: ResolvedConfig;
    allPages: PageDescriptor[];
    registry: PageRegistry;
    llms?: string;
}

/**
 * Main build function — orchestrates the entire static site build pipeline.
 * Protected by an in-process mutex and a cross-process filesystem lockfile
 * to prevent concurrent builds from corrupting the output directory.
 *
 * 1. Acquire in-process mutex (serializes builds within this Node process)
 * 2. Acquire filesystem lock (serializes builds across processes)
 * 3. Load config from build.config.js (includes i18n discovery)
 * 4. Discover pages via glob with identifiers and localized slugs
 * 5. Create PageRegistry and validate guardrails (slug collisions, hygiene)
 * 6. Render all pages × all languages
 * 7. Validate rendered HTML (dead links, broken anchor fragments)
 * 8. Generate sitemap.xml and optional llms.txt from all pages
 * 9. Release locks
 */
export async function build(options: {
    config: StaticSiteConfig;
    root?: string;
    changedFile?: string;
    /** Static assets directory for llms.txt ownership checks. Defaults to public. */
    publicDir?: string | false;
    /** Suppress console output during build */
    silent?: boolean;
}): Promise<BuildResultInternal> {
    const root = options.root ?? process.cwd();
    const log = options.silent ? () => {} : console.log.bind(console);

    // Acquire in-process mutex to serialize concurrent builds within this process
    if (buildMutex.isLocked) {
        log("\n⏳ Build already in progress, waiting...");
    }
    const releaseMutex = await buildMutex.acquire();

    // Resolve the output directory early for the lockfile (use default if not configured)
    const outputDir = resolve(root, options.config.outputDir ?? "dist");

    let releaseFileLock: (() => Promise<void>) | undefined;

    try {
        // Acquire cross-process filesystem lock
        releaseFileLock = await acquireFileLock(outputDir);

        log("\n🏗️  Static Site Builder");
        log("─".repeat(50));

        // 1. Load config (also discovers languages via i18n)
        log("📋 Loading config...");
        const { config, i18nData } = await loadConfig(root, options.config);
        log(`   Domain: ${config.domain}`);
        log(
            `   Languages: ${config.languages.join(", ")} (default: ${config.defaultLanguage})`
        );

        // 2. Discover pages
        log("🔍 Discovering pages...");
        const allPages = await discoverPages(config);
        const registry = createPageRegistry(allPages, config.languages);

        let pagesToRender = allPages;

        // A locale edit can change slugs referenced by other pages. Only narrow
        // the render pass for an actual page template, never for a colocated JSON file.
        const changedPath = options.changedFile && resolve(root, options.changedFile);
        const changedPage = changedPath && allPages.find(page => resolve(page.sourcePath) === changedPath);
        if (changedPage) {
            pagesToRender = [changedPage];
            log(`   Incremental: Recompiling ${pagesToRender.length} page(s)`);
        } else {
            log(`   Found ${allPages.length} page(s)`);
            for (const page of allPages) {
                const slugPreview = config.languages
                    .map((l) => `${l}: ${page.slugs[l] || "(index)"}`)
                    .join(", ");
                log(`   • [${page.identifier}] → ${slugPreview}`);
            }
        }

        // 3. Pre-render Validate (Guardrails: slug collisions, hygiene, case clashes)
        log("🛡️  Validating guardrails...");
        const preWarnings = await validate(config, pagesToRender, i18nData, registry, allPages);
        const allWarnings: ValidationWarning[] = [...preWarnings];

        // 4. Render
        log("📝 Rendering pages...");
        const { filesWritten, brokenPageRefs } = await renderPages(
            config,
            pagesToRender,
            i18nData,
            registry
        );
        log(`   Wrote ${filesWritten} HTML file(s)`);

        // Convert any unresolved page_url references into warnings
        for (const ref of brokenPageRefs) {
            allWarnings.push({
                type: "broken-link",
                message: `Unresolved page reference '${ref.target}'. No page found with this identifier, slug, or alias.`,
                file: ref.sourceFile,
            });
        }

        // 5. Post-render Validate (Dead link & anchor crawler, HTML guardrails)
        log("🔍 Crawling internal links & anchors...");
        const postWarnings = await validateRenderedLinks(config, pagesToRender, registry);
        allWarnings.push(...postWarnings);

        log("🛡️  Validating rendered HTML (SEO head, headings, JSON-LD)...");
        const htmlWarnings = await validateRenderedHtml(config, pagesToRender);
        allWarnings.push(...htmlWarnings);

        // 6. Site-wide files always use the full set of pages.
        // Run llms.txt before warning/strictLinks checks so broken page_url refs in llms.template are caught.
        const llmsBrokenRefs: Array<{ target: string | number; sourceFile?: string }> = [];
        const llms = await generateLlms(config, allPages, i18nData, registry, options.publicDir, llmsBrokenRefs);
        for (const ref of llmsBrokenRefs) {
            allWarnings.push({
                type: "broken-link",
                message: `Unresolved page reference '${ref.target}'. No page found with this identifier, slug, or alias.`,
                file: ref.sourceFile,
            });
        }

        if (!options.silent) {
            printWarnings(allWarnings);
        }

        // Enforce strictLinks if configured
        if (config.strictLinks) {
            const fatalLinks = allWarnings.filter(
                (w) => w.type === "broken-link" || w.type === "broken-anchor"
            );
            if (fatalLinks.length > 0) {
                throw new Error(
                    `Fatal: strictLinks is enabled and ${fatalLinks.length} broken link(s) or anchor(s) were found:\n` +
                        fatalLinks.map((w) => `  • ${w.message} (${w.file})`).join("\n")
                );
            }
        }

        log("🗺️  Generating sitemap...");
        await generateSitemap(config, allPages, log);
        if (llms !== undefined) log("✅ llms.txt generated");

        log("─".repeat(50));
        log("🎉 Build complete!\n");

        return {
            pages: allPages,
            languages: config.languages,
            warnings: allWarnings,
            filesWritten,
            config,
            allPages,
            registry,
            llms,
        };
    } finally {
        // Always release locks in reverse order, even if the build fails
        if (releaseFileLock) {
            await releaseFileLock();
        }
        releaseMutex();
    }
}
