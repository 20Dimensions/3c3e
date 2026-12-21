import { join } from "path";
import { readFile } from "fs/promises";
import type { Plugin, ViteDevServer } from "vite";
import { fileExists } from "../../utils.js";
import type { BuildContext } from "../types.js";

/**
 * Plugin that serves generated HTML from the output directory during dev,
 * handles root redirects, and provides 404 fallbacks.
 * Uses async file existence checks to avoid blocking the event loop.
 */
export function serveHtmlPlugin(ctx: BuildContext): Plugin {
    return {
        name: "liquid-site-builder:serve-html",
        apply: "serve",

        configureServer(server: ViteDevServer) {
            server.middlewares.use(async (req, res, next) => {
                if (!ctx.resolvedConfig) return next();

                const url = req.url?.split("?")[0] || "/";

                if (url === "/llms.txt" && ctx.cachedLlms !== undefined) {
                    res.setHeader("Content-Type", "text/plain; charset=utf-8");
                    res.setHeader("Cache-Control", "no-cache");
                    res.end(ctx.cachedLlms);
                    return;
                }

                // Allow Vite/other plugins to handle internal routes like /__spritemap, /@vite/client, and app/api routes
                if (url.startsWith("/__") || url.startsWith("/@") || url.startsWith("/hub") || url.startsWith("/u/") || url.startsWith("/api")) return next();

                // 1. Root redirect with language detection
                if (url === "/") {
                    const config = ctx.resolvedConfig;
                    const languages = config.languages;
                    const defaultLang = config.defaultLanguage;

                    const acceptLang = req.headers["accept-language"];
                    let targetLang = defaultLang;

                    if (acceptLang) {
                        const detected = acceptLang.split(",")[0].split("-")[0].toLowerCase();
                        if (languages.includes(detected)) {
                            targetLang = detected;
                        }
                    }

                    res.writeHead(302, { Location: `/${targetLang}/` });
                    res.end();
                    return;
                }

                // 2. Map URL to physical HTML file path in outputDir
                let htmlPath = url;
                if (htmlPath.endsWith("/")) {
                    htmlPath += "index.html";
                } else if (!htmlPath.endsWith(".html")) {
                    // Check if it's an asset request (.css, .js) - let Vite handle it
                    if (htmlPath.includes(".")) return next();
                    htmlPath += "/index.html";
                }

                const absPath = join(ctx.resolvedConfig.root, ctx.resolvedConfig.outputDir, htmlPath);

                if (await fileExists(absPath)) {
                    try {
                        let html = await readFile(absPath, "utf-8");
                        html = await server.transformIndexHtml(url, html);
                        res.setHeader("Content-Type", "text/html");
                        res.writeHead(200);
                        res.end(html);
                        return;
                    } catch (e) {
                        console.error("Error serving HTML:", e);
                    }
                }

                // 3. Fallback to 404 page
                // Guess language from URL (e.g. /de/something)
                const langMatch = url.match(/^\/([a-z]{2})(?:-[a-zA-Z]{2})?\//);
                const lang = langMatch ? langMatch[1] : ctx.resolvedConfig.defaultLanguage;

                const notFoundPath = join(ctx.resolvedConfig.root, ctx.resolvedConfig.outputDir, lang, "404", "index.html");
                const defaultNotFoundPath = join(ctx.resolvedConfig.root, ctx.resolvedConfig.outputDir, ctx.resolvedConfig.defaultLanguage, "404", "index.html");

                let target404: string | null = null;
                if (await fileExists(notFoundPath)) {
                    target404 = notFoundPath;
                } else if (await fileExists(defaultNotFoundPath)) {
                    target404 = defaultNotFoundPath;
                }

                if (target404) {
                    try {
                        let html = await readFile(target404, "utf-8");
                        html = await server.transformIndexHtml(url, html);
                        res.setHeader("Content-Type", "text/html");
                        res.writeHead(404);
                        res.end(html);
                        return;
                    } catch (e) {
                        console.error("Error serving 404 HTML:", e);
                    }
                }

                next();
            });
        },
    };
}
