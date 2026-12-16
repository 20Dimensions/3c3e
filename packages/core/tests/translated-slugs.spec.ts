import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { resolve, join } from "path";
import { mkdir, writeFile, readFile, rm } from "fs/promises";
import { build } from "../src/build/index.js";
import { fileExists } from "../src/utils.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/translated-site");

describe("Translated Slugs Integration", () => {
    beforeEach(async () => {
        await mkdir(FIXTURE_ROOT, { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "src/locales"), { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "src/layouts"), { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "src/components"), { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "src/pages/about"), { recursive: true });

        // Global locales
        await writeFile(
            join(FIXTURE_ROOT, "src/locales/en.json"),
            JSON.stringify({ title: "My Site", nav: { about: "About Us" } })
        );
        await writeFile(
            join(FIXTURE_ROOT, "src/locales/de.json"),
            JSON.stringify({ title: "Meine Seite", nav: { about: "Über Uns" } })
        );

        // Layout with hreflang alternate links and nav
        await writeFile(
            join(FIXTURE_ROOT, "src/layouts/default.liquid"),
            `<!DOCTYPE html>
<html lang="{{ lang }}">
<head>
  <link rel="canonical" href="{{ canonicalUrl }}">
  {% for altLang in allLangs %}
  <link rel="alternate" hreflang="{{ altLang }}" href="{{ alternateUrls[altLang] }}">
  {% endfor %}
</head>
<body>
  <nav>
    <a href="{{ 'about' | page_url }}">{{ i18n.nav.about }}</a>
    <a href="{{ 'index' | page_url }}">Home</a>
  </nav>
  {% block content %}{% endblock %}
</body>
</html>`
        );

        // Home page
        await writeFile(
            join(FIXTURE_ROOT, "src/pages/index.liquid"),
            `---
layout: default
---
<h1>Home</h1>`
        );

        // About page with colocated de.json defining translated slug
        await writeFile(
            join(FIXTURE_ROOT, "src/pages/about/index.liquid"),
            `---
layout: default
identifier: about
priority: 0.8
---
<h1 id="team">About Us</h1>`
        );

        // Colocated German locale overrides slug to 'ueber-uns'
        await writeFile(
            join(FIXTURE_ROOT, "src/pages/about/de.json"),
            JSON.stringify({ slug: "ueber-uns", team: "Unser Team" })
        );

        // Colocated English locale
        await writeFile(
            join(FIXTURE_ROOT, "src/pages/about/en.json"),
            JSON.stringify({ team: "Our Team" })
        );
    });

    afterEach(async () => {
        await rm(FIXTURE_ROOT, { recursive: true, force: true });
    });

    it("should generate HTML files in localized slug directories", async () => {
        const result = await build({
            root: FIXTURE_ROOT,
            config: {
                domain: "https://example.com",
                defaultLanguage: "en",
                pagesDir: "src/pages",
                componentsDir: "src/components",
                layoutsDir: "src/layouts",
                localesDir: "src/locales",
                outputDir: "dist",
            },
            silent: true,
        });

        expect(result.filesWritten).toBe(4);

        // Check English generated at en/about/index.html
        const enAboutPath = join(FIXTURE_ROOT, "dist/en/about/index.html");
        expect(await fileExists(enAboutPath)).toBe(true);

        // Check German generated at de/ueber-uns/index.html
        const deAboutPath = join(FIXTURE_ROOT, "dist/de/ueber-uns/index.html");
        expect(await fileExists(deAboutPath)).toBe(true);

        // Old /de/about/index.html must NOT exist
        const oldDePath = join(FIXTURE_ROOT, "dist/de/about/index.html");
        expect(await fileExists(oldDePath)).toBe(false);
    });

    it("should render correct localized page_url and alternateUrls in HTML", async () => {
        await build({
            root: FIXTURE_ROOT,
            config: {
                domain: "https://example.com",
                defaultLanguage: "en",
                pagesDir: "src/pages",
                componentsDir: "src/components",
                layoutsDir: "src/layouts",
                localesDir: "src/locales",
                outputDir: "dist",
            },
            silent: true,
        });

        const enHtml = await readFile(join(FIXTURE_ROOT, "dist/en/index.html"), "utf-8");
        const deHtml = await readFile(join(FIXTURE_ROOT, "dist/de/index.html"), "utf-8");

        // English page links to /en/about/
        expect(enHtml).toContain(`<a href="/en/about/">About Us</a>`);
        // German page links to /de/ueber-uns/
        expect(deHtml).toContain(`<a href="/de/ueber-uns/">Über Uns</a>`);

        // Check hreflang alternates on about page
        const deAboutHtml = await readFile(join(FIXTURE_ROOT, "dist/de/ueber-uns/index.html"), "utf-8");
        expect(deAboutHtml).toContain(`<link rel="canonical" href="https://example.com/de/ueber-uns/">`);
        expect(deAboutHtml).toContain(`<link rel="alternate" hreflang="en" href="https://example.com/en/about/">`);
        expect(deAboutHtml).toContain(`<link rel="alternate" hreflang="de" href="https://example.com/de/ueber-uns/">`);
    });

    it("should generate sitemap.xml with localized URLs for loc and xhtml:link", async () => {
        await build({
            root: FIXTURE_ROOT,
            config: {
                domain: "https://example.com",
                defaultLanguage: "en",
                pagesDir: "src/pages",
                componentsDir: "src/components",
                layoutsDir: "src/layouts",
                localesDir: "src/locales",
                outputDir: "dist",
            },
            silent: true,
        });

        const sitemapXml = await readFile(join(FIXTURE_ROOT, "dist/sitemap.xml"), "utf-8");

        expect(sitemapXml).toContain(`<loc>https://example.com/en/about/</loc>`);
        expect(sitemapXml).toContain(`<loc>https://example.com/de/ueber-uns/</loc>`);
        expect(sitemapXml).toContain(
            `<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/ueber-uns/"/>`
        );
        expect(sitemapXml).toContain(
            `<xhtml:link rel="alternate" hreflang="en" href="https://example.com/en/about/"/>`
        );
    });
});
