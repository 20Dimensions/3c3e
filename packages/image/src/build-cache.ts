import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { ImageRequest } from './store.js';

async function readSource(srcPath: string) {
    const data = await fs.readFile(srcPath);
    return { data, hash: createHash('sha256').update(data).digest('hex') };
}

export async function createBuildCache(cacheDir: string, concurrency: number) {
    // Bump the version if the processing pipeline changes without a change in its inputs.
    const dir = path.join(cacheDir, '3c3e-image', 'v1');
    try {
        await fs.mkdir(dir, { recursive: true });
    } catch (error) {
        console.warn('[vite-plugin-liquid-image] Build cache unavailable:', error);
        return;
    }

    const sources = new Map<string, ReturnType<typeof readSource>>();
    return async (
        srcPath: string,
        req: ImageRequest,
        destPath: string,
        options: { quality: number; effort?: number },
        encode: (data: Buffer) => Promise<unknown>,
    ) => {
        // Share the exact bytes being hashed and encoded, without retaining every source on large sites.
        let source = sources.get(srcPath);
        if (!source) {
            if (sources.size >= concurrency) sources.delete(sources.keys().next().value!);
            source = readSource(srcPath);
            sources.set(srcPath, source);
        }
        const { data, hash } = await source;
        const key = createHash('sha256').update(JSON.stringify([
            hash, req.width, req.height, req.position, req.format, options, sharp.versions,
        ])).digest('hex');
        const file = path.join(dir, key);
        try {
            await fs.copyFile(file, destPath);
            return true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                console.warn('[vite-plugin-liquid-image] Cannot read cached image:', error);
            }
        }

        await encode(data);
        // Publish only complete entries, even if builds share cacheDir or a build is interrupted.
        const temp = `${file}.${randomUUID()}.tmp`;
        try {
            await fs.copyFile(destPath, temp);
            await fs.rename(temp, file);
        } catch (error) {
            await fs.unlink(temp).catch(() => {});
            console.warn('[vite-plugin-liquid-image] Cannot cache image:', error);
        }
        return false;
    };
}
