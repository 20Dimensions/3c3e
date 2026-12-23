import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { resolve } from "path";
import { mkdir, writeFile, rm } from "fs/promises";
import { validateRenderedHtml } from "../src/build/validate.js";
import type { ResolvedConfig, PageDescriptor } from "../src/types.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/html-validation-test");

function createMockConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
    return {
        domain: "https://example.com",
        defaultLanguage: "en",
        languages: ["en", "de"],
        root: FIXTURE_ROOT,
        outputDir: "dist",
        pagesDir: "src/liquid/pages",
        componentsDir: "src/liquid/components",
        layoutsDir: "src/liquid/layouts",
        localesDir: "src/liquid/locales",
        iconsDir: "src/icons",
        warnDirectLinks: true,
        strictLinks: false,
        checkAnchors: true,
        ignoreRoutes: [],
        checkHead: true,
        checkHeadings: true,
        checkJsonLd: true,
        generator: true,
        plugins: [],
        ...overrides,
    };
}

function createMockPage(overrides: Partial<PageDescriptor> = {}): PageDescriptor {
    return {
        identifier: "test",
        canonicalSlug: "test",
        slug: "test",
        sourcePath: "/path/to/test.liquid",
        slugs: { en: "test", de: "test" },
        outputPaths: { en: "en/test/index.html", de: "de/test/index.html" },
        frontmatter: {
            layout: "default",
            priority: 0.5,
            noindex: false,
        },
        content: "<h1>Test</h1>",
        ...overrides,
    };
}

