# @20dimensions/3c3e

Copyright © 2026 Christopher Adels. All rights reserved. See the [package terms](./LICENSE).

Convention-based multi-language static site builder with Liquid templates and Vite integration.

## Features
- **File-based routing** — drop a `.liquid` file in `src/liquid/pages/`, it becomes a page
- **Universal Page Identifiers** — assign stable `identifier: "about"` or numeric IDs (e.g. `identifier: 42`)
- **Translated Slugs** — override route slugs per language via colocated `{lang}.json` or frontmatter
- **Resilient Internal Linking** — link via `{{ 'identifier' | page_url }}` or `{% page_url %}` with automatic localized slug resolution
- **Multi-language i18n** — auto-detects languages from `src/liquid/locales/*.json` and merges them with page-specific translations (`src/liquid/pages/.../en.json`)
- **Enterprise Guardrails** — fatal route collision prevention, slug hygiene checks, cross-platform case clash detection, and direct link usage warnings
- **Dead Link & Anchor Hash Crawler** — post-render validation detects broken internal URLs and missing `#anchor` fragments
- **HTML, SEO & A11y Guardrails** — post-render audit ensures complete head metadata (`canonical`, `x-default`, `title`), heading hierarchy (single `<h1>`), and valid JSON-LD structured data
- **YAML frontmatter** — layouts, sitemap priority, noindex, per-page metadata
- **Layout system** — multiple layouts selectable via frontmatter
- **Auto sitemap (Git-based)** — generates `sitemap.xml` with localized `hreflang` alternates, using `git log` to calculate hyper-accurate `lastmod` dates
- **404 fallback** — automatically serves `/{lang}/404/` on missing routes during development
- **Root Redirects** — Auto-generates `index.html` (JS-based), `_worker.js` (Cloudflare), and `_redirects` (Netlify) for seamless language-based routing
- **AI-Optimized** — includes `AGENTS.md` and complete patterns for autonomous coding assistants
- **Vite plugin** — auto rollup inputs, file watcher with HMR, and dev server routing
- **Per-page JS** — `<script type="module">` in templates for progressive enhancement
- **Environment variables** — `.env` files with Vite-compatible precedence
- **SVG Spritemaps** — Built-in support for `vite-plugin-svg-spritemap`

## TODO
- **Documentation**: Use the playground as the actual documentation for this project.
- **Validation (Unused Translations)**: Warn when `en.json` contains translation keys that are never used in any `.liquid` templates (e.g. by scanning for `{{ 'key' | t }}` or `{{ i18n.key }}`).
- **Validation (Unused Components)**: Warn when a file in `src/components/` is never included via `{% render '...' %}` anywhere in the codebase.
- **Validation (Empty Frontmatter)**: Warn when pages have formatting errors in their frontmatter or supply unknown liquid parameters.
- **`singleLanguageMode`**: Allow sites to operate without language prefixes (e.g. direct `/` and `/about/` instead of `/en/` and `/en/about/` with root redirects) when only a single language is configured (`languages.length === 1`). Disable `hreflang` and `x-default` alternate output automatically when running in this mode.

### Peer Dependencies

| Package | Version |
|---|---|
| `vite` | `>=5.0.0` (optional, for Vite plugin) |

## Official Plugins

- **[@20dimensions/3c3e-image](../image)**: A drop-in framework-agnostic LiquidJS `{% optimized_image %}` tag + Vite pipeline for responsive WebP/AVIF generation. Automatically prevents Layout Shift and generates retina HTML components.
- **[@20dimensions/3c3e-podcast](../podcast)**: Spec-compliant RSS 2.0, Apple Podcasts, and Podcasting 2.0 feed generator with HTTP 206 local streaming, Liquid tags/filters, and scaffolding CLI.

## Quick Start

### 1. Project Structure

```
my-site/
  src/
    liquid/
      pages/
        index.liquid            ← /en/, /de/
        pricing/
          index.liquid          ← /en/pricing/, /de/pricing/
          en.json               ← Page-specific translations
          de.json
      components/
        hero.liquid             ← partials via {% render 'hero' %}
      layouts/
        default.liquid          ← HTML shell, receives {{ content }}
      locales/
        en.json                 ← Global translations
        de.json
    css/
    images/
  .gitignore                    ← Must ignore dist/, .liquid-dev/, .liquid-build.lock
  vite.config.js
```

### 2. Recommended `.gitignore`

Always ignore the production output, local dev-server cache, and internal lockfiles:

