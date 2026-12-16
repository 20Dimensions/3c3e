import { join, basename } from "path";
import type { Plugin, ViteDevServer } from "vite";
import { build } from "../../build/index.js";
import type { StaticSiteConfig } from "../../types.js";

/**
 * Plugin that watches .liquid, .json, and .env files for changes
 * and triggers a full rebuild + browser reload.
 *
 * Uses a generation counter to implement cancel-on-new-change:
 * if a newer file change arrives while a build is running (queued behind
 * the mutex), the older build's HMR reload is skipped to avoid flashing
 * stale content.
 */
export function fileWatcherPlugin(options: StaticSiteConfig): Plugin {
    return {
        name: "liquid-site-builder:watch",
        apply: "serve",

        configureServer(server: ViteDevServer) {
            const root = server.config.root;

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

            let buildTimeout: ReturnType<typeof setTimeout> | undefined;

            /**
             * Generation counter — incremented on every file change.
             * After a build completes, we compare the generation at build-start
             * to the current generation. If they differ, a newer change has
             * arrived and we skip the HMR reload (the newer build will handle it).
             */
            let generation = 0;

            server.watcher.on("change", (path: string) => {
                const fileName = basename(path);
                const isRelevant =
                    path.endsWith(".liquid") ||
                    path.endsWith(".json") ||
                    fileName.startsWith(".env");

                if (!isRelevant) return;

                // Bump generation on every relevant change
                generation++;

                // Debounce rapid file changes (e.g. AI agent saving multiple files)
                if (buildTimeout) clearTimeout(buildTimeout);

                buildTimeout = setTimeout(async () => {
                    const buildGeneration = generation;

                    console.log(`\n♻️  File changed: ${path}`);
                    console.log("   Rebuilding...\n");

                    try {
                        await build({ root, config: options, changedFile: path });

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
            });
        },
    };
}
