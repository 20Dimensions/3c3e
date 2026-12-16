import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { resolve, join } from "path";
import { mkdir, writeFile, rm } from "fs/promises";
import { validate, validateRenderedLinks } from "../src/build/validate.js";
import { createPageRegistry } from "../src/build/registry.js";
import type { PageDescriptor, ResolvedConfig } from "../src/types.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/guardrails-test");

function mockConfig(overrides?: Partial<ResolvedConfig>): ResolvedConfig {
    return {
        domain: "https://example.com",
        defaultLanguage: "en",
        languages: ["en", "de"],
        pagesDir: "src/pages",
        componentsDir: "src/components",
        layoutsDir: "src/layouts",
        localesDir: "src/locales",
        outputDir: "dist",
        root: FIXTURE_ROOT,
        iconsDir: "src/icons",
        warnDirectLinks: true,
        strictLinks: false,
        checkAnchors: true,
        generator: true,
        ...overrides,
    };
}

function mockPage(overrides: Partial<PageDescriptor>): PageDescriptor {
    const canonicalSlug = overrides.canonicalSlug ?? "test";
    return {
        sourcePath: "/site/pages/test.liquid",
        identifier: overrides.identifier ?? canonicalSlug,
        canonicalSlug,
        slug: canonicalSlug,
        slugs: overrides.slugs ?? { en: canonicalSlug, de: canonicalSlug },
        outputPaths: overrides.outputPaths ?? {
            en: `en/${canonicalSlug}/index.html`,
            de: `de/${canonicalSlug}/index.html`,
        },
        aliases: overrides.aliases ?? [],
        outputPattern: `{lang}/${canonicalSlug}/index.html`,
        frontmatter: {
            layout: "default",
            priority: 0.5,
            ...overrides.frontmatter,
        },
        content: "<p>Hello</p>",
        pageLocales: {},
        ...overrides,
    };
}