```gitignore
node_modules/
dist/
.liquid-dev/
.liquid-build.lock
```

> [!NOTE]
> **Why `.liquid-dev/`?**
> During development (`vite serve`), the plugin serves pages from `.liquid-dev/` instead of `dist/`. This isolates dev server HTML from production builds (`vite build` → `dist/`) and CI test runs, preventing build lock contention and file collisions. It is purely an ephemeral dev cache and should never be committed to Git.

### 3. Configuration

**`vite.config.js`**:
```js
import { defineConfig } from 'vite';
import { liquidSitePlugin } from '@20dimensions/3c3e/vite';

export default defineConfig({
  plugins: [
    liquidSitePlugin({
      domain: 'https://example.com',
      defaultLanguage: 'en',
    })
  ],
});
```

### 4. Layout Template

**`src/liquid/layouts/default.liquid`**:
```html
<!DOCTYPE html>
<html lang="{{ lang }}">
  <head>
    <meta charset="UTF-8">
    <title>{{ i18n.meta.title }}</title>
    <link rel="canonical" href="{{ canonicalUrl }}">
    {% for altLang in allLangs %}
      <link rel="alternate" hreflang="{{ altLang }}" href="{{ alternateUrls[altLang] }}">
    {% endfor %}
    {% if xDefaultUrl %}
      <link rel="alternate" hreflang="x-default" href="{{ xDefaultUrl }}">
    {% endif %}
    {% block head %}{% endblock %}
  </head>
  <body>
    {% block content %}{% endblock %}
  </body>
</html>
```

### 5. Page with Frontmatter

**`src/liquid/pages/pricing/index.liquid`**:
```liquid
---
layout: default
priority: 0.8
---
<section>
  <h1>{{ i18n.title }}</h1>
  <p>{{ i18n.description }}</p>
  {% render 'pricing-table' %}
</section>
```

**`src/liquid/pages/pricing/en.json`**:
```json
{
  "title": "Pricing Plans",
  "description": "Choose the best plan for you."
}
```

By colocating your translations right next to the `.liquid` file, `i18n` will automatically be deep-merged with the global `src/liquid/locales/en.json` specifically and exclusively for the pricing page!

You can also natively inject completely custom code, logic, or metadata specifically up into the layout's `<head>` block by simply defining it anywhere within your page file:

```liquid
{% block head %}
  <meta name="author" content="Jane Doe">
  <script src="https://cdn.jsdelivr.net/example.js"></script>
{% endblock %}
```

### 5. Automated JSON-LD (SEO Schema)

The site builder ships with a native `json_ld` Liquid filter specifically designed to safely escape and serialize variables for `<script type="application/ld+json">` tags to prevent XSS:

```liquid
{% block head %}
  <script type="application/ld+json">
    {{ page.my_schema | json_ld }}
  </script>
{% endblock %}
```

## Template Context

Every page template and layout receives these variables:

| Variable | Type | Description |
|---|---|---|
| `i18n` | `object` | Full translation object for the current language |
| `lang` | `string` | Current language code (e.g. `'en'`) |
| `allLangs` | `string[]` | All available language codes |
| `globals` | `object` | Global variables from `vite.config.js` |
| `canonicalUrl` | `string` | Full canonical URL for this page |
| `alternateUrls` | `object` | Map of `{lang: url, "x-default": url}` for hreflang |
| `alternatePaths` | `object` | Map of `{lang: path}` for relative site navigation |
| `xDefaultUrl` | `string` | Full URL for `hreflang="x-default"` (homepage points to root domain `/`, subpages to `defaultLanguage`) |
| `slug` | `string` | The route slug for the current page (e.g. `'about'`) |
| `page` | `object` | Frontmatter data for the current page |

## Frontmatter Options

