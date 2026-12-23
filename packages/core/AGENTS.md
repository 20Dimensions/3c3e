# AI Agent Guidelines for @20dimensions/3c3e

This document is the definitive guide, architectural specification, and rulebook for AI coding assistants (Antigravity, Cursor, Copilot, etc.) building or maintaining static websites with `@20dimensions/3c3e`.

---

## 1. Project Directory Architecture

When creating or modifying sites, always adhere strictly to this directory structure:

```
my-site/
  src/
    liquid/
      pages/                            ← File-based routes
        index.liquid                    ← Homepage (/en/, /de/)
        404.liquid                      ← 404 error page (served as /{lang}/404/)
        about/
          index.liquid                  ← Page template
          en.json                       ← Colocated translations & slug override
          de.json                       ← { "slug": "ueber-uns", ... }
        pricing/
          index.liquid
          en.json
          de.json
      components/                       ← Reusable partials via {% render 'name' %}
        header.liquid
        footer.liquid
        nav.liquid
      layouts/                          ← Layout shells containing {% block content %}
        default.liquid
      locales/                          ← Global translations across all pages
        en.json
        de.json
    icons/                              ← Raw .svg icons for spritemap (via {% icon 'name' %})
    images/                             ← Source raster images (via {% optimized_image %})
    css/                                ← Modern stylesheets
    js/                                 ← Progressive enhancement scripts
  .gitignore                            ← Must ignore dist/, .liquid-dev/, .liquid-build.lock
  vite.config.js                        ← Site configuration
```

### Git Hygiene & Development Scratch Directory (`.liquid-dev`)

During local development (`vite serve`), `liquidSitePlugin` isolates generated HTML to `.liquid-dev/` rather than the production output directory (`dist/`). This prevents file collisions and build lock contention when running concurrent production builds (`vite build`) or test suites.

- **Mandatory `.gitignore` Rules**: AI agents must verify that every consuming repository ignores these artifacts:
  ```gitignore
  dist/
  .liquid-dev/
  .liquid-build.lock
  ```
- **Never Commit Dev Artifacts**: Under no circumstances should `.liquid-dev/` or `.liquid-build.lock` be committed to Git. If found tracked, run `git rm -r --cached .liquid-dev`.
- **Vite Watcher Isolation**: If configuring `server.watch.ignored` in `vite.config.js`, always include `'**/.liquid-dev/**'` to prevent recursive watcher reload loops.

---

## 2. Page Identity & Frontmatter

Every `.liquid` page must declare YAML frontmatter at the top of the file.

```yaml
---
layout: default
identifier: about
priority: 0.8
slug:
  en: about-us
  de: ueber-uns
title: meta.about_title
description: meta.about_desc
noindex: false
sitemap: true
---
```

### Frontmatter Fields Reference:

| Field | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string \| number` | File route slug | **Required for AI**: Unique stable identifier (e.g. `'about'`, `'pricing'`, or numeric `42`). Never changes even if slugs or paths change. |
| `slug` | `string \| object` | File route slug | Route slug override. Can be a string (all languages) or a dictionary `{ en: "about", de: "ueber-uns" }`. |
| `aliases` | `(string \| number)[]` | `[]` | Additional lookup keys for `page_url` resolution. |
| `layout` | `string` | `'default'` | Name of layout template in `layouts/` (without `.liquid`). |
| `priority` | `number` | `0.5` | Sitemap priority between `0.0` and `1.0`. |
| `noindex` | `boolean` | `false` | If `true`, page is excluded from `sitemap.xml`. |
| `sitemap` | `boolean` | `true` | If `false`, page is excluded from `sitemap.xml`. |
| `title` | `string` | — | Translation key or literal string override for `<title>`. |
| `description` | `string` | — | Translation key or literal string override for meta description. |

### Translated Slugs Best Practice:
For multi-language sites, prefer colocating the slug in the page's locale JSON:
* `src/liquid/pages/about/de.json`:
  ```json
  {
    "slug": "ueber-uns",
    "title": "Über uns"
  }
  ```

---

## 3. SEO & Metadata Standards

### Layout `<head>` Boilerplate
Every layout (`src/liquid/layouts/default.liquid`) MUST provide complete canonical, hreflang, and OpenGraph metadata:

```html
<!DOCTYPE html>
<html lang="{{ lang }}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{{ i18n.meta.title | default: page.title }}</title>
    <meta name="description" content="{{ i18n.meta.description | default: page.description }}">

    <!-- Canonical URL (automatically localized with translated slug) -->
    <link rel="canonical" href="{{ canonicalUrl }}">

    <!-- Localized hreflang alternate links -->
    {% for altLang in allLangs %}
      <link rel="alternate" hreflang="{{ altLang }}" href="{{ alternateUrls[altLang] }}">
    {% endfor %}
    {% if xDefaultUrl %}
      <link rel="alternate" hreflang="x-default" href="{{ xDefaultUrl }}">
    {% endif %}

    <!-- OpenGraph / Social Cards -->
    <meta property="og:title" content="{{ i18n.meta.title | default: page.title }}">
    <meta property="og:description" content="{{ i18n.meta.description | default: page.description }}">
    <meta property="og:url" content="{{ canonicalUrl }}">
    <meta property="og:locale" content="{{ lang }}">

    <!-- Per-page head injection -->
    {% block head %}{% endblock %}
  </head>
  <body>
    {% render 'header' %}
    <main>
      {% block content %}{% endblock %}
    </main>
    {% render 'footer' %}
  </body>
