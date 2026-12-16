import { describe, it, expect } from 'vitest';
import { Liquid } from 'liquidjs';
import { imageTag } from '../src/tag.js';
import path from 'node:path';

describe('{% optimized_image %} manual dimensions without injectDimensions', () => {
    it('outputs manual width and height when injectDimensions is false', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            injectDimensions: false,
            baseDir: path.resolve(__dirname)
        }));

        const template = `{% optimized_image "test.jpg" width=300 height=400 %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('width="300"');
        expect(result).toContain('height="400"');
    });

    it('outputs manual width without auto-filling height when injectDimensions is false', async () => {
        const engine = new Liquid();
        engine.plugin(imageTag({
            injectDimensions: false,
            baseDir: path.resolve(__dirname)
        }));

        const template = `{% optimized_image "test.jpg" width=300 %}`;
        const result = await engine.parseAndRender(template);

        expect(result).toContain('width="300"');
        expect(result).not.toContain('height="');
    });
});