| Field | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string \| number` | File slug | Stable universal identifier (e.g. `'about'`, `'pricing'`, or numeric `42`) |
| `slug` | `string \| object` | File slug | Custom slug override or localized slugs map (e.g. `{ en: 'about', de: 'ueber-uns' }`) |
| `aliases` | `(string \| number)[]` | `[]` | Additional lookup keys for `page_url` resolution |
| `layout` | `string` | `'default'` | Layout template to use |
| `priority` | `number` | `0.5` | Sitemap priority (0.0–1.0) |
| `noindex` | `boolean` | `false` | Exclude from sitemap |
| `title` | `string` | — | Translation key or string override for `<title>` |
| `description` | `string` | — | Translation key or string override for meta description |

## Page Identifiers & Translated Slugs

### 1. Stable Identifiers
Pages have a stable `identifier` so that internal links never break when file paths or URL slugs are translated or restructured.
```liquid
---
layout: default
identifier: about
priority: 0.8
---
```
If `identifier` is omitted, it automatically defaults to the file route path (e.g. `src/liquid/pages/about/index.liquid` -> `'about'`).

### 2. Localized URL Slugs
To have localized URLs per language (e.g. `/en/about/` and `/de/ueber-uns/`):
* **Option A: Colocated `{lang}.json` (Recommended)**
  In `src/liquid/pages/about/de.json`:
  ```json
  {
    "slug": "ueber-uns",
    "title": "Über uns"
  }
  ```
* **Option B: Frontmatter `slug` Map**
  ```yaml
  ---
  slug:
    en: "about-us"
    de: "ueber-uns"
  ---
  ```

Canonical URLs, `alternateUrls` (hreflang), `alternatePaths`, and `sitemap.xml` automatically reflect the translated slugs.

## Resilient Internal Linking (`page_url`)

> [!WARNING]
> Avoid hardcoding internal links like `<a href="/{{ lang }}/about/">` or `<a href="/de/ueber-uns/">`. The builder will emit a `direct-link` warning when direct internal links are detected.

Always use the `page_url` filter or tag to dynamically resolve paths based on the active language:

```liquid
<!-- String identifier / slug -->
<a href="{{ 'about' | page_url }}">{{ i18n.nav.about }}</a>

<!-- Numeric identifier -->
<a href="{{ 42 | page_url }}">Pricing</a>

<!-- Anchor fragments -->
<a href="{{ 'about#team' | page_url }}">Our Team</a>

<!-- Explicit target language -->
<a href="{{ 'about' | page_url: 'en' }}">English version</a>

<!-- Liquid tag syntax -->
<a href="{% page_url 'about' %}">About</a>
```

If an identifier cannot be resolved, the builder safely outputs `#broken-link-[id]` and logs a validation warning so broken links are caught immediately.

## Enterprise Guardrails & Validation

During every build, `@20dimensions/3c3e` enforces strict enterprise guardrails:
1. **Slug Collision Guard (FATAL ERROR)**: If two pages resolve to the same localized URL (e.g. both claim `/de/kontakt/`), the build immediately aborts before overwriting files.
2. **Slug Hygiene Guard**: Validates that slugs follow clean lowercase kebab-case (`a-z0-9/_-`). Warns on uppercase letters, spaces, or illegal URL characters.
3. **Cross-Platform Case Sensitivity Guard**: Detects files differing only by letter case (e.g. `About.liquid` vs `about.liquid`) to prevent catastrophic Linux Docker CI failures.
4. **Direct Link Usage Detector**: Warns whenever `<a href="/de/..."` is hardcoded directly instead of using `page_url`.
5. **Dead Link & Anchor Crawler**: Post-render crawl of generated HTML checking for unresolvable internal URLs and broken `#anchor` fragments.
6. **SEO & Head Completeness Guard**: Post-render check ensuring every indexable page has a non-empty `<title>`, `<link rel="canonical">`, and `<link rel="alternate" hreflang="x-default">` (on multi-language sites), while flagging accidental duplicate tags (`checkHead: true`).
7. **Heading Hierarchy Guard**: Verifies that each page has exactly one `<h1>` heading for clean SEO structure and WCAG accessibility (`checkHeadings: true`).
8. **JSON-LD Syntax Guard**: Validates all `<script type="application/ld+json">` blocks to ensure valid, parseable JSON without trailing commas or syntax errors (`checkJsonLd: true`).

## AI-Driven Development

This package is optimized for AI coding assistants (Antigravity, Cursor, Copilot).
See [AGENTS.md](./AGENTS.md) for full instructions, architectural rules, and component patterns designed for autonomous AI agents building sites with this package.

## Configuration Reference