</html>
```

### Structured Data (JSON-LD)
Use the built-in `json_ld` Liquid filter. It safely serializes objects and escapes `</script>` tags to prevent XSS:

```liquid
{% block head %}
  <script type="application/ld+json">
    {{ page.schema | json_ld }}
  </script>
{% endblock %}
```

### Git-Based Sitemap
The sitemap generator automatically inspects `git log` across templates and localized JSON files to generate accurate `<lastmod>` timestamps and localized `<xhtml:link rel="alternate">` tags.

---

## 4. Resilient Internal Linking (`page_url`)

> [!CAUTION]
> **NEVER hardcode direct internal links** (e.g. `<a href="/{{ lang }}/about/">` or `<a href="/de/ueber-uns/">`).
> Direct links trigger build guardrail warnings and break silently when slugs are translated or renamed.

### Always use the `page_url` Filter or Tag:

```liquid
<!-- 1. Link by string identifier or slug -->
<a href="{{ 'about' | page_url }}">{{ i18n.nav.about }}</a>

<!-- 2. Link by numeric identifier -->
<a href="{{ 42 | page_url }}">{{ i18n.nav.pricing }}</a>

<!-- 3. Link with an anchor hash -->
<a href="{{ 'about#team' | page_url }}">{{ i18n.nav.team }}</a>

<!-- 4. Explicitly link to a different language version -->
<a href="{{ 'about' | page_url: 'en' }}">English version</a>

<!-- 5. Liquid tag syntax -->
<a href="{% page_url 'about' %}">About</a>
<a href="{% page_url 42 %}">Pricing</a>
```

If a referenced identifier does not exist, the builder safely renders `#broken-link-[id]` and logs a validation warning so broken links are caught immediately during development.

---

## 5. Responsive Images (`{% optimized_image %}`)

Sites using `@20dimensions/3c3e-image` generate optimized modern formats (WebP, AVIF), responsive `srcset` attributes, and layout-shift (CLS) prevention automatically.

### Usage Syntax:

```liquid
<!-- Basic usage with lazy loading -->
{% optimized_image "src/images/hero.jpg" alt="Hero banner" loading="lazy" %}

<!-- With specific preset and dimensions -->
{% optimized_image "src/images/team/ceo.png" alt="CEO portrait" preset="avatar" class="rounded-full" %}
```

### Rules for AI:
1. **Never use plain `<img>` tags for local content/hero images** — always use `{% optimized_image %}`.
2. Always provide an explicit, meaningful `alt` attribute (or `alt=""` for purely decorative images).
3. Use `loading="eager"` and `fetchpriority="high"` for above-the-fold hero images (LCP optimization), and `loading="lazy"` for all other images.

---

## 6. SVG Spritemaps & Icons (`{% icon %}`)

The Vite plugin builds the SVG sprite directly from local icons.

### Setup:
Drop raw `.svg` files into `src/icons/` (e.g. `src/icons/arrow-right.svg`, `src/icons/check.svg`).

