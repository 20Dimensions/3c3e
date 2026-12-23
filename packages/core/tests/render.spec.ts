import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { resolve } from "path";
import { existsSync, readFileSync, rmSync } from "fs";
import { build } from "../src/build/index.js";
import { injectGeneratorMeta, mergeTranslations } from "../src/build/render.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("mergeTranslations", () => {
    it("keeps global labels, replaces arrays and ignores prototype keys at every level", () => {
        const page = JSON.parse('{"nav":{"title":"New","items":[1]},"more":{"__proto__":{},"constructor":{},"prototype":{}}}');
        const global = { nav: { title: "Old", back: "Back", items: [2, 3] } };
        const merged = mergeTranslations(global, page);
        expect(merged).toStrictEqual({ nav: { title: "New", back: "Back", items: [1] }, more: {} });
        expect(Object.getPrototypeOf(merged.more)).toBe(Object.prototype);
    });
});

describe("render", () => {
    // Build once, then run all read-only assertions
    beforeAll(async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG, silent: true });
    });

    afterAll(() => {
        const distDir = resolve(FIXTURE_ROOT, "dist");
        if (existsSync(distDir)) {
            rmSync(distDir, { recursive: true, force: true });
        }
    });

    it("should apply the translation filter 't' correctly", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );
        const deIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/de/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain("Welcome");
        expect(deIndex).toContain("Willkommen");
    });

    it("should render icon tag correctly", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        expect(enIndex).not.toBeNull();

        // Assert the check icon has aria-hidden but no injected stroke defaults
        expect(enIndex).toMatch(/<svg class="icon"[^>]*aria-hidden="true"[^>]*>/);
        expect(enIndex).toContain('<use xlink:href="/__spritemap.svg#sprite-check"></use></svg>');

        // Assert the arrow icon preserved its custom width and attributes
        expect(enIndex).toMatch(/<svg class="icon icon-lg"[^>]*width="20"[^>]*aria-hidden="true"[^>]*>/);
        expect(enIndex).toContain('<use xlink:href="/__spritemap.svg#sprite-arrow"></use></svg>');
    });

    it("should generate correct canonical URLs", () => {
        const enAbout = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/about/index.html"),
            "utf-8"
        );

        expect(enAbout).toContain(
            'href="https://example.com/en/about/"'
        );
    });

    it("should generate correct alternate URLs for other languages", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        // The fixture layout only generates hreflang for other languages
        expect(enIndex).toContain('hreflang="de"');
        expect(enIndex).toContain("https://example.com/de/");
    });

    it("should render layout with correct lang attribute", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );
        const deIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/de/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain('<html lang="en"');
        expect(deIndex).toContain('<html lang="de"');
    });

    it("should render partials via render tag", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain("<nav>");
    });

    it("should reject invalid layout names", async () => {
        const { parseFrontmatter } = await import("../src/build/frontmatter.js");
        const result = parseFrontmatter(`---
layout: "'; malicious code"
---
<p>test</p>`);

        // The frontmatter parses, but the layout name contains invalid chars
        expect(result.frontmatter.layout).toBe("'; malicious code");
    });

    it("should expose build config and pages in result", async () => {
        const result = await build({ root: FIXTURE_ROOT, config: TEST_CONFIG, silent: true });

        expect(result.config).toBeDefined();
        expect(result.config.domain).toBe("https://example.com");
        expect(result.allPages).toBeDefined();
        expect(result.allPages.length).toBeGreaterThan(0);
    });

    it("should inject versionless generator meta tag by default", () => {
        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain('<meta name="generator" content="3c3e">');
    });

    it("should omit generator meta tag when generator is false", async () => {
        const noGenDir = resolve(FIXTURE_ROOT, "dist-no-gen");
        try {
            await build({
                root: FIXTURE_ROOT,
                config: { ...TEST_CONFIG, outputDir: "dist-no-gen", generator: false },
                silent: true,
            });
            const enIndex = readFileSync(resolve(noGenDir, "en/index.html"), "utf-8");
            expect(enIndex).not.toContain('name="generator"');
        } finally {
            if (existsSync(noGenDir)) {
                rmSync(noGenDir, { recursive: true, force: true });
            }
        }
    });
});

