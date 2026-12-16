import { imageTag } from './tag.js';
import { staticImagePlugin } from './vite.js';
import { ImageStore } from './store.js';
import { validateUnoptimizedImages, findUnoptimizedImagesInContent, type ImageValidationWarning } from './validate.js';
import type { ImagePluginConfig } from './config.js';

export { imageTag, staticImagePlugin, validateUnoptimizedImages, findUnoptimizedImagesInContent };
export type { ImagePluginConfig, ImageValidationWarning };

export function liquidImagePlugin(config: ImagePluginConfig = {}) {
    const store = new ImageStore();
    return {
        name: 'liquid-image',
        vitePlugins: [staticImagePlugin(config, store)],
        liquidPlugins: [imageTag(config, store)],
        validate: (context: Parameters<typeof validateUnoptimizedImages>[0]) => validateUnoptimizedImages(context, config),
    };
}