### Usage Syntax:

```liquid
<!-- Basic icon -->
{% icon 'arrow-right' %}

<!-- Icon with Tailwind / CSS classes and sizing -->
{% icon 'check', class: 'w-5 h-5 text-green-500', fill: 'currentColor' %}

<!-- Dynamic icon name from variable -->
{% assign current_icon = "globe" %}
{% icon current_icon %}
```

### Accessibility Rules:
* If no `title` or `aria-hidden` attribute is passed, the builder **automatically injects `aria-hidden="true"`** so decorative icons are hidden from screen readers.
* If an icon conveys semantic meaning, pass a title:
  ```liquid
  {% icon 'search', title: i18n.search_label %}
  ```
* Style stroke, fill, and dimensions in CSS targeting `svg.icon` or pass utility classes via `class: "..."`.

---

## 7. Multi-Language Translations (`i18n`)

### Structure:
1. **Global strings**: `src/liquid/locales/en.json`, `src/liquid/locales/de.json`.
2. **Page-specific strings**: colocated `en.json`, `de.json` next to `index.liquid`. Page strings are deep-merged onto global strings exclusively for that page.

### Usage in Templates:

```liquid
<!-- Direct dot-notation -->
<h1>{{ i18n.hero.title }}</h1>
<p>{{ i18n.hero.description }}</p>

<!-- Translation filter 't' (resolves dot-notation strings) -->
<span>{{ 'hero.title' | t }}</span>
```

---

## 8. Template Context Reference

Every `.liquid` template and layout receives these variables:

| Variable | Type | Description |
|---|---|---|
| `i18n` | `object` | Full merged translation object for the active language |
| `lang` | `string` | Active language code (e.g. `'en'`, `'de'`) |
| `allLangs` | `string[]` | Array of all configured language codes |
| `globals` | `object` | Global variables from `vite.config.js` (`{{ globals.key }}`) |
| `canonicalUrl` | `string` | Full canonical URL including localized translated slug |
| `xDefaultUrl` | `string` | Full URL for `hreflang="x-default"` (root domain for homepage, default-language URL for subpages) |
| `alternateUrls` | `object` | Map of `{ [lang]: fullUrl }` for hreflang alternates |
| `alternatePaths` | `object` | Map of `{ [lang]: relativePath }` for language switchers |
| `slug` | `string` | Localized slug for current page (empty for root index) |
| `page` | `object` | Parsed frontmatter data of the active page |

---

## 9. Progressive Enhancement Scripts & CSS

- **Per-Page JavaScript**: Place `<script type="module">` directly inside `.liquid` page templates. Vite bundles and optimizes them automatically without loading unused code across other pages.
- **Modern Nested CSS**: Use standard nested CSS or Tailwind in `src/css/main.css`.

---

## 10. Enterprise Guardrails Enforced at Build Time

When running `npm run build`, the builder enforces strict checks:

1. **Fatal Route Collision**: Two pages cannot resolve to the same localized URL in the same language. (Fails build immediately).
2. **Slug Hygiene**: Slugs must match lowercase kebab-case (`^[a-z0-9/_-]*$`).
3. **Cross-Platform Case Sensitivity**: File paths differing only by letter case are flagged to prevent Linux Docker CI failures.
4. **Direct Link Usage Detector**: Hardcoded paths (`href="/de/..."`) emit warnings guiding developers to `page_url`.
5. **Dead Link Crawler**: Crawls rendered HTML; flags links pointing to non-existent internal routes.
6. **Anchor Hash Validator**: Crawls `#anchor` links; verifies `<... id="anchor">` or `<a name="anchor">` exists on the target page.
7. **SEO & Head Completeness Guard**: Verifies non-empty `<title>`, `<link rel="canonical">`, and `<link rel="alternate" hreflang="x-default">` on multi-language indexable pages. Warns on duplicate tags.
8. **Heading Hierarchy Guard**: Verifies that every page has exactly one `<h1>` heading for clean SEO structure and accessibility.
9. **JSON-LD Syntax Guard**: Verifies that all `<script type="application/ld+json">` blocks contain syntactically valid JSON without trailing commas or syntax errors.