describe("Enterprise Guardrails", () => {
    beforeEach(async () => {
        await mkdir(FIXTURE_ROOT, { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "src/layouts"), { recursive: true });
        await writeFile(join(FIXTURE_ROOT, "src/layouts/default.liquid"), "{{ content }}");
    });

    afterEach(async () => {
        await rm(FIXTURE_ROOT, { recursive: true, force: true });
    });

    it("should throw fatal error on route collisions in validate()", async () => {
        const pages = [
            mockPage({
                sourcePath: "/pages/about1.liquid",
                identifier: "about1",
                slugs: { en: "about", de: "ueber-uns" },
            }),
            mockPage({
                sourcePath: "/pages/about2.liquid",
                identifier: "about2",
                slugs: { en: "about", de: "ueber-uns-2" },
            }),
        ];
        const config = mockConfig();
        const registry = createPageRegistry(pages, config.languages);

        await expect(validate(config, pages, { en: {}, de: {} }, registry)).rejects.toThrow(
            /Fatal: URL route collisions detected/
        );
    });

    it("should warn on slug hygiene violations (spaces, uppercase, invalid chars)", async () => {
        const pages = [
            mockPage({
                sourcePath: "/pages/bad.liquid",
                identifier: "bad",
                slugs: { en: "About Us", de: "ueber/uns!" },
            }),
        ];
        const config = mockConfig();
        const registry = createPageRegistry(pages, config.languages);

        const warnings = await validate(config, pages, { en: {}, de: {} }, registry);
        const hygieneWarnings = warnings.filter((w) => w.type === "slug-hygiene");

        expect(hygieneWarnings.length).toBe(2);
        expect(hygieneWarnings[0].message).toContain("contains uppercase letters");
    });

    it("should warn on case sensitivity clashes (macOS vs Linux)", async () => {
        const pages = [
            mockPage({ sourcePath: "/site/pages/About.liquid", identifier: "About" }),
            mockPage({ sourcePath: "/site/pages/about.liquid", identifier: "about" }),
        ];
        const config = mockConfig();
        const warnings = await validate(config, pages, { en: {}, de: {} });
        const caseWarnings = warnings.filter((w) => w.type === "case-clash");

        expect(caseWarnings.length).toBe(1);
    });

    it("should warn on direct internal links in source templates", async () => {
        const pages = [
            mockPage({
                sourcePath: "/site/pages/index.liquid",
                content: `<nav><a href="/de/ueber-uns/">Über uns</a><a href="/{{ lang }}/about/">About</a></nav>`,
            }),
        ];
        const config = mockConfig({ warnDirectLinks: true });
        const warnings = await validate(config, pages, { en: {}, de: {} });
        const directWarnings = warnings.filter((w) => w.type === "direct-link");

        expect(directWarnings.length).toBe(2);
        expect(directWarnings[0].message).toContain("Direct internal link");
    });

    it("should crawl rendered HTML and detect dead internal links", async () => {
        const pages = [
            mockPage({
                identifier: "home",
                canonicalSlug: "",
                slugs: { en: "", de: "" },
                outputPaths: { en: "en/index.html", de: "de/index.html" },
            }),
            mockPage({
                identifier: "about",
                canonicalSlug: "about",
                slugs: { en: "about", de: "ueber-uns" },
                outputPaths: { en: "en/about/index.html", de: "de/ueber-uns/index.html" },
            }),
        ];
        const config = mockConfig();
        const registry = createPageRegistry(pages, config.languages);

        // Write rendered HTML to fixture dist
        await mkdir(join(FIXTURE_ROOT, "dist/en"), { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "dist/de"), { recursive: true });

        // en/index.html links to valid /en/about/ and dead /en/nonexistent/
        await writeFile(
            join(FIXTURE_ROOT, "dist/en/index.html"),
            `<html><body><a href="/en/about/">About</a><a href="/en/nonexistent/">Dead</a></body></html>`
        );
        await writeFile(
            join(FIXTURE_ROOT, "dist/de/index.html"),
            `<html><body><a href="/de/ueber-uns/">Ueber</a></body></html>`
        );

        const warnings = await validateRenderedLinks(config, pages, registry);
        const brokenLinks = warnings.filter((w) => w.type === "broken-link");

        expect(brokenLinks.length).toBe(1);
        expect(brokenLinks[0].message).toContain("Dead internal link 'href=\"/en/nonexistent/\"'");
    });

    it("should detect broken #anchor fragments on valid internal pages", async () => {
        const pages = [
            mockPage({
                identifier: "about",
                canonicalSlug: "about",
                slugs: { en: "about", de: "ueber-uns" },
                outputPaths: { en: "en/about/index.html", de: "de/ueber-uns/index.html" },
            }),
        ];
        const config = mockConfig({ checkAnchors: true });
        const registry = createPageRegistry(pages, config.languages);

        await mkdir(join(FIXTURE_ROOT, "dist/en/about"), { recursive: true });
        await mkdir(join(FIXTURE_ROOT, "dist/de/ueber-uns"), { recursive: true });

        // about/index.html links to #missing-section
        await writeFile(
            join(FIXTURE_ROOT, "dist/en/about/index.html"),
            `<html><body><h1 id="intro">Intro</h1><a href="/en/about/#missing-section">Jump</a></body></html>`
        );
        await writeFile(
            join(FIXTURE_ROOT, "dist/de/ueber-uns/index.html"),
            `<html><body><h1>De</h1></body></html>`
        );

        const warnings = await validateRenderedLinks(config, pages, registry);
        const anchorWarnings = warnings.filter((w) => w.type === "broken-anchor");

        expect(anchorWarnings.length).toBe(1);
        expect(anchorWarnings[0].message).toContain("Broken anchor '#missing-section'");
    });

    it("should respect ignoreRoutes for both direct link warnings and link crawling", async () => {
        const pages = [
            mockPage({
                identifier: "pricing",
                canonicalSlug: "pricing",
                slugs: { en: "pricing", de: "preise" },
                content: '<a href="/hub/register">Register</a><a href="/de/contact/">Contact</a>',
                outputPaths: { en: "en/pricing/index.html", de: "de/preise/index.html" },
            }),
        ];
        const config = mockConfig({
            ignoreRoutes: ["/hub/*"],
        });
        const registry = createPageRegistry(pages, config.languages);

        const preWarnings = await validate(config, pages, {}, registry);
        const directWarnings = preWarnings.filter((w) => w.type === "direct-link");
        // /de/contact/ should be warned, but /hub/register should NOT be warned
        expect(directWarnings.length).toBe(1);
        expect(directWarnings[0].message).toContain("/de/contact/");
        expect(directWarnings.some((w) => w.message.includes("/hub/register"))).toBe(false);

        await mkdir(join(FIXTURE_ROOT, "dist/en/pricing"), { recursive: true });
        await writeFile(
            join(FIXTURE_ROOT, "dist/en/pricing/index.html"),
            '<html><body><a href="/hub/register">Register</a></body></html>'
        );

        const postWarnings = await validateRenderedLinks(config, pages, registry);
        const deadLinks = postWarnings.filter((w) => w.type === "broken-link");
        expect(deadLinks.length).toBe(0);
    });

    it("should execute plugin validation hooks and collect custom warnings", async () => {
        const pages = [mockPage({ identifier: "plugin-test" })];
        const pluginWarning = {
            type: "unoptimized-image" as const,
            message: "Raw <img> tag detected",
            file: "src/pages/test.liquid",
        };
        const config = mockConfig({
            plugins: [
                {
                    name: "test-plugin",
                    validate: async () => [pluginWarning],
                },
            ],
        });

        const warnings = await validate(config, pages, {});
        expect(warnings).toContainEqual(pluginWarning);
    });
});
