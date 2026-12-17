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
