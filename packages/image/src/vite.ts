import { Plugin, ResolvedConfig } from 'vite';
import { defaultConfig, ImagePluginConfig } from './config.js';
import { ImageStore, ImageRequest } from './store.js';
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

/** Build a configured Sharp pipeline for a given image request. */
function buildSharpPipeline(srcPath: string, req: ImageRequest, quality: number) {
    return sharp(srcPath)
        .rotate()
        .resize({
            width: req.width,
            height: req.height,
            position: req.position,
            fit: req.height ? "cover" : "inside",
        })
        .toFormat(req.format === 'jpg' ? 'jpeg' : (req.format as 'webp' | 'avif' | 'png'), { quality });
}

export function staticImagePlugin(userConfig: ImagePluginConfig = {}, providedStore?: ImageStore): Plugin {
    const config = { ...defaultConfig, ...userConfig };
    let viteConfig: ResolvedConfig;
    let resolvedBaseDir = config.baseDir ? path.resolve(config.baseDir) : process.cwd();
    const store = providedStore || new ImageStore();
    if (config.baseDir) {
        store.setBaseDir(resolvedBaseDir);
    }

    const updateBaseDir = (root: string | undefined) => {
        const viteRoot = root ? path.resolve(root) : process.cwd();
        resolvedBaseDir = config.baseDir ? path.resolve(viteRoot, config.baseDir) : viteRoot;
        store.setBaseDir(resolvedBaseDir);
    };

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

        config(userViteConfig) {
            updateBaseDir(userViteConfig.root);
        },

        configResolved(resolvedConfig) {
            viteConfig = resolvedConfig;
            updateBaseDir(resolvedConfig.root);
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
                    const srcPath = path.resolve(resolvedBaseDir, imageReq.src);

                    // Security: ensure resolved path stays inside the configured baseDir
                    const baseRoot = path.resolve(resolvedBaseDir);
                    if (!srcPath.startsWith(baseRoot + path.sep) && srcPath !== baseRoot) {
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
                        res.setHeader('Cache-Control', 'no-cache');
                        res.end(cached.buffer);
                        return;
                    }

                    const buffer = await buildSharpPipeline(srcPath, imageReq, config.quality).toBuffer();

                    devCache.set(imageReq.outputPath, { buffer, mtimeMs: currentMtime });

                    const mime = imageReq.format === 'jpg' ? 'jpeg' : imageReq.format;
                    res.setHeader('Content-Type', `image/${mime}`);
                    res.setHeader('Cache-Control', 'no-cache');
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
            const baseRoot = path.resolve(resolvedBaseDir);

            console.log(`\n🖼️  Optimizing ${requests.length} image variants...`);

            const dirPromises = new Map<string, Promise<string | undefined>>();

            const processImage = async (req: (typeof requests)[number]) => {
                const srcPath = path.resolve(resolvedBaseDir, req.src);

                // Security: block path traversal in build too
                if (!srcPath.startsWith(baseRoot + path.sep) && srcPath !== baseRoot) {
                    console.warn('[vite-plugin-liquid-image] Skipped path traversal attempt:', req.src);
                    return;
                }

                const destPath = path.join(outDir, req.outputPath);
                const dir = path.dirname(destPath);

                if (!dirPromises.has(dir)) {
                    dirPromises.set(dir, fs.mkdir(dir, { recursive: true }));
                }
                await dirPromises.get(dir);

                await buildSharpPipeline(srcPath, req, config.quality).toFile(destPath);
            };

            // Performance: process using a worker pool to maximize CPU utilization
            const queue = [...requests];
            const workers = Array(BUILD_CONCURRENCY).fill(null).map(async () => {
                while (queue.length > 0) {
                    const req = queue.shift()!;
                    await processImage(req);
                }
            });
            await Promise.all(workers);

            // Clear the store so watch-mode rebuilds start fresh
            store.clear();

            console.log(`✅ Image optimization complete!\n`);
        },
    };
}
