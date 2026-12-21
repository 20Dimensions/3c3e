import { resolve } from "path";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import type { Plugin } from "vite";
import { build } from "../../build/index.js";
import { fileExists } from "../../utils.js";
import type { StaticSiteConfig } from "../../types.js";
import type { BuildContext } from "../types.js"; // Needs to be created

/**
 * Plugin that runs the full static build on buildStart and configures
 * rollup inputs from discovered pages.
 * Reuses the config and pages from the build result (P3: avoids double loading).
 *
 * Handles build lock contention gracefully — if another process holds the
 * lock, this plugin will wait (with logging) rather than crash Vite.
 */
export function buildTriggerPlugin(options: StaticSiteConfig, ctx: BuildContext): Plugin {
    return {
        name: "liquid-site-builder:build",
        enforce: "pre",

        async config(viteConfig, { command }) {
            const root = viteConfig.root
                ? resolve(viteConfig.root)
                : process.cwd();

            if (command === "serve") {
                // Isolate dev HTML to a separate directory so that concurrent
                // production builds (vite build -> dist/) do not overwrite the
                // dev server's HTML files and corrupt asset paths.
                options.outputDir = ".liquid-dev";
            }

            // Run the full build and reuse its resolved config + discovered pages.
            // The build function handles mutex + lockfile internally.
            let result;
            try {
                result = await build({ root, config: options, publicDir: viteConfig.publicDir });
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                if (message.includes("Could not acquire build lock")) {
                    console.error(
                        "\n❌ [liquid-site-builder] Failed to start: another build process is holding the lock.\n" +
                        "   This usually happens when an AI agent runs 'npm run build' while 'npm run dev' is active.\n" +
                        "   Stop the other process and restart, or delete the lockfile mentioned above.\n"
                    );
                }
                throw err;
            }

            ctx.resolvedConfig = result.config;
            ctx.cachedLlms = result.llms;
            const pages = result.allPages;

            // Cache sitemap.xml because Vite's emptyOutDir will delete it before rollup outputs it
            const sitemapPath = resolve(root, ctx.resolvedConfig.outputDir, "sitemap.xml");
            if (await fileExists(sitemapPath)) {
                ctx.cachedSitemap = await readFile(sitemapPath, "utf-8");
            }

            // Generate rollup inputs from the rendered HTML files
            const input: Record<string, string> = {};

            for (const lang of ctx.resolvedConfig.languages) {
                for (const page of pages) {
                    const outputPath =
                        page.outputPaths?.[lang] ??
                        page.outputPattern.replace("{lang}", lang);
                    const key = outputPath.replace("/index.html", "").replace("index.html", "root");
                    const absPath = resolve(root, ctx.resolvedConfig.outputDir, outputPath);

                    if (existsSync(absPath)) {
                        input[key] = absPath;
                    }
                }
            }

            return {
                build: {
                    rollupOptions: {
                        input,
                    },
                },
            };
        },
    };
}