describe("validateRenderedHtml", () => {
    beforeEach(async () => {
        await mkdir(resolve(FIXTURE_ROOT, "dist/en/test"), { recursive: true });
        await mkdir(resolve(FIXTURE_ROOT, "dist/de/test"), { recursive: true });
    });

    afterEach(async () => {
        await rm(FIXTURE_ROOT, { recursive: true, force: true });
    });

    it("should pass without warnings for a fully compliant HTML page", async () => {
        const validHtml = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <title>Valid Title</title>
                <link rel="canonical" href="https://example.com/en/test/">
                <link rel="alternate" hreflang="en" href="https://example.com/en/test/">
                <link rel="alternate" hreflang="de" href="https://example.com/de/test/">
                <link rel="alternate" hreflang="x-default" href="https://example.com/en/test/">
                <script type="application/ld+json">
                {
                    "@context": "https://schema.org",
                    "@type": "WebPage",
                    "name": "Test"
                }
                </script>
            </head>
            <body>
                <h1>Single Heading</h1>
            </body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), validHtml);
        await writeFile(resolve(FIXTURE_ROOT, "dist/de/test/index.html"), validHtml);

        const config = createMockConfig();
        const page = createMockPage();
        const warnings = await validateRenderedHtml(config, [page]);

        expect(warnings).toEqual([]);
    });

    it("should warn on missing or empty <title>", async () => {
        const noTitleHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <link rel="canonical" href="https://example.com/en/test/">
                <link rel="alternate" hreflang="x-default" href="https://example.com/en/test/">
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), noTitleHtml);
        const config = createMockConfig({ languages: ["en"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        const titleWarnings = warnings.filter((w) => w.type === "missing-meta" && w.message.includes("<title>"));

        expect(titleWarnings.length).toBe(1);
        expect(titleWarnings[0].message).toContain("Missing <title> tag");
    });

    it("should warn on multiple <title> tags", async () => {
        const dupTitleHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>First</title>
                <title>Second</title>
                <link rel="canonical" href="https://example.com/en/test/">
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), dupTitleHtml);
        const config = createMockConfig({ languages: ["en"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        const dupWarnings = warnings.filter((w) => w.type === "duplicate-meta" && w.message.includes("<title>"));

        expect(dupWarnings.length).toBe(1);
    });

    it("should warn on missing <link rel=\"canonical\">", async () => {
        const noCanonicalHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Title</title>
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), noCanonicalHtml);
        const config = createMockConfig({ languages: ["en"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        const canonicalWarnings = warnings.filter((w) => w.type === "missing-meta" && w.message.includes("canonical"));

        expect(canonicalWarnings.length).toBe(1);
    });

    it("should warn on missing x-default alternate tag for multi-language sites", async () => {
        const noXDefaultHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Title</title>
                <link rel="canonical" href="https://example.com/en/test/">
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), noXDefaultHtml);
        const config = createMockConfig({ languages: ["en", "de"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        const xDefaultWarnings = warnings.filter((w) => w.type === "missing-meta" && w.message.includes("x-default"));

        expect(xDefaultWarnings.length).toBe(1);
    });

    it("should exempt noindex pages from canonical and x-default checks", async () => {
        const noindexHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Noindex Page</title>
                <meta name="robots" content="noindex">
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), noindexHtml);
        const config = createMockConfig({ languages: ["en", "de"] });
        const page = createMockPage({
            frontmatter: { layout: "default", priority: 0.1, noindex: true },
            outputPaths: { en: "en/test/index.html" },
        });

        const warnings = await validateRenderedHtml(config, [page]);
        const metaWarnings = warnings.filter((w) => w.type === "missing-meta");

        expect(metaWarnings.length).toBe(0);
    });

    it("should warn when <h1> is missing or multiple <h1> exist", async () => {
        const noH1Html = `
            <!DOCTYPE html>
            <html>
            <head><title>Title</title><link rel="canonical" href="..."></head>
            <body><p>No heading here</p></body>
            </html>
        `;

        const multipleH1Html = `
            <!DOCTYPE html>
            <html>
            <head><title>Title</title><link rel="canonical" href="..."></head>
            <body>
                <h1>First H1</h1>
                <h1>Second H1</h1>
            </body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), noH1Html);
        const config = createMockConfig({ languages: ["en"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        let warnings = await validateRenderedHtml(config, [page]);
        let h1Warnings = warnings.filter((w) => w.type === "heading-hierarchy");
        expect(h1Warnings.length).toBe(1);
        expect(h1Warnings[0].message).toContain("No <h1> heading found");

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), multipleH1Html);
        warnings = await validateRenderedHtml(config, [page]);
        h1Warnings = warnings.filter((w) => w.type === "heading-hierarchy");
        expect(h1Warnings.length).toBe(1);
        expect(h1Warnings[0].message).toContain("Multiple (2) <h1> headings");
    });

    it("should detect malformed JSON-LD in script tags", async () => {
        const malformedJsonLd = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Title</title>
                <link rel="canonical" href="...">
                <script type="application/ld+json">
                {
                    "@context": "https://schema.org",
                    "trailingComma": true,
                }
                </script>
            </head>
            <body><h1>Heading</h1></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), malformedJsonLd);
        const config = createMockConfig({ languages: ["en"] });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        const jsonWarnings = warnings.filter((w) => w.type === "invalid-json-ld");

        expect(jsonWarnings.length).toBe(1);
        expect(jsonWarnings[0].message).toContain("Malformed JSON-LD syntax");
    });

    it("should respect checkHead: false, checkHeadings: false, checkJsonLd: false", async () => {
        const invalidHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <script type="application/ld+json">bad json</script>
            </head>
            <body></body>
            </html>
        `;

        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), invalidHtml);
        const config = createMockConfig({
            languages: ["en"],
            checkHead: false,
            checkHeadings: false,
            checkJsonLd: false,
        });
        const page = createMockPage({ outputPaths: { en: "en/test/index.html" } });

        const warnings = await validateRenderedHtml(config, [page]);
        expect(warnings).toEqual([]);
    });

    it("ignores inline <svg><title> inside <body> when checking duplicate <title> tags", async () => {
        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Page Title</title>
                <link rel="canonical" href="https://example.com/en/test/">
                <link rel="alternate" hreflang="x-default" href="https://example.com/en/test/">
            </head>
            <body>
                <h1>Heading</h1>
                <svg role="img" aria-label="Check"><title>Check</title><path d="M0 0"/></svg>
            </body>
            </html>
        `;
        await writeFile(resolve(FIXTURE_ROOT, "dist/en/test/index.html"), html);
        const warnings = await validateRenderedHtml(createMockConfig({ languages: ["en"] }), [
            createMockPage({ outputPaths: { en: "en/test/index.html" } }),
        ]);
        expect(warnings).toEqual([]);
    });
});
