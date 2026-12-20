import { describe, it, expect } from 'vitest';
import { Liquid } from 'liquidjs';
import { imageTag } from '../src/tag.js';
import { ImageStore } from '../src/store.js';
import path from 'node:path';

describe('{% optimized_image %} automatic dimensions', () => {
    it('caps standard widths at the original and removes duplicate srcset entries when upscaling is off', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            baseDir: __dirname, formats: ['webp'], widths: [600, 1200], allowUpscale: false,
        }));
        const result = await engine.parseAndRender('{% optimized_image "test.jpg" %}');
        expect(result).toContain('srcset="/assets/images/test-600w.webp 600w, /assets/images/test-1170w.webp 1170w"');
        expect(result).toContain('<img src="/assets/images/test-1170w.webp"');
    });

    it('shares the native width across breakpoints and limits tall cover crops by source height', async () => {
        const engine = new Liquid();
        const store = new ImageStore();
        engine.plugin(imageTag({
            baseDir: __dirname, formats: ['webp'], allowUpscale: false, multipliers: [1, 2, 3],
            presets: {
                card: [
                    { media: '(max-width: 640px)', width: 600, sizes: '100vw' },
                    { media: 'default', width: 900, sizes: '900px' },
                ],
                portrait: [{ media: 'default', width: 1000, sizes: '100vw', aspectRatio: '1:3' }],
            },
        }, store));
        const card = await engine.parseAndRender('{% optimized_image "test.jpg" preset="card" %}');
        expect(card.match(/test-1170w-2532h.webp 1170w/g)).toHaveLength(2);
        expect(store.getAll().map(req => req.width)).toEqual([600, 1170, 900]);

        const portrait = await engine.parseAndRender('{% optimized_image "test.jpg" preset="portrait" %}');
        expect(portrait).toContain('srcset="/assets/images/test-844w-2532h.webp 844w"');
        expect(portrait).toContain('<img src="/assets/images/test-844w-2532h.webp" width="844" height="2532"');
    });

    it('injects width and height when injectDimensions is true', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            injectDimensions: true,
            baseDir: path.resolve(__dirname)
        }));

        const template = `{% optimized_image "test.jpg" %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('width="1170"');
        expect(result).toContain('height="2532"');
    });

    it('smart fills height based on original aspect ratio if only width is provided', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            injectDimensions: true,
            baseDir: path.resolve(__dirname)
        }));

        // Original is 1170x2532 (ratio ~0.462)
        const template = `{% optimized_image "test.jpg" width=500 %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('width="500"');
        expect(result).toContain('height="1082"'); // 500 / (1170/2532) = 1082.05...
    });

    it('smart fills width based on original aspect ratio if only height is provided', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            injectDimensions: true,
            baseDir: path.resolve(__dirname)
        }));

        const template = `{% optimized_image "test.jpg" height=500 %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('height="500"');
        expect(result).toContain('width="231"'); // 500 * (1170/2532) = 231.04...
    });

    it('defaults presets to original aspect ratio if not specified', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            baseDir: path.resolve(__dirname),
            presets: {
                mobile: [{ media: 'default', width: 300, sizes: '100vw' }]
            }
        }));

        const template = `{% optimized_image "test.jpg" preset="mobile" %}`;
        const result = await engine.parseAndRender(template);

        // Srcset should contain the calculated height: 300 / (1170/2532) = 649.23...
        expect(result).toContain('test-300w-649h.webp');
        expect(result).toContain('width="300"');
        expect(result).toContain('height="649"');
    });

    it('allows manual width/height to override preset defaults', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            baseDir: path.resolve(__dirname),
            presets: {
                mobile: [{ media: 'default', width: 300, sizes: '100vw' }]
            }
        }));

        // Manual height=100 should override the 649 (from original aspect ratio)
        const template = `{% optimized_image "test.jpg" preset="mobile" height=100 %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('width="300"'); // From preset
        expect(result).toContain('height="100"'); // Manual override
        expect(result).not.toContain('height="649"');
    });
});
