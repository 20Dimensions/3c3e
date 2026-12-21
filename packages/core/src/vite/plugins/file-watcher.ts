import { join, basename, resolve, sep } from "path";
import type { Plugin, ViteDevServer } from "vite";
import { build } from "../../build/index.js";
import type { StaticSiteConfig } from "../../types.js";
import type { BuildContext } from "../types.js";

/**
 * Plugin that watches .liquid, .json, and .env files for changes
 * and triggers a full rebuild + browser reload.
 *
 * Uses a generation counter to implement cancel-on-new-change:
 * if a newer file change arrives while a build is running (queued behind
 * the mutex), the older build's HMR reload is skipped to avoid flashing
 * stale content.
 */
export function fileWatcherPlugin(options: StaticSiteConfig, ctx: BuildContext): Plugin {
    let buildTimeout: ReturnType<typeof setTimeout> | undefined;

    return {
        name: "liquid-site-builder:watch",
        apply: "serve",

        closeBundle() {
            clearTimeout(buildTimeout);
        },

        configureServer(server: ViteDevServer) {
            const root = server.config.root;
            const template = options.llms && resolve(root, options.llms.template);

            // Watch all relevant source files
            const watchPatterns = [
                join(root, "src/**/*.liquid").replace(/\\/g, "/"),
                join(root, "src/**/*.json").replace(/\\/g, "/"),
                join(root, ".env").replace(/\\/g, "/"),
                join(root, ".env.*").replace(/\\/g, "/"),
            ];

            for (const pattern of watchPatterns) {
                server.watcher.add(pattern);
            }
            if (template) server.watcher.add(template);

            const pending = new Set<string>();

            /**
             * Generation counter — incremented on every file change.
             * After a build completes, we compare the generation at build-start
             * to the current generation. If they differ, a newer change has
             * arrived and we skip the HMR reload (the newer build will handle it).
             */
            let generation = 0;

            const rebuild = (path: string) => {
                path = resolve(root, path);
                const fileName = basename(path);
                const isRelevant =
                    path === template ||
                    path.endsWith(".liquid") ||
                    path.endsWith(".json") ||
                    fileName.startsWith(".env");

                if (!isRelevant) return;

                // Bump generation on every relevant change
                generation++;

                // Debounce rapid file changes (e.g. AI agent saving multiple files)
                pending.add(path);
                if (buildTimeout) clearTimeout(buildTimeout);

                buildTimeout = setTimeout(async () => {
                    const buildGeneration = generation;
                    // A burst of saves can include both a page and its locale JSON.
                    const changedFile = pending.size === 1 ? path : undefined;
                    pending.clear();

                    console.log(`\n♻️  File changed: ${path}`);
                    console.log("   Rebuilding...\n");

                    try {
                        const result = await build({
                            root, config: options, changedFile, publicDir: server.config.publicDir || false,
                        });
                        ctx.cachedLlms = result.llms;
                        ctx.resolvedConfig = result.config;

                        // Only send HMR reload if no newer change has arrived
                        if (buildGeneration === generation) {
                            server.ws.send({ type: "full-reload" });
                        } else {
                            console.log("   ⏭️  Skipping reload — a newer build is queued.\n");
                        }
                    } catch (err) {
                        console.error("❌ Build failed:", err);
                    }
                }, 100);
            };
            server.watcher.on("change", rebuild);
            if (template && ctx.resolvedConfig) {
                const dirs = [ctx.resolvedConfig.pagesDir, ctx.resolvedConfig.localesDir]
                    .map(dir => resolve(root, dir) + sep);
                server.watcher.add(dirs);
                const onStructureChange = (path: string) => {
                    const absolute = resolve(root, path);
                    if (absolute === template || dirs.some(dir => absolute.startsWith(dir))) rebuild(absolute);
                };
                server.watcher.on("add", onStructureChange);
                server.watcher.on("unlink", onStructureChange);
            }
        },
    };
}