| Option | Type | Default | Description |
|---|---|---|---|
| `domain` | `string` | **required** | Production domain |
| `defaultLanguage` | `string` | **required** | Default language for root redirect |
| `pagesDir` | `string` | `'src/liquid/pages'` | Pages directory |
| `componentsDir` | `string` | `'src/liquid/components'` | Partials directory |
| `layoutsDir` | `string` | `'src/liquid/layouts'` | Layouts directory |
| `localesDir` | `string` | `'src/liquid/locales'` | Locale JSON directory |
| `outputDir` | `string` | `'dist'` | Production build output directory (during `vite serve`, the plugin automatically isolates dev HTML in `.liquid-dev`) |
| `warnDirectLinks` | `boolean` | `true` | Warn on hardcoded direct internal links |
| `strictLinks` | `boolean` | `false` | Treat broken internal links/anchors as fatal errors |
| `checkAnchors` | `boolean` | `true` | Validate internal `#anchor` fragments in HTML |
| `checkHead` | `boolean` | `true` | Validate `<head>` elements (title, canonical, x-default, duplicate tags) |
| `checkHeadings` | `boolean` | `true` | Validate that each page has exactly one `<h1>` |
| `checkJsonLd` | `boolean` | `true` | Validate syntax of all JSON-LD structured data blocks |
| `generator` | `boolean \| string` | `true` | Inject `<meta name="generator" content="3c3e">` into `<head>` (set `false` to disable, or pass a custom string) |
| `globals` | `object` | — | Global variables for templates |

## Globals

Pass any values to your templates via the `globals` field in your Vite config:

```js
export default defineConfig({
  plugins: [
    liquidSitePlugin({
      domain: 'https://example.com',
      defaultLanguage: 'en',
      globals: {
        apiUrl: 'https://api.example.com',
        analyticsId: 'UA-12345',
      },
    })
  ],
});
```

Access in templates via `{{ globals.apiUrl }}`.

## SVG Spritemaps

Core uses `vite-plugin-svg-spritemap` to build the icon sprite.

### 1. Installation

Core includes the plugin as an optional dependency. If you skip optional dependencies, install `vite-plugin-svg-spritemap@2` as a development dependency to use icons.

SVGO 4.1.0 can install `css-what@7`. Check with `npm ls css-what`. If that version appears under SVGO, add the following override to your project's root `package.json`, then run `npm install` and check again. [npm applies overrides from the root project](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#overrides).

```json
{
  "overrides": {
    "svgo@4": {
      "css-what": "^8.1.0"
    }
  }
}
```

### 2. Usage

Once installed, simply create a `src/icons/` directory in your project root and drop your raw `.svg` files there. The builder will automatically:
1. Scan for any `.svg` files in `src/icons/`.
2. Generate an optimized SVG spritemap with `sprite-` prefixed IDs.
3. Automatically serve and bundle the spritemap as a static asset.

**In your `.liquid` templates:**

You can now use the native `{% icon %}` tag to instantly render icons. The tag supports passing raw strings or dynamic variables, and it correctly forwards any attributes to the wrapper `<svg>` element.

```liquid
<!-- Basic usage -->
{% icon 'arrow-right' %}

<!-- Passing attributes -->
{% icon 'check', class: 'text-green-500 w-4 h-4', fill: 'currentColor' %}

<!-- Dynamic resolution (notice lack of quotes) -->
{% assign dynamic_name = "globe" %}
{% icon dynamic_name %}
```

### 3. Accessibility & Styling

**Accessibility Built-in:** If you don't provide a `title` or `aria-hidden` attribute, the tag automatically injects `aria-hidden="true"` to hide decorative icons from screen readers.

**Styling:** Because the spritemap plugin optimizes SVGs and strips root attributes, ensure you define your desired structural styles (like stroke/fill) in your CSS targeting the `svg` element, or pass them directly as attributes to the `{% icon %}` tag.

## Root Redirects & Language Detection

The builder automatically handles redirects from the root path (`/`) to the appropriate language-specific subdirectory (e.g., `/en/`) based on the user's preferences.

### How it works:
- **Development**: The dev server inspects the `Accept-Language` header of incoming requests to perform an internal redirect.
- **Production Performance**:
    - **Cloudflare Pages (`_worker.js`)**: The builder generates a minified worker to perform high-performance server-side 302 redirects.
    - **Portable Redirect (`index.html`)**: A minimal, "glitch-free" redirect page is placed at the root. It uses `navigator.languages` to find the best match and `window.location.replace` to ensure a smooth transition without breaking the browser's back button.
    - **Static Fallback (`_redirects`)**: A standard redirect rule is generated for platforms like Netlify.

> [!IMPORTANT]
> **Defensive Generation**: If you provide your own `index.html`, `_worker.js`, or `_redirects` file (e.g., in your `public/` directory), the builder will respect your custom logic and **not** overwrite them.

## Development

See the [workspace setup](../../README.md#development) and [bilingual example](../../apps/starter).
