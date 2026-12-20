export interface PresetBreakpoint {
    /** The media query for this breakpoint, or 'default' for the fallback. */
    media: string;
    /** Base width for this breakpoint. */
    width: number;
    /** The 'sizes' attribute for this breakpoint. */
    sizes: string;
    /** Optional aspect ratio, e.g., '16:9' or '1:1'. */
    aspectRatio?: string;
    /** Optional position for cropping, e.g., 'top', 'center', 'entropy'. */
    position?: string;
}

export interface ImagePluginConfig {
    /** Target formats to generate. Default: ['avif', 'webp', 'original'] */
    formats?: ('webp' | 'avif' | 'jpg' | 'png' | 'original')[];
    /** Target widths to generate if no preset is used. Default: [] (uses original image width) */
    widths?: number[];
    /** Multipliers to apply to each width (base and retina). Default: [1, 2] */
    multipliers?: number[];
    /** Allow generated variants to exceed the source dimensions. Default: true */
    allowUpscale?: boolean;
    /** Output image quality. Default: 80 */
    quality?: number;
    /** AVIF encoding effort, from 0 (fastest) to 9 (slowest). Default: 4 */
    avifEffort?: number;
    /** WebP encoding effort, from 0 (fastest) to 6 (slowest). Default: 4 */
    webpEffort?: number;
    /** Reuse unchanged production variants in Vite's cacheDir. Default: true */
    buildCache?: boolean;
    /** Default loading behavior. Default: 'lazy' */
    defaultLoading?: 'lazy' | 'eager';
    /** Output directory relative to Vite dist, commonly 'images' */
    outDir?: string;
    /** Automatically read the static file dimensions on-disk to inject width and height inline, avoiding cumulative layout shift. Default: true */
    injectDimensions?: boolean;
    /** Root directory to resolve physical source image paths from. Default: process.cwd() */
    baseDir?: string;
    /** The name of the Liquid tag to register. Default: 'optimized_image' */
    tagName?: string;
    /** Named presets for art direction and specific layouts. */
    presets?: Record<string, PresetBreakpoint[]>;
    /**
     * If true, warns when raw <img> tags with raster images are used in templates
     * instead of {% optimized_image %}. Default: true.
     */
    warnUnoptimizedImages?: boolean;
    /**
     * Paths, glob patterns, or RegExps to ignore when warning about raw <img> tags.
     */
    ignoreImages?: (string | RegExp)[];
}

export const defaultConfig: Required<Omit<ImagePluginConfig, 'presets' | 'ignoreImages'>> & {
    presets: Record<string, PresetBreakpoint[]>;
    ignoreImages: (string | RegExp)[];
} = {
    formats: ['avif', 'webp', 'original'],
    widths: [],
    multipliers: [1, 2],
    allowUpscale: true,
    quality: 80,
    avifEffort: 4,
    webpEffort: 4,
    buildCache: true,
    defaultLoading: 'lazy',
    outDir: 'assets/images',
    injectDimensions: true,
    baseDir: '',  // empty string = resolve to process.cwd() at call time
    tagName: 'optimized_image',
    presets: {},
    warnUnoptimizedImages: true,
    ignoreImages: []
};