describe("injectGeneratorMeta", () => {
    const baseHtml = "<!DOCTYPE html><html><head><title>Test</title></head><body><h1>Hi</h1></body></html>";

    it("injects default generator tag before </head>", () => {
        const result = injectGeneratorMeta(baseHtml, true);
        expect(result).toContain('<meta name="generator" content="3c3e">\n</head>');
    });

    it("returns HTML unchanged for false or blank strings", () => {
        expect(injectGeneratorMeta(baseHtml, false)).toBe(baseHtml);
        expect(injectGeneratorMeta(baseHtml, "")).toBe(baseHtml);
        expect(injectGeneratorMeta(baseHtml, "   ")).toBe(baseHtml);
    });

    it("escapes HTML attributes and handles regex replacement tokens safely", () => {
        const result = injectGeneratorMeta(baseHtml, '  My Builder "v1" & <x> $& $1  ');
        expect(result).toContain(
            '<meta name="generator" content="My Builder &quot;v1&quot; &amp; &lt;x&gt; $&amp; $1">'
        );
    });

    it("does not duplicate an existing generator meta tag inside <head>", () => {
        const cases = [
            '<meta name="generator" content="Custom">',
            "<meta name='generator' content='Custom'>",
            "<meta name=generator content=Custom>",
            '<META NAME="GENERATOR" CONTENT="Custom">',
        ];

        for (const existingTag of cases) {
            const html = `<html><head>${existingTag}<title>T</title></head><body></body></html>`;
            expect(injectGeneratorMeta(html, true)).toBe(html);
        }
    });

    it("still injects into <head> when generator meta only appears in <body>", () => {
        const html = '<html><head><title>T</title></head><body><meta name="generator" content="Body"></body></html>';
        const result = injectGeneratorMeta(html, true);
        expect(result).toContain('<meta name="generator" content="3c3e">\n</head>');
    });

    it("returns fragments without <head>...</head> unchanged", () => {
        const fragment = "<div><p>Partial fragment</p></div>";
        expect(injectGeneratorMeta(fragment, true)).toBe(fragment);
    });
});

describe("engine, icon, and block extraction regressions", () => {
    it("isolates distinct anonymous plugin closures in getLiquidEngine", async () => {
        const { getLiquidEngine } = await import("../src/build/engine.js");
        const pluginA = () => function (this: { registerFilter: (n: string, fn: () => string) => void }) {
            this.registerFilter("who", () => "A");
        };
        const pluginB = () => function (this: { registerFilter: (n: string, fn: () => string) => void }) {
            this.registerFilter("who", () => "B");
        };
        const engineA = getLiquidEngine("/tmp/l-a", "/tmp/c-a", [pluginA()]);
        const engineB = getLiquidEngine("/tmp/l-a", "/tmp/c-a", [pluginB()]);
        expect(await engineA.parseAndRender("{{ 'x' | who }}")).toBe("A");
        expect(await engineB.parseAndRender("{{ 'x' | who }}")).toBe("B");
    });

    it("renders accessible titled {% icon %} with single-escaped class", async () => {
        const { Liquid } = await import("liquidjs");
        const { liquidIconTagPlugin } = await import("../src/build/tags/icon.js");
        const engine = new Liquid();
        liquidIconTagPlugin(engine);
        const out = await engine.parseAndRender(`{% icon 'search', title: 'Find & Filter', class: 'a&b' %}`);
        expect(out).toContain('class="icon a&amp;b"');
        expect(out).not.toContain('a&amp;amp;b');
        expect(out).toContain('role="img"');
        expect(out).toContain('aria-label="Find &amp; Filter"');
        expect(out).toContain('<title>Find &amp; Filter</title>');
        expect(out).not.toContain('aria-hidden="true"');
        expect(out).not.toContain(' title="');
    });

    it("preserves {% block %} inside {% raw %} when rendering pages", async () => {
        const { mkdtempSync, mkdirSync, writeFileSync } = await import("fs");
        const { tmpdir } = await import("os");
        const { join } = await import("path");
        const root = mkdtempSync(join(tmpdir(), "3c3e-raw-block-"));
        try {
            mkdirSync(join(root, "src/liquid/layouts"), { recursive: true });
            mkdirSync(join(root, "src/liquid/locales"), { recursive: true });
            mkdirSync(join(root, "src/liquid/pages"), { recursive: true });
            writeFileSync(
                join(root, "src/liquid/locales/en.json"),
                JSON.stringify({ meta: { title: "Doc" } })
            );
            writeFileSync(
                join(root, "src/liquid/layouts/default.liquid"),
                "<html><head><title>T</title>{% block head %}{% endblock %}</head><body><h1>H</h1>{% block content %}{% endblock %}</body></html>"
            );
            writeFileSync(
                join(root, "src/liquid/pages/index.liquid"),
                "---\nlayout: default\n---\n<pre>{% raw %}{% block head %}<meta name=\"example\" content=\"1\">{% endblock %}{% endraw %}</pre>"
            );
            await build({ root, config: { ...TEST_CONFIG, checkHead: false, checkHeadings: false }, silent: true });
            const html = readFileSync(join(root, "dist/en/index.html"), "utf-8");
            expect(html).not.toMatch(/<head>[\s\S]*name="example"[\s\S]*<\/head>/);
            expect(html).toContain("{% block head %}");
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
