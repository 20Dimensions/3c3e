# 3c3e <> — by 20Dimensions

`3c3e` (`0x3C 0x3E` = `<>`) builds multilingual static websites with Liquid and Vite.

Copyright © 2026 Christopher Adels. All rights reserved. This repository is public for inspection. See [usage rights](LICENSE) and [version notes](CHANGELOG.md). The workspace packages are not published to npm.

## Packages

| Package | Directory | Purpose |
|---|---|---|
| `@20dimensions/3c3e` | `packages/core` | Convention-based multi-language Liquid site builder, Vite integration, i18n, `page_url`, sitemap, SEO/a11y/JSON-LD guardrails |
| `@20dimensions/3c3e-image` | `packages/image` | `{% optimized_image %}` tag + Sharp AVIF/WebP pipeline + unoptimized `<img>` guardrail |
| `@20dimensions/3c3e-podcast` | `packages/podcast` | RSS 2.0 + Apple Podcasts + Podcasting 2.0 feed generator, Liquid tags/filters, HTTP 206 local audio dev streaming, guardrails & CLI |

## Development

For authorized development, use Node 24 and run the commands below from the repository root.

```bash
npm ci
npm run build
npm run lint
npm test
npm run test:packages
npm run build:starter
npm run build:website
```

The [starter](apps/starter) demonstrates translated slugs and a language switcher. Run `npm run dev:starter` for the starter or `npm run dev:website` for the product site.

`npm run test:packages` packs the three libraries locally and installs them in a temporary project. It checks the archive contents, the podcast command, SVG icons and both language versions of the starter. Run `npm run build` first.

To run checks in Docker instead, use the provided Compose service.

```bash
docker compose run --rm pkg sh -ec "npm ci && npm run build && npm run lint && npm test && npm run test:packages && npm run build:starter && npm run build:website"
```

## Website deployment

The website workflow verifies the workspace, builds both apps and prepares Cloudflare Workers static assets. The generated root page chooses a supported browser language and falls back to English. The forms prepare public GitHub issues locally and never submit them automatically.

The [Cloudflare configuration](cloudflare.config.ts) connects the Worker to `3c3e.de` and `www.3c3e.de`. Other subdomains and mail records are managed separately in Cloudflare DNS.

To enable deployment from main, configure repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then set the repository variable `CLOUDFLARE_DEPLOY` to `true`. Limit the token to the permissions required to deploy the Worker and its custom domains.

To check the upload locally after building the site, run

```sh
SITE_DIR=$(node scripts/prepare-site.mjs)
npx --yes cf@1.1.0 deploy "$SITE_DIR" --dry-run
```
