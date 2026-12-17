# 3c3e <> — by 20Dimensions

`3c3e` (`0x3C 0x3E` = `<>`) builds multilingual static websites with Liquid and Vite.

## Public Beta

Copyright © 2026 Christopher Adels. The [3c3e Public Beta License 1.0](LICENSE) covers personal non-commercial sites, individual portfolios, learning and internal evaluation at no charge. Client projects, production use by organisations and other commercial use require prior approval by email. See the included LICENSE for the exact terms.

[Check your project or ask for permission](https://3c3e.de/en/license/) · [Report a bug publicly](https://github.com/20Dimensions/3c3e/issues)

Install the beta in a Vite project with Node.js 24. Image and Podcast are optional.

```sh
npm install -D @20dimensions/3c3e@beta vite
npm install -D @20dimensions/3c3e-image@beta liquidjs
npm install -D @20dimensions/3c3e-podcast@beta liquidjs
```

Follow the [bilingual starter](apps/starter) or [setup guide](https://3c3e.de/en/docs/). See the [version notes](CHANGELOG.md).

## Packages

| Package | Directory | Purpose |
|---|---|---|
| `@20dimensions/3c3e` | `packages/core` | Convention-based multi-language Liquid site builder, Vite integration, i18n, `page_url`, sitemap, SEO/a11y/JSON-LD guardrails |
| `@20dimensions/3c3e-image` | `packages/image` | `{% optimized_image %}` tag + Sharp AVIF/WebP pipeline + unoptimized `<img>` guardrail |
| `@20dimensions/3c3e-podcast` | `packages/podcast` | RSS 2.0 + Apple Podcasts + Podcasting 2.0 feed generator, Liquid tags/filters, HTTP 206 local audio dev streaming, guardrails & CLI |

## TODO

### Changes to multilingual sites

- [ ] **Suggest redirects for renamed URLs.** Compare each page's stable identifier and language with the last published build. For each changed path, propose an old-to-new redirect for review.
- [ ] **Automatically localize internal links.** When a link points to a known page in another language, render the equivalent URL in the current language. Preserve query strings, fragments and intentional cross-language links. Language switches should open the same page in the selected language. Report missing or ambiguous targets instead of guessing.
- [ ] **Flag translations that need review.** Extend the existing global key check to page-specific translations. Report missing or empty values and flag translations whose source text has changed since they were last reviewed.
- [ ] **Provide machine-readable feedback for coding agents.** Emit JSON diagnostics with a rule ID, file and location, page, language, severity and a suggested fix that Codex, Claude Code or Cursor can act on.
- [ ] **Detect regressions before publishing.** Compare the build with the published baseline and report removed pages and lost metadata. Let projects define checks for critical flows such as opening a contact form and submitting a test enquiry. Allow intentional changes to be acknowledged.

### Remaining work from the original Liquid site builder

- [ ] Turn the [Core playground](packages/core/playground) into runnable examples for the [documentation](apps/website/src/liquid/pages/docs).
- [ ] Find unused translation keys by checking the `t` filter and `i18n` lookups. Account for dynamic keys.
- [ ] Find unused Liquid components by following `render` and `include` references through pages, layouts and nested components.
- [ ] Report empty or malformed front matter and unknown Liquid parameters with the source location. Preserve support for custom page data.
- [ ] Add an opt-in `singleLanguageMode` for sites with one locale. Serve `/` and `/about/` without a language prefix or root redirect and omit `hreflang` and `x-default` alternates.
- [ ] Parse [icon tag arguments](packages/core/src/build/tags/icon.ts) with Liquid's tokenizer so commas and colons inside quoted values or expressions are preserved.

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

## Preparing a beta

Run the development checks above, then `npm run test:packages -- --out-dir /tmp/3c3e-beta` with an empty output directory. This retains the exact archives that passed the consumer test. Run `npm publish --dry-run --access public --tag beta <archive.tgz>` separately for each file and review the contents and licence.

Only after release approval, publish those three archives with explicit `--access public --tag beta`. Keep the apps and workspace root private. Verify each package’s beta tag and a fresh installation from the public registry before deploying the website. The install commands depend on those tags.

## Website deployment

The website workflow verifies the workspace, builds both apps and prepares Cloudflare Workers static assets. The generated root page chooses a supported browser language and falls back to English. Feedback forms prepare public GitHub issues locally. Project enquiries use a separate email draft. The user reviews and sends each draft.

The [Cloudflare configuration](cloudflare.config.ts) connects the Worker to `3c3e.de` and `www.3c3e.de`. Other subdomains and mail records are managed separately in Cloudflare DNS.

To enable deployment from main, configure repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then set the repository variable `CLOUDFLARE_DEPLOY` to `true`. Limit the token to the permissions required to deploy the Worker and its custom domains.

To check the upload locally after building the site, run

```sh
SITE_DIR=$(node scripts/prepare-site.mjs)
npx --yes cf@1.1.0 deploy "$SITE_DIR" --dry-run
```
