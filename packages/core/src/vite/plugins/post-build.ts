import type { Plugin } from "vite";
import type { BuildContext } from "../types.js";
import { existsSync, readFileSync, copyFileSync } from "fs";
import { join, resolve } from "path";

/**
 * Plugin that runs after Vite has generated HTML chunks.
 * 1. Strips the intermediate outputDir prefix to prevent nested HTML outputs (e.g. dist/dist/en/index.html)
 * 2. Restores the cached sitemap.xml
 * 3. Generates root redirect files: index.html (JS-based), _worker.js (CF-based), _redirects (Generic)
 */
export function postBuildPlugin(ctx: BuildContext): Plugin {
    return {
        name: "liquid-site-builder:post-build",
        enforce: "post",

        generateBundle(_options, bundle) {
            if (!ctx.resolvedConfig) return;
            const config = ctx.resolvedConfig;
            const prefix = config.outputDir + (config.outputDir.endsWith("/") ? "" : "/");

            for (const key of Object.keys(bundle)) {
                if (key.startsWith(prefix)) {
                    const chunk = bundle[key];
                    const newKey = key.slice(prefix.length);

                    if (chunk.type === "asset") {
                        this.emitFile({
                            type: "asset",
                            fileName: newKey,
                            name: chunk.name || "asset", // Name might be undefined
                            source: chunk.source,
                        });
                        delete bundle[key];
                    }
                }
            }

            // Restore sitemap.xml into the root of the output directory
            if (ctx.cachedSitemap) {
                this.emitFile({
                    type: "asset",
                    fileName: "sitemap.xml",
                    source: ctx.cachedSitemap,
                });
            }


            /** Helper to emit a file only if it doesn't already exist in the bundle or on disk (e.g. from public/) */
            const emitIfMissing = (fileName: string, source: string | Uint8Array, warning?: string) => {
                const isInBundle = !!bundle[fileName];
                let isOnDisk = false;

                if (!isInBundle && ctx.resolvedConfig) {
                    const publicPath = join(ctx.resolvedConfig.root, "public", fileName);
                    isOnDisk = existsSync(publicPath);
                }

                if (isInBundle || isOnDisk) {
                    if (warning) {
                        console.warn(`[liquid-site-builder] ${warning}`);
                    }
                    return;
                }

                this.emitFile({
                    type: "asset",
                    fileName,
                    source,
                });
            };

            /** Helper to minify generated JS/HTML strings */
            const minify = (s: string) => s.replace(/(?<!:)\/\/.*$/gm, "").replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();

            // --- Generate Redirect Files ---

            // 1. Root index.html (Portable JS-based redirect)
            // Designed for zero-glitch: minimal script in head, empty body.
            // Self-canonical on root + hreflang cluster (x-default + all languages) prevents Google Search Console canonical conflicts.
            const alternateLinks = config.languages
                .map((lang) => `<link rel="alternate" hreflang="${lang}" href="${config.domain}/${lang}/">`)
                .join("");

            // Extract favicon, icon links, and theme-color metadata from default language index.html if available
            const defaultHomeKey = `${config.defaultLanguage}/index.html`;
            const defaultHomeAsset = bundle[defaultHomeKey];
            const defaultHomePath = resolve(config.root, config.outputDir, config.defaultLanguage, "index.html");
            let defaultHomeSource: string | undefined;

            if (defaultHomeAsset && defaultHomeAsset.type === "asset" && typeof defaultHomeAsset.source === "string") {
                defaultHomeSource = defaultHomeAsset.source;
            } else if (existsSync(defaultHomePath)) {
                defaultHomeSource = readFileSync(defaultHomePath, "utf-8");
            }

            let iconLinks = "";
            if (defaultHomeSource) {
                const iconMatches = defaultHomeSource.match(/<(?:link\s+[^>]*(?:rel=["'](?:icon|shortcut icon|apple-touch-icon|manifest)["'])[^>]*|meta\s+[^>]*(?:name=["'](?:apple-mobile-web-app-title|theme-color)["'])[^>]*)>/gi);
                if (iconMatches) {
                    iconLinks = iconMatches.join("\n");
                }
            }

            const indexHtml = minify(`
                <!DOCTYPE html>
                <html lang="${config.defaultLanguage}">
                <head>
                    <meta charset="utf-8">
                    <title>Redirecting...</title>
                    <link rel="canonical" href="${config.domain}/">
                    <link rel="alternate" hreflang="x-default" href="${config.domain}/">
                    ${alternateLinks}
                    ${iconLinks}
                    <script>
                        (function() {
                            var languages = ${JSON.stringify(config.languages)};
                            var defaultLang = ${JSON.stringify(config.defaultLanguage)};
                            var browserLangs = navigator.languages || [navigator.language || navigator.userLanguage];
                            var targetLang = defaultLang;

                            for (var i = 0; i < browserLangs.length; i++) {
                                var bLang = browserLangs[i].split('-')[0].toLowerCase();
                                if (languages.indexOf(bLang) !== -1) {
                                    targetLang = bLang;
                                    break;
                                }
                            }
                            window.location.replace('/' + targetLang + '/');
                        })();
                    </script>
                    <meta http-equiv="refresh" content="0; url=/${config.defaultLanguage}/">
                </head>
                <body>
                </body>
                </html>
            `);

            emitIfMissing("index.html", indexHtml, "Custom index.html detected. Skipping automatic redirect generation.");

            // 1b. Root 404.html (Fallback for Cloudflare Pages / hosting platforms to avoid soft-404)
            const default404Key = `${config.defaultLanguage}/404/index.html`;
            const default404Asset = bundle[default404Key];
            const default404Path = resolve(config.root, config.outputDir, config.defaultLanguage, "404/index.html");
            let default404Source: string | Uint8Array | undefined;

            if (default404Asset && default404Asset.type === "asset") {
                default404Source = default404Asset.source;
            } else if (existsSync(default404Path)) {
                default404Source = readFileSync(default404Path);
            }

            if (default404Source) {
                emitIfMissing("404.html", default404Source, "Custom 404.html detected. Skipping automatic 404 generation.");
            }

            // 2. _worker.js (Cloudflare Pages server-side redirects)
            const workerJs = minify(`
                export default {
                    async fetch(request, env) {
                        const url = new URL(request.url);
                        const path = url.pathname;

                        // Static assets (have file extension)
                        if (path.includes('.')) {
                            return env.ASSETS.fetch(request);
                        }

                        // Root redirect with language detection
                        if (path === '/') {
                            const languages = ${JSON.stringify(config.languages)};
                            const defaultLang = ${JSON.stringify(config.defaultLanguage)};

                            // Try to get language from Accept-Language header
                            const acceptLang = request.headers.get('Accept-Language');
                            let targetLang = defaultLang;

                            if (acceptLang) {
                                const detected = acceptLang.split(',')[0].split('-')[0].toLowerCase();
                                if (languages.includes(detected)) {
                                    targetLang = detected;
                                }
                            }

                            return Response.redirect(new URL('/' + targetLang + '/', url.origin), 302);
                        }

                        // Fallback to assets (handles subpages and 404s via Pages configuration)
                        return env.ASSETS.fetch(request);
                    }
                };
            `);

            emitIfMissing("_worker.js", workerJs, "Custom _worker.js detected. Skipping automatic Cloudflare worker generation.");

            // 3. _redirects (Generic fallback for Netlify/etc)
            const redirects = `/ /${config.defaultLanguage}/ 302`;
            emitIfMissing("_redirects", redirects, `Custom _redirects detected. Skipping automatic redirect generation. Ensure you have a rule like "/ /${config.defaultLanguage}/ 302" for language detection.`);
        },

        closeBundle() {
            if (!ctx.resolvedConfig) return;
            const config = ctx.resolvedConfig;
            const outputDir = resolve(config.root, config.outputDir);
            const target404 = resolve(outputDir, "404.html");
            const source404 = resolve(outputDir, config.defaultLanguage, "404/index.html");

            if (!existsSync(target404) && existsSync(source404)) {
                copyFileSync(source404, target404);
            }
        },
    };
}
