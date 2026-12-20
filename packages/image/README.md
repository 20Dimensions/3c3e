# @20dimensions/3c3e-image

## Public Beta

```sh
npm install -D @20dimensions/3c3e@beta vite liquidjs @20dimensions/3c3e-image@beta
```

We recommend Node.js 24 and an ES module project. [Read the setup guide](https://3c3e.de/en/packages/image/).

Copyright © 2026 Christopher Adels. The [3c3e Public Beta License 1.0](https://github.com/20Dimensions/3c3e/blob/main/LICENSE) covers personal non-commercial sites, individual portfolios, learning and internal evaluation at no charge. Client projects, production use by organisations and other commercial use require prior approval by email. See the included LICENSE for the exact terms.

[Check your project or ask for permission](https://3c3e.de/en/license/) · [Report a bug publicly](https://github.com/20Dimensions/3c3e/issues)

A high-performance image optimization plugin for any Vite + LiquidJS project.

It seamlessly connects LiquidJS templating to Vite's build pipeline, using `sharp` to automatically generate responsive HTML `<picture>` elements with WebP and AVIF variants, while offering on-the-fly image processing during local development!

## Features
- **Art Direction & Presets:** Define named presets for different UI components (e.g., "card", "hero") with specific breakpoints, aspect ratios, and cropping focus.
- **Responsive Generation:** Emits optimized `<picture>` sets based on configurable width multipliers (e.g., 1x, 2x).
- **Default "Original Size" Logic:** If no widths are configured, the plugin automatically detects the image's native width and applies multipliers from there.
- **Aspect Ratio & Cropping:** Automatically crop images to specific aspect ratios (e.g., `16:9`, `1:1`) with controllable focus points.
- **Layout Shift Prevention:** Automatically reads native dimensions with `sharp`, injecting `width` and `height` inline to prevent CLS.
- **Modern Formats:** Automatically generates `WebP` and `AVIF` alongside your original JPEG/PNG files.
- **Vite Integration:** Captures image requests from Liquid tags and intercepts them in Vite's Dev Server for instant on-the-fly previews.
- **Static Asset Compilation:** Crunches and outputs optimized binaries into `dist/assets/images/` during production builds.
- **Native HTML Feel:** Drop it in your template with standard attributes (`sizes`, `loading`, `class`, `alt`).
- **Framework Agnostic:** Designed to work with any Vite setup utilizing LiquidJS.

## Tag Usage

The Liquid tag is designed to feel like a standard HTML `<img>`, but vastly more powerful.

```liquid
{% optimized_image "src/images/hero.jpg" alt="A beautiful hero" class="rounded-xl" sizes="(max-width: 600px) 100vw, 1200px" loading="eager" %}
```

### Source Argument
The **first argument** is the image source. It can be:
- **A quoted string**: `"src/images/hero.jpg"` or `'src/images/hero.jpg'`
- **A Liquid variable**: `featured_image` (resolved at render time)
- **A Liquid expression with filters**: `product.image | append: ".jpg"`
- **An explicit keyword**: `src=my_variable`

### HTML Attributes
You can pass **any** valid HTML attribute after the source:
- **Quoted:** `alt="Hero Image"` or `class='rounded shadow'`
- **Unquoted variable:** `alt=i18n.hero.imageAlt` (Liquid dotted path, resolved at render time)

**Commonly used:**
| Attribute | Description |
|---|---|
| `sizes="..."` | **Highly recommended.** Tells the browser which variant to load. Defaults to `100vw`. |
| `alt="..."` `alt=i18n.path` | Accessibility text. |
| `class="..."` | CSS styling hooks. |
| `loading="lazy"` | Native lazy loading. |
| `width=N` / `height=N` | Override injected dimensions. If only one is given, the other is auto-calculated from the original ratio. |
| `preset="name"` | Use an art direction preset. |

## Configuration

**`vite.config.js`**:
```js
import { defineConfig } from 'vite';
import { staticImagePlugin } from '@20dimensions/3c3e-image';

export default defineConfig({
  plugins: [
    staticImagePlugin({
      formats: ['avif', 'webp', 'original'],
      widths: [],         // Default: [] = uses original image width as base
      multipliers: [1, 2], // Generates 1x and 2x (retina) variants for every width
      quality: 80,
      injectDimensions: true,
      baseDir: process.cwd(), // Base dir for resolving source image paths
      tagName: 'optimized_image', // Optionally rename the Liquid tag

      // Art Direction Presets
      presets: {
        card: [
          {
            media: '(max-width: 480px)',
            width: 400,
            sizes: '100vw',
            aspectRatio: '2:3',
            position: 'top'
          },
          {
            media: 'default',
            width: 376,
            sizes: '(max-width: 1024px) 50vw, 376px'
          }
        ]
      }
    })
  ],
});
```

## How widths are determined

| Scenario | Base width |
|---|---|
| **Preset** | `width` defined per breakpoint |
| **`widths: [400, 800]`** | Those exact widths |
| **`widths: []` (default)** | Original image's native width (auto-detected via `sharp`) |

In all cases, `multipliers` (default `[1, 2]`) are applied. A 1000px image with defaults generates `1000w` and `2000w` variants.

Set `allowUpscale: false` to cap variants at the source dimensions. For a 1024px image with base widths of 560px and 880px, the two 2× requests share one 1024px file per format. A preset crop also respects the available source height. The tag uses the resulting widths in `srcset` and removes duplicates.

## Encoding speed and parallel builds

Use `formats: ['webp']` for WebP-only sites. For sites using both formats, set `avifEffort` (0–9) and `webpEffort` (0–6) independently. Both default to 4. Lower values can reduce encoding time and increase file size. Compare the results on your own images at the same `quality`.

```js
liquidImagePlugin({
  formats: ['avif', 'webp'],
  quality: 82,
  avifEffort: 3,
  webpEffort: 4,
  allowUpscale: false,
})
```

The plugin schedules up to eight image jobs at a time. On a machine with spare cores, compare WebP builds with an empty cache using the default Node.js thread pool and `UV_THREADPOOL_SIZE=8 npm run build` (POSIX shell). Set the variable before starting Node.js. The pool is shared across the process and larger pools can increase memory use. See [Sharp performance](https://sharp.pixelplumbing.com/performance/).

## Production build cache

By default, the plugin stores optimized images in `3c3e-image/` under Vite’s `cacheDir` (usually `node_modules/.vite/`). Clearing `dist/` is safe. Each build copies matching variants into the output and runs Sharp only for new variants. The cache key includes the source contents, dimensions, crop position, format, quality, encoder effort for that format and Sharp library versions.

To reuse the cache in CI, restore that directory after installing dependencies. Delete the directory to reclaim space or set `buildCache: false` to skip cache reads and writes. The dev server keeps its own in-memory cache.

## Art Direction & Presets

```liquid
{% optimized_image "src/images/product.png" preset="card" alt="A cool product" %}
```

When a preset is used, the tag loops through each breakpoint and multiplier and generates `<source>` elements with appropriate `media` and `srcset` attributes.

## Liquid Variable Expressions

The source argument can be any Liquid expression:

```liquid
{% comment %} Simple variable {% endcomment %}
{% optimized_image featured_image alt="Hero" %}

{% comment %} With filters {% endcomment %}
{% optimized_image image_name | append: "-hero" sizes="100vw" %}

{% comment %} Passed from parent template {% endcomment %}
{% render 'card', image: product.cover_image %}
{# in card.liquid: #}
{% optimized_image image preset="card" %}
```

## Standalone LiquidJS Integration

```js
import { imageTag } from '@20dimensions/3c3e-image';
import { Liquid } from 'liquidjs';

const engine = new Liquid();
engine.plugin(imageTag({
    baseDir: 'src',
    tagName: 'optimized_image'
}));
```

## With `@20dimensions/3c3e`

Use the unified `liquidImagePlugin` wrapper to register both the Vite and LiquidJS pieces in one call:

**`vite.config.js`**:
```js
import { defineConfig } from 'vite';
import { liquidSitePlugin } from '@20dimensions/3c3e/vite';
import { liquidImagePlugin } from '@20dimensions/3c3e-image';

export default defineConfig({
  plugins: [
    liquidSitePlugin({
      domain: 'https://example.com',
      defaultLanguage: 'en',
      plugins: [
        liquidImagePlugin({
          formats: ['avif', 'webp', 'original'],
          widths: [],        // Uses original image width by default
          multipliers: [1, 2],
          quality: 80,
          injectDimensions: true,
          baseDir: process.cwd()
        })
      ]
    })
  ],
});
```

## How It Works
1. When Liquid parses `{% optimized_image %}`, it constructs a `<picture>` element with `srcset` URLs pointing to `avif` and `webp` variants.
2. The plugin collects one request per output path.
3. During local Vite `dev`, a middleware intercepts these asset URLs and processes images on-the-fly with `sharp`.
4. During Vite `build`, the `writeBundle` hook restores cached variants and encodes the remaining images into Vite's output folder.

## Contributing
Contributions are always welcome! Feel free to open an issue or submit a Pull Request.
