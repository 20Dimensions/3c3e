# Changelog

## Public Beta

Core, Image and Podcast use the npm tag `beta` and the [3c3e Public Beta License 1.0](LICENSE).

### Core 0.2.0-beta.0

- Build multilingual static sites with Vite and Liquid templates.
- Resolve translated slugs and internal links through page identifiers.
- Check links, anchors, headings and metadata during builds.
- Generate a multilingual sitemap, language redirects and a 404 page.
- Build SVG sprites directly from local icons without a separate Vite plugin or npm overrides.

### Image 0.2.0-beta.1

- Reuse unchanged variants across production builds in Vite’s cache directory. Set `buildCache: false` to opt out.
- Set `allowUpscale: false` to cap responsive variants at source dimensions and avoid duplicate widths.
- Tune AVIF and WebP encoding speed independently with `avifEffort` and `webpEffort`. Both default to 4.

### Image 0.2.0-beta.0

- Render responsive AVIF and WebP images with Sharp.
- Set image dimensions and support art direction through presets.
- Warn when local images bypass optimization.

### Podcast 0.1.0-beta.0

- Generate RSS feeds from episode metadata and Liquid templates.
- Read audio duration and file size and stream local audio during development.
- Scaffold, probe and validate episodes with the podcast CLI.
