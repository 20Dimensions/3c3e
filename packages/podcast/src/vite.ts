import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite";
import { generateChaptersJson, generatePodcastRss } from "./rss.js";
import { inferAudioMimeType, type PodcastStore } from "./store.js";
import type { PodcastPluginConfig } from "./types.js";

/** Vite plugin serving /feed.xml, cover art, chapters, and HTTP 206 audio in dev, and emitting assets in build */
export function podcastVitePlugin(config: PodcastPluginConfig, store: PodcastStore): Plugin {
    let viteConfig: ResolvedConfig;
    const feedPath = normalizeRoutePath(config.feedPath || "/feed.xml");
    const coverPath = normalizeRoutePath(config.coverOutputPath || "/podcast-cover.jpg");

    return {
        name: "3c3e-podcast",
        enforce: "post",

        config(_cfg, { command }) {
            store.setMode(command === "serve" ? "serve" : "build");
        },

        configResolved(resolved) {
            viteConfig = resolved;
            store.setMode(resolved.command === "serve" ? "serve" : "build");
        },

        configureServer(server: ViteDevServer) {
            server.middlewares.use(async (req, res, next) => {
                const rawUrl = req.url?.split("?")[0] || "";
                const rootDir = store.getRootDir() || viteConfig.root;

                // 1. Live RSS 2.0 feed
                if (rawUrl === feedPath) {
                    const xml = generatePodcastRss(
                        config,
                        store.getEpisodes(false),
                        store.getDomain()
                    );
                    res.statusCode = 200;
                    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
                    res.setHeader("Cache-Control", "no-store");
                    res.end(xml);
                    return;
                }

                // 2. Live cover artwork for RSS validation
                if (rawUrl === coverPath) {
                    const absCover = resolve(rootDir, config.coverImage);
                    if (existsSync(absCover)) {
                        const buf = await readFile(absCover);
                        const ext = extname(absCover).toLowerCase();
                        res.statusCode = 200;
                        res.setHeader(
                            "Content-Type",
                            ext === ".png" ? "image/png" : "image/jpeg"
                        );
                        res.end(buf);
                        return;
                    }
                }

                // 3. Podcasting 2.0 JSON chapters
                if (rawUrl.startsWith("/chapters/") && rawUrl.endsWith(".json")) {
                    const ep = store
                        .getEpisodes(false)
                        .find((item) => item.chaptersPath === rawUrl);
                    if (ep && ep.chapters?.length) {
                        res.statusCode = 200;
                        res.setHeader("Content-Type", "application/json+chapters; charset=utf-8");
                        res.end(generateChaptersJson(ep));
                        return;
                    }
                }

                // 4. Local audio streaming with HTTP 206 Partial Content Range support
                if (rawUrl.startsWith("/__podcast_audio/") && config.localAudioDir) {
                    const encodedName = rawUrl.slice("/__podcast_audio/".length);
                    let filename: string;
                    try {
                        filename = decodeURIComponent(encodedName);
                    } catch {
                        res.statusCode = 400;
                        res.end("Bad audio path");
                        return;
                    }

                    const audioDir = resolve(rootDir, config.localAudioDir);
                    const absAudio = resolve(audioDir, filename);

                    // Security: prevent directory traversal and reject requesting the directory itself
                    if (!absAudio.startsWith(audioDir + sep)) {
                        res.statusCode = 403;
                        res.end("Forbidden");
                        return;
                    }

                    if (!existsSync(absAudio)) {
                        return next();
                    }

                    const fileStat = await stat(absAudio);
                    if (!fileStat.isFile()) {
                        return next();
                    }
                    const totalSize = fileStat.size;
                    const contentType = inferAudioMimeType(filename);
                    const rangeHeader = req.headers.range;

                    res.setHeader("Accept-Ranges", "bytes");
                    res.setHeader("Content-Type", contentType);
                    res.setHeader("Cache-Control", "no-store");

                    if (rangeHeader && rangeHeader.startsWith("bytes=")) {
                        if (totalSize === 0) {
                            res.statusCode = 416;
                            res.setHeader("Content-Range", `bytes */0`);
                            res.end();
                            return;
                        }

                        const firstRange = rangeHeader.replace(/^bytes=/, "").split(",")[0]?.trim() ?? "";
                        const [startStr, endStr] = firstRange.split("-");
                        let start: number;
                        let end: number;

                        if (startStr === "" && endStr) {
                            // RFC 9110 suffix-byte-range-spec: bytes=-N serves the last N bytes
                            const suffixLength = Number.parseInt(endStr, 10);
                            if (Number.isNaN(suffixLength) || suffixLength <= 0) {
                                res.statusCode = 416;
                                res.setHeader("Content-Range", `bytes */${totalSize}`);
                                res.end();
                                return;
                            }
                            start = Math.max(0, totalSize - suffixLength);
                            end = totalSize - 1;
                        } else {
                            start = Number.parseInt(startStr, 10);
                            end = endStr
                                ? Math.min(Number.parseInt(endStr, 10), totalSize - 1)
                                : totalSize - 1;
                        }

                        if (
                            Number.isNaN(start) ||
                            Number.isNaN(end) ||
                            start < 0 ||
                            start > end ||
                            start >= totalSize
                        ) {
                            res.statusCode = 416;
                            res.setHeader("Content-Range", `bytes */${totalSize}`);
                            res.end();
                            return;
                        }

                        res.statusCode = 206;
                        res.setHeader("Content-Range", `bytes ${start}-${end}/${totalSize}`);
                        res.setHeader("Content-Length", String(end - start + 1));
                        createReadStream(absAudio, { start, end }).pipe(res);
                        return;
                    }

                    res.statusCode = 200;
                    res.setHeader("Content-Length", String(totalSize));
                    createReadStream(absAudio).pipe(res);
                    return;
                }

                next();
            });
        },

        async writeBundle() {
            const rootDir = store.getRootDir() || viteConfig.root;
            const outDir = resolve(viteConfig.root, viteConfig.build.outDir);

            // 1. Write /feed.xml
            const xml = generatePodcastRss(config, store.getEpisodes(false), store.getDomain());
            const destFeed = join(outDir, feedPath.slice(1));
            await mkdir(dirname(destFeed), { recursive: true });
            await writeFile(destFeed, xml, "utf-8");

            // 2. Write stable /podcast-cover.jpg (non-hashed JPEG/PNG for Apple/Spotify RSS)
            const absCover = resolve(rootDir, config.coverImage);
            if (existsSync(absCover)) {
                const destCover = join(outDir, coverPath.slice(1));
                await mkdir(dirname(destCover), { recursive: true });
                const coverBuf = await readFile(absCover);
                await writeFile(destCover, coverBuf);
            }

            // 3. Write Podcasting 2.0 JSON chapter files
            for (const ep of store.getEpisodes(false)) {
                if (ep.chaptersPath && ep.chapters?.length) {
                    const destChapters = join(outDir, ep.chaptersPath.slice(1));
                    await mkdir(dirname(destChapters), { recursive: true });
                    await writeFile(destChapters, generateChaptersJson(ep), "utf-8");
                }
            }
        },
    };
}

function normalizeRoutePath(p: string): string {
    return p.startsWith("/") ? p : `/${p}`;
}
