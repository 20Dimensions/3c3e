import { describe, it, expect } from "vitest";
import { getLiquidEngine } from "../src/build/engine.js";
import { createPageRegistry } from "../src/build/registry.js";
import type { PageDescriptor } from "../src/types.js";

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

describe("page_url filter and tag", () => {
    const pages = [
        mockPage({
            identifier: "about",
            canonicalSlug: "about",
            slugs: { en: "about", de: "ueber-uns" },
        }),
        mockPage({
            identifier: 42,
            canonicalSlug: "pricing",
            slugs: { en: "pricing", de: "preise" },
        }),
        mockPage({
            identifier: "index",
            canonicalSlug: "",
            slugs: { en: "", de: "" },
        }),
    ];

    const registry = createPageRegistry(pages, ["en", "de"]);
    const engine = getLiquidEngine("/dummy/layouts", "/dummy/components");

    it("should render localized URL using filter with string identifier", async () => {
        const tpl = `<a href="{{ 'about' | page_url }}">About</a>`;
        const htmlEn = await engine.parseAndRender(tpl, {
            lang: "en",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });
        const htmlDe = await engine.parseAndRender(tpl, {
            lang: "de",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });

        expect(htmlEn).toBe(`<a href="/en/about/">About</a>`);
        expect(htmlDe).toBe(`<a href="/de/ueber-uns/">About</a>`);
    });

    it("should render localized URL using filter with numeric identifier", async () => {
        const tpl = `<a href="{{ 42 | page_url }}">Pricing</a>`;
        const htmlDe = await engine.parseAndRender(tpl, {
            lang: "de",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });

        expect(htmlDe).toBe(`<a href="/de/preise/">Pricing</a>`);
    });

    it("should render localized URL using page_url tag", async () => {
        const tpl = `<a href="{% page_url 'about' %}">About</a>`;
        const htmlDe = await engine.parseAndRender(tpl, {
            lang: "de",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });

        expect(htmlDe).toBe(`<a href="/de/ueber-uns/">About</a>`);
    });

    it("should resolve anchor fragments in filter", async () => {
        const tpl = `<a href="{{ 'about#team' | page_url }}">Our Team</a>`;
        const htmlDe = await engine.parseAndRender(tpl, {
            lang: "de",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });

        expect(htmlDe).toBe(`<a href="/de/ueber-uns/#team">Our Team</a>`);
    });

    it("should allow linking to a specific other language", async () => {
        const tpl = `<a href="{{ 'about' | page_url: 'en' }}">English version</a>`;
        const htmlDe = await engine.parseAndRender(tpl, {
            lang: "de",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
        });

        expect(htmlDe).toBe(`<a href="/en/about/">English version</a>`);
    });

    it("should return broken-link fallback and record broken reference", async () => {
        const brokenRefs: Array<{ target: string | number; sourceFile?: string }> = [];
        const tpl = `<a href="{{ 'missing-page' | page_url }}">Missing</a>`;

        const html = await engine.parseAndRender(tpl, {
            lang: "en",
            allLangs: ["en", "de"],
            _pageRegistry: registry,
            _brokenPageRefs: brokenRefs,
            _currentSourcePath: "/pages/index.liquid",
        });

        expect(html).toBe(`<a href="#broken-link-missing-page">Missing</a>`);
        expect(brokenRefs.length).toBe(1);
        expect(brokenRefs[0].target).toBe("missing-page");
        expect(brokenRefs[0].sourceFile).toBe("/pages/index.liquid");
    });
});
