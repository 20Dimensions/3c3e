import { describe, it, expect } from 'vitest';
import { Liquid } from 'liquidjs';
import { imageTag } from '../src/tag.js';

describe('{% optimized_image %} evaluation', () => {
    it('evaluates liquid variables in attributes', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag());

        const context = {
            i18n: {
                hero: {
                    imageAlt: "Translated Alt Text"
                }
            }
        };

        // Test with quoted template
        const result1 = await engine.parseAndRender('{% optimized_image "test.jpg" alt="{{ i18n.hero.imageAlt }}" %}', context);
        expect(result1).toContain('alt="Translated Alt Text"');

        // Test with unquoted variable (Pure Liquid style)
        const result2 = await engine.parseAndRender('{% optimized_image "test.jpg" alt=i18n.hero.imageAlt %}', context);
        expect(result2).toContain('alt="Translated Alt Text"');
    });

    it('evaluates dynamic src from variable', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            widths: [400],
            formats: ['webp'],
            multipliers: [1]
        }));

        const context = {
            featured_image: "path/to/dynamic.jpg"
        };

        const result = await engine.parseAndRender('{% optimized_image featured_image %}', context);

        // Value "path/to/dynamic.jpg" basename is "dynamic"
        expect(result).toContain('dynamic-400w.webp');
    });

    it('supports filters in unquoted src', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            widths: [400],
            formats: ['webp'],
            multipliers: [1]
        }));

        const context = {
            filename: "cat"
        };

        // If filename is "cat" and we append "-hero", basename becomes "cat-hero"
        const result = await engine.parseAndRender('{% optimized_image filename | append: "-hero" %}', context);
        expect(result).toContain('cat-hero-400w.webp');
    });

    it('supports explicit src= attribute with variable', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            widths: [400],
            formats: ['webp'],
            multipliers: [1]
        }));

        const context = {
            my_src: "explicit-test.png"
        };

        const result = await engine.parseAndRender('{% optimized_image src=my_src alt="test" %}', context);
        expect(result).toContain('explicit-test-400w.webp');
        expect(result).toContain('alt="test"');
    });
});
