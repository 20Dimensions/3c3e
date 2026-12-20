import { Plugin, ResolvedConfig } from 'vite';
import { defaultConfig, ImagePluginConfig } from './config.js';
import { ImageStore, ImageRequest } from './store.js';
import { createBuildCache } from './build-cache.js';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

/**
 * Maximum number of Sharp jobs running simultaneously during production build.
 * This is an arbitrary limit chosen to prevent Out-Of-Memory (OOM) crashes on
 * large sites with thousands of images when running in CI environments.
 */
const BUILD_CONCURRENCY = 8;

function encoderOptions(format: ImageRequest['format'], config: typeof defaultConfig) {
    const { quality, avifEffort, webpEffort } = config;
    if (format === 'avif') return { quality, effort: avifEffort };
    if (format === 'webp') return { quality, effort: webpEffort };
    return { quality };
}

/** Build a configured Sharp pipeline for a given image request. */
function buildSharpPipeline(input: string | Buffer, req: ImageRequest, options: ReturnType<typeof encoderOptions>) {
    return sharp(input)
        .resize({
            width: req.width,
            height: req.height,
            position: req.position,
            fit: req.height ? "cover" : "inside",
        })
        .toFormat(req.format === 'jpg' ? 'jpeg' : req.format, options);
}

export function staticImagePlugin(userConfig: ImagePluginConfig = {}, providedStore?: ImageStore): Plugin {
    const config = { ...defaultConfig, ...userConfig };
    let viteConfig: ResolvedConfig;
    const store = providedStore || new ImageStore();

    if (config.widths.some(w => w <= 0) || config.multipliers.some(m => m <= 0)) {
        console.warn("[vite-plugin-liquid-image] Warning: Configured widths or multipliers contain zero or negative values.");
    }

    /**
     * In-memory buffer cache for the dev server — keyed by output path.
     * Stores { buffer, mtimeMs } so stale entries are detected when the source file changes.
     */
    const devCache = new Map<string, { buffer: Buffer; mtimeMs: number }>();

    return {
        name: 'vite-plugin-liquid-image',
        enforce: 'pre',

        configResolved(resolvedConfig) {
            viteConfig = resolvedConfig;
        },

        // Hook into the Dev Server to generate & serve images on the fly!
        configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
                const cleanUrl = req.url?.split('?')[0];
                if (!cleanUrl?.startsWith(`/${config.outDir}/`)) {
                    return next();
                }

                const requests = store.getAll();
                const imageReq = requests.find(r => r.outputPath === cleanUrl);

                if (!imageReq) {
                    return next();
                }

                try {
                    const srcPath = path.resolve(viteConfig.root, imageReq.src);

                    // Security: ensure resolved path stays inside the project root
                    const rootDir = path.resolve(viteConfig.root);
                    if (!srcPath.startsWith(rootDir + path.sep) && srcPath !== rootDir) {
                        console.warn('[vite-plugin-liquid-image] Blocked path traversal attempt:', imageReq.src);
                        return next();
                    }

                    // Check source file mtime for cache invalidation
                    let currentMtime = 0;
                    try {
                        currentMtime = fsSync.statSync(srcPath).mtimeMs;
                    } catch {
                        // File may not exist yet; skip cache
                    }

                    // Performance: serve from in-memory cache if still fresh
                    const cached = devCache.get(imageReq.outputPath);
                    if (cached && cached.mtimeMs === currentMtime && currentMtime > 0) {
                        const mime = imageReq.format === 'jpg' ? 'jpeg' : imageReq.format;
                        res.setHeader('Content-Type', `image/${mime}`);
                        res.setHeader('Cache-Control', 'private, max-age=36000, immutable');
                        res.end(cached.buffer);
                        return;
                    }

                    const options = encoderOptions(imageReq.format, config);
                    const buffer = await buildSharpPipeline(srcPath, imageReq, options).toBuffer();

                    devCache.set(imageReq.outputPath, { buffer, mtimeMs: currentMtime });

                    const mime = imageReq.format === 'jpg' ? 'jpeg' : imageReq.format;
                    res.setHeader('Content-Type', `image/${mime}`);
                    res.setHeader('Cache-Control', 'private, max-age=36000, immutable');
                    res.end(buffer);
                } catch (err) {
                    console.error('[vite-plugin-liquid-image] Error processing dev image:', err);
                    next();
                }
            });
        },

        // Hook into the Build step to generate static optimized assets
        async writeBundle() {
            const requests = store.getAll();
            if (requests.length === 0) return;

            const outDir = path.resolve(viteConfig.root, viteConfig.build.outDir);
            const rootDir = path.resolve(viteConfig.root);

            console.log(`\n🖼️  Optimizing ${requests.length} image variants...`);

            const dirPromises = new Map<string, Promise<string | undefined>>();
            const writeCached = config.buildCache
                ? await createBuildCache(viteConfig.cacheDir, BUILD_CONCURRENCY)
                : undefined;
            let cacheHits = 0;

            const processImage = async (req: (typeof requests)[number]) => {
                const srcPath = path.resolve(viteConfig.root, req.src);

                // Security: block path traversal in build too
                if (!srcPath.startsWith(rootDir + path.sep) && srcPath !== rootDir) {
                    console.warn('[vite-plugin-liquid-image] Skipped path traversal attempt:', req.src);
                    return;
                }

                const destPath = path.join(outDir, req.outputPath);
                const dir = path.dirname(destPath);

                if (!dirPromises.has(dir)) {
                    dirPromises.set(dir, fs.mkdir(dir, { recursive: true }));
                }
                await dirPromises.get(dir);

                const options = encoderOptions(req.format, config);
                const encode = (input: string | Buffer) => buildSharpPipeline(input, req, options).toFile(destPath);
                if (writeCached) {
                    if (await writeCached(srcPath, req, destPath, options, encode)) cacheHits++;
                } else {
                    await encode(srcPath);
                }
            };

            // Share a cursor so large builds don't copy or shift the queue on each job.
            let nextIndex = 0;
            const workers = Array.from({ length: Math.min(BUILD_CONCURRENCY, requests.length) }, async () => {
                while (nextIndex < requests.length) {
                    await processImage(requests[nextIndex++]);
                }
            });
            await Promise.all(workers);

            // Clear the store so watch-mode rebuilds start fresh
            store.clear();

            console.log(`✅ Image optimization complete!${writeCached ? ` (${cacheHits} cached)` : ''}\n`);
        },
    };
}
