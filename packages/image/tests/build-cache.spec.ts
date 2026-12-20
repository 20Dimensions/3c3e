import { mkdtemp, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { build } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageStore, type ImageRequest } from '../src/store.js';
import { staticImagePlugin } from '../src/vite.js';
import type { ImagePluginConfig } from '../src/config.js';

describe('production image cache', () => {
    let root: string;
    const request: ImageRequest = {
        src: 'card.png', width: 12, height: 12, position: 'top', format: 'webp', outputPath: '/images/card.webp',
    };

    async function setSource(background: string) {
        const file = join(root, request.src);
        const data = await sharp({ create: { width: 16, height: 32, channels: 3, background } }).png().toBuffer();
        await writeFile(file, data);
        await utimes(file, 1000, 1000);
    }

    async function buildImages(requests: ImageRequest[] = [request], config: ImagePluginConfig = {}) {
        const store = new ImageStore();
        for (const req of requests) store.add(req);
        await build({
            root, configFile: false, cacheDir: '.cache', logLevel: 'silent',
            plugins: [staticImagePlugin(config, store)],
        });
        return readFile(join(root, 'dist', request.outputPath));
    }

    beforeEach(async () => {
        root = await mkdtemp(join(await realpath(tmpdir()), '3c3e-image-'));
        await writeFile(join(root, 'index.html'), '<!doctype html><title>test</title>');
        await setSource('red');
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await rm(root, { recursive: true, force: true });
    });

    it('restores a clean dist and only encodes changed variants', async () => {
        const encode = vi.spyOn(sharp.prototype, 'toFile');
        const first = await buildImages();
        expect(encode).toHaveBeenCalledTimes(1);
        await rm(join(root, 'dist'), { recursive: true });
        const extra = { ...request, width: 8, outputPath: '/images/small.webp' };
        expect(await buildImages([request, extra])).toEqual(first);
        expect(encode).toHaveBeenCalledTimes(2);
        expect(encode).toHaveBeenLastCalledWith(join(root, 'dist', extra.outputPath));
        expect(await buildImages([request, extra])).toEqual(first);
        expect(encode).toHaveBeenCalledTimes(2);
    });

    it('invalidates on new input bytes even with the same mtime, crop changes and quality changes', async () => {
        const encode = vi.spyOn(sharp.prototype, 'toFile');
        const first = await buildImages();
        await setSource('blue');
        expect(await buildImages()).not.toEqual(first);
        const bottom = { ...request, position: 'bottom' };
        await buildImages([bottom]);
        await buildImages([bottom], { quality: 60 });
        expect(encode).toHaveBeenCalledTimes(4);
    });

    it('passes effort to Sharp and only invalidates the affected format', async () => {
        const format = vi.spyOn(sharp.prototype, 'toFormat');
        const avif: ImageRequest = { ...request, format: 'avif', outputPath: '/images/card.avif' };
        const pair = [request, avif];
        const webp = await buildImages(pair);
        expect(format).toHaveBeenCalledWith('webp', { quality: 80, effort: 4 });
        expect(format).toHaveBeenCalledWith('avif', { quality: 80, effort: 4 });

        format.mockClear();
        expect(await buildImages(pair, { avifEffort: 3 })).toEqual(webp);
        expect(format).toHaveBeenCalledExactlyOnceWith('avif', { quality: 80, effort: 3 });

        format.mockClear();
        await buildImages(pair, { avifEffort: 3, webpEffort: 0 });
        expect(format).toHaveBeenCalledExactlyOnceWith('webp', { quality: 80, effort: 0 });

        format.mockClear();
        expect(await buildImages([request], { avifEffort: 2, webpEffort: 4 })).toEqual(webp);
        expect(format).not.toHaveBeenCalled();
    });

    it('can bypass the cache and still fails for missing source files', async () => {
        const encode = vi.spyOn(sharp.prototype, 'toFile');
        const first = await buildImages();
        expect(await buildImages([request], { buildCache: false })).toEqual(first);
        expect(encode).toHaveBeenCalledTimes(2);
        await rm(join(root, request.src));
        await expect(buildImages()).rejects.toThrow(/card\.png/);
    });
});
