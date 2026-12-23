import { describe, it, expect } from 'vitest';
import { Liquid } from 'liquidjs';
import { imageTag } from '../src/tag.js';
import { ImageStore } from '../src/store.js';
import path from 'node:path';

describe('{% optimized_image %} tag parser', () => {
    it('parses basic src argument', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        const result = await engine.parseAndRender(`{% optimized_image 'hero.jpg' %}`);
        // Default formats include 'original' (jpg for .jpg), so fallback <img> uses .jpg
        expect(result).toContain('<img src="/assets/images/hero-2400w.jpg"');
        expect(result).toContain('loading="lazy"');
        expect(result).not.toMatch(/<img[^>]*\ssizes=/);
    });

    it('parses src and alt attributes', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        const result = await engine.parseAndRender(`{% optimized_image "hero.jpg" alt="Hero Image" %}`);
        expect(result).toContain('<img src="/assets/images/hero-2400w.jpg"');
        expect(result).toContain('alt="Hero Image"');
    });

    it('parses multiple complex HTML attributes', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        const template = `{% optimized_image "hero.jpg" alt="test" class="rounded shadow" sizes="(max-width: 768px) 100vw, 50vw" loading="eager" %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('<img src="/assets/images/hero-2400w.jpg"');
        expect(result).toContain('alt="test"');
        expect(result).toContain('class="rounded shadow"');
        expect(result).toContain('sizes="(max-width: 768px) 100vw, 50vw"');
        expect(result).toContain('loading="eager"');
    });

    it('throws error when no src is provided', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        await expect(engine.parseAndRender(`{% optimized_image %}`)).rejects.toThrow(/Invalid format/);
    });

    it('throws error on path traversal attempt', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        await expect(engine.parseAndRender(`{% optimized_image "../../../etc/passwd" %}`)).rejects.toThrow(/Path traversal detected/);
    });

    it('handles multipliers correctly in standard mode', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            widths: [400],
            multipliers: [1, 2, 3],
            formats: ['webp']
        }));

        const result = await engine.parseAndRender(`{% optimized_image "hero.jpg" %}`);
        expect(result).toContain('srcset="/assets/images/hero-400w.webp 400w, /assets/images/hero-800w.webp 800w, /assets/images/hero-1200w.webp 1200w"');
    });

    it('handles presets correctly', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            formats: ['webp'],
            multipliers: [1, 2],
            presets: {
                card: [
                    {
                        media: '(max-width: 480px)',
                        width: 400,
                        sizes: '100vw',
                        aspectRatio: '2:3'
                    },
                    {
                        media: 'default',
                        width: 376,
                        sizes: '376px'
                    }
                ]
            }
        }));

        const result = await engine.parseAndRender(`{% optimized_image "hero.jpg" preset="card" %}`);

        // Mobile source with aspect ratio
        expect(result).toContain('media="(max-width: 480px)"');
        expect(result).toContain('srcset="/assets/images/hero-400w-600h.webp 400w, /assets/images/hero-800w-1200h.webp 800w"');
        expect(result).toContain('sizes="100vw"');

        // Default source
        expect(result).toContain('srcset="/assets/images/hero-376w.webp 376w, /assets/images/hero-752w.webp 752w"');
        expect(result).toContain('sizes="376px"');

        // Fallback img
        expect(result).toContain('<img src="/assets/images/hero-376w.webp"');
    });

    it('defaults to original image width when widths are empty', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            baseDir: path.resolve(__dirname),
            widths: [],
            multipliers: [1, 2],
            formats: ['webp']
        }));

        // test.jpg is 1170px wide in the tests dir
        const result = await engine.parseAndRender(`{% optimized_image "test.jpg" %}`);

        expect(result).toContain('srcset="/assets/images/test-1170w.webp 1170w, /assets/images/test-2340w.webp 2340w"');
        expect(result).toContain('<img src="/assets/images/test-2340w.webp"');
    });

    it('logs warning gracefully on malformed aspect ratio', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            formats: ['webp'],
            widths: [300],
            presets: {
                bad: [
                    { media: 'default', width: 300, sizes: '100vw', aspectRatio: '16' }
                ]
            }
        }));

        const result = await engine.parseAndRender(`{% optimized_image "hero.jpg" preset="bad" %}`);
        expect(result).toContain('hero-300w.webp');
        // Warning should be logged to console in the backend, but tag rendering should succeed
        expect(result).toContain('<img src="/assets/images/hero-300w.webp" loading="lazy" />');
    });

    it('supports comma/colon attribute syntax and escapes special attribute characters', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            formats: ['avif'],
            widths: [600],
            multipliers: [1],
            presets: {
                safe: [{ media: '(max-width: "600px")', width: 600, sizes: '100vw"bad' }]
            }
        }));

        const basic = await engine.parseAndRender(`{% optimized_image "hero.jpg", alt: "Hero banner", loading: "eager" %}`);
        expect(basic).toContain('alt="Hero banner"');
        expect(basic).toContain('loading="eager"');
        expect(basic).toContain('<img src="/assets/images/hero-600w.avif"');

        const escaped = await engine.parseAndRender(`{% optimized_image "hero.jpg" preset="safe" loading='lazy"x' %}`);
        expect(escaped).toContain('media="(max-width: &quot;600px&quot;)"');
        expect(escaped).toContain('sizes="100vw&quot;bad"');
        expect(escaped).toContain('loading="lazy&quot;x"');
    });

    it('registers preset fallback in ImageStore even when 1x is not in multipliers', async () => {
        const store = new ImageStore();
        const engine = new Liquid();
        engine.plugin(imageTag({
            formats: ['avif'],
            multipliers: [2],
            presets: {
                hero: [{ media: 'default', width: 400, sizes: '100vw' }]
            }
        }, store));

        const result = await engine.parseAndRender(`{% optimized_image "hero.jpg" preset="hero" %}`);
        expect(result).toContain('<img src="/assets/images/hero-400w.avif"');
        expect(store.getAll().some((r) => r.outputPath === '/assets/images/hero-400w.avif')).toBe(true);
    });

    it('avoids outputPath collisions for same basename in different directories or crop positions', async () => {
        const store = new ImageStore();
        const engine = new Liquid();
        engine.plugin(imageTag({
            formats: ['webp'],
            widths: [400],
            multipliers: [1],
            presets: {
                topCrop: [{ media: 'default', width: 400, sizes: '100vw', aspectRatio: '1:1', position: 'top' }],
                bottomCrop: [{ media: 'default', width: 400, sizes: '100vw', aspectRatio: '1:1', position: 'bottom' }]
            }
        }, store));

        const enHtml = await engine.parseAndRender(`{% optimized_image "en/hero.jpg" %}`);
        const deHtml = await engine.parseAndRender(`{% optimized_image "de/hero.jpg" %}`);
        const enSrc = enHtml.match(/<img src="([^"]+)"/)?.[1];
        const deSrc = deHtml.match(/<img src="([^"]+)"/)?.[1];
        expect(enSrc).toBeTruthy();
        expect(deSrc).toBeTruthy();
        expect(enSrc).not.toBe(deSrc);

        const topHtml = await engine.parseAndRender(`{% optimized_image "en/hero.jpg" preset="topCrop" %}`);
        const botHtml = await engine.parseAndRender(`{% optimized_image "en/hero.jpg" preset="bottomCrop" %}`);
        const topSrc = topHtml.match(/<img src="([^"]+)"/)?.[1];
        const botSrc = botHtml.match(/<img src="([^"]+)"/)?.[1];
        expect(topSrc).not.toBe(botSrc);
    });
});
