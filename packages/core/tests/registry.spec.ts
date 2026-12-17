import { describe, it, expect } from "vitest";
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

describe("PageRegistry", () => {
    it("removes repeated outer slashes without changing nested identifiers", () => {
        const page = mockPage({ identifier: "pages/about" });
        const registry = createPageRegistry([page], ["en", "de"]);
        expect(registry.getByIdentifier("///pages/about///")).toBe(page);
    });

    it("should resolve URLs by string identifier", () => {
        const pages = [
            mockPage({
                identifier: "about",
                canonicalSlug: "about",
                slugs: { en: "about", de: "ueber-uns" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl("about", "en")).toBe("/en/about/");
        expect(registry.resolveUrl("about", "de")).toBe("/de/ueber-uns/");
    });

    it("should resolve URLs by numeric identifier", () => {
        const pages = [
            mockPage({
                identifier: 42,
                canonicalSlug: "contact",
                slugs: { en: "contact", de: "kontakt" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl(42, "en")).toBe("/en/contact/");
        expect(registry.resolveUrl("42", "de")).toBe("/de/kontakt/");
    });

    it("should resolve URLs by alias", () => {
        const pages = [
            mockPage({
                identifier: "services",
                canonicalSlug: "services",
                aliases: ["our-services", 105],
                slugs: { en: "services", de: "dienstleistungen" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl("our-services", "en")).toBe("/en/services/");
        expect(registry.resolveUrl(105, "de")).toBe("/de/dienstleistungen/");
        expect(registry.resolveUrl("105", "de")).toBe("/de/dienstleistungen/");
    });

    it("should resolve anchor fragments (inline or explicit)", () => {
        const pages = [
            mockPage({
                identifier: "team",
                canonicalSlug: "team",
                slugs: { en: "team", de: "team" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl("team#leadership", "en")).toBe("/en/team/#leadership");
        expect(registry.resolveUrl("team", "de", "leadership")).toBe("/de/team/#leadership");
        expect(registry.resolveUrl("team", "de", "#leadership")).toBe("/de/team/#leadership");
    });

    it("should resolve index root routes without slug", () => {
        const pages = [
            mockPage({
                identifier: "index",
                canonicalSlug: "",
                slugs: { en: "", de: "" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl("index", "en")).toBe("/en/");
        expect(registry.resolveUrl("index", "de")).toBe("/de/");
    });

    it("should return undefined for non-existent identifiers", () => {
        const pages = [
            mockPage({
                identifier: "about",
                canonicalSlug: "about",
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);

        expect(registry.resolveUrl("unknown-page", "en")).toBeUndefined();
    });

    it("should detect duplicate explicit identifiers and throw", () => {
        const pages = [
            mockPage({
                sourcePath: "/site/pages/a.liquid",
                identifier: "duplicate-id",
                frontmatter: { layout: "default", priority: 0.5, identifier: "duplicate-id" },
            }),
            mockPage({
                sourcePath: "/site/pages/b.liquid",
                identifier: "duplicate-id",
                frontmatter: { layout: "default", priority: 0.5, identifier: "duplicate-id" },
            }),
        ];

        expect(() => createPageRegistry(pages, ["en", "de"])).toThrow(
            /Duplicate page identifiers detected/
        );
    });

    it("should detect route collisions in findCollisions", () => {
        const pages = [
            mockPage({
                sourcePath: "/site/pages/page1.liquid",
                identifier: "p1",
                slugs: { en: "same-url", de: "de1" },
            }),
            mockPage({
                sourcePath: "/site/pages/page2.liquid",
                identifier: "p2",
                slugs: { en: "same-url", de: "de2" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);
        const collisions = registry.findCollisions();

        expect(collisions.length).toBe(1);
        expect(collisions[0].lang).toBe("en");
        expect(collisions[0].path).toBe("/en/same-url/");
        expect(collisions[0].pages.length).toBe(2);
    });

    it("should return all generated routes in getAllRoutes", () => {
        const pages = [
            mockPage({
                identifier: "home",
                canonicalSlug: "",
                slugs: { en: "", de: "" },
            }),
            mockPage({
                identifier: "about",
                canonicalSlug: "about",
                slugs: { en: "about", de: "ueber-uns" },
            }),
        ];
        const registry = createPageRegistry(pages, ["en", "de"]);
        const routes = registry.getAllRoutes();

        expect(routes.has("/en/")).toBe(true);
        expect(routes.has("/de/")).toBe(true);
        expect(routes.has("/en/about/")).toBe(true);
        expect(routes.has("/de/ueber-uns/")).toBe(true);
    });
});
