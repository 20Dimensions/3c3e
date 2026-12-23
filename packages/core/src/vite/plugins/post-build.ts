import type { Plugin } from "vite";
import type { BuildContext } from "../types.js";
import { existsSync, readFileSync, copyFileSync } from "fs";
import { join, resolve } from "path";

/**
 * Plugin that runs after Vite has generated HTML chunks.
 * 1. Strips the intermediate outputDir prefix to prevent nested HTML outputs (e.g. dist/dist/en/index.html)
 * 2. Restores the cached sitemap.xml and optional llms.txt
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

            // Read the two transformed pages before moving assets. emitFile does
            // not guarantee that the new keys are available in this hook.
            const readPage = (page: string) => {
                const key = `${config.defaultLanguage}/${page}`;
                const asset = bundle[prefix + key] ?? bundle[key];
                if (asset?.type === "asset") {
                    return typeof asset.source === "string" ? asset.source : new TextDecoder().decode(asset.source);
                }
                const path = resolve(config.root, config.outputDir, key);
                return existsSync(path) ? readFileSync(path, "utf-8") : undefined;
            };
            const defaultHomeSource = readPage("index.html");
            const default404Source = readPage("404/index.html");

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

            if (ctx.cachedLlms !== undefined) {
                if (bundle["llms.txt"]) {
                    throw new Error("Another plugin already emitted llms.txt. Disable one generator or set llms: false.");
                }
                this.emitFile({ type: "asset", fileName: "llms.txt", source: ctx.cachedLlms });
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

            /** Helper to minify generated HTML without corrupting // inside attributes or URLs */
            const minifyHtml = (s: string) => s.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();
            /** Helper to minify generated JS strings by stripping standalone // comment lines */
            const minifyJs = (s: string) => s.replace(/^\s*\/\/.*$/gm, "").replace(/\s+/g, " ").trim();

            // --- Generate Redirect Files ---

            // 1. Root index.html (Portable JS-based redirect)
            // Designed for zero-glitch: minimal script in head, empty body.
            // Self-canonical on root + hreflang cluster (x-default + all languages) prevents Google Search Console canonical conflicts.
            const alternateLinks = config.languages
                .map((lang) => `<link rel="alternate" hreflang="${lang}" href="${config.domain}/${lang}/">`)
                .join("");

            // Extract favicon, icon links, and theme-color metadata from default language index.html if available
            let iconLinks = "";
            if (defaultHomeSource) {
                const iconMatches = defaultHomeSource.match(/<(?:link\s+[^>]*(?:rel=["'](?:icon|shortcut icon|apple-touch-icon|manifest)["'])[^>]*|meta\s+[^>]*(?:name=["'](?:apple-mobile-web-app-title|theme-color)["'])[^>]*)>/gi);
                if (iconMatches) {
                    iconLinks = iconMatches.join("\n");
                }
            }

            const indexHtml = minifyHtml(`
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
            if (default404Source) {
                emitIfMissing("404.html", default404Source, "Custom 404.html detected. Skipping automatic 404 generation.");
            }

            // 2. _worker.js (Cloudflare Pages server-side redirects)
            const workerJs = minifyJs(`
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

                            // Negotiate language from Accept-Language header respecting q-values
                            const acceptLang = request.headers.get('Accept-Language');
                            let targetLang = defaultLang;

                            if (acceptLang) {
                                const candidates = acceptLang
                                    .split(',')
                                    .map((entry, index) => {
                                        const parts = entry.split(';');
                                        const primary = (parts[0] || '').trim().toLowerCase().split('-')[0];
                                        let q = 1;
                                        for (let i = 1; i < parts.length; i++) {
                                            const param = parts[i].trim().toLowerCase();
                                            if (param.startsWith('q=')) {
                                                q = Number.parseFloat(param.slice(2));
                                                break;
                                            }
                                        }
                                        return { primary, q, index };
                                    })
                                    .filter((c) => c.primary && Number.isFinite(c.q) && c.q > 0)
                                    .sort((a, b) => b.q - a.q || a.index - b.index);

                                for (const candidate of candidates) {
                                    if (languages.includes(candidate.primary)) {
                                        targetLang = candidate.primary;
                                        break;
                                    }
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
