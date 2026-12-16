import { describe, it, expect } from "vitest";
import { resolve } from "path";
import { discoverPages } from "../src/build/discover.js";
import { loadConfig } from "../src/build/config.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("discoverPages", () => {
    it("should discover all .liquid pages", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        expect(pages).toHaveLength(2);

        const slugs = pages.map((p) => p.slug).sort();
        expect(slugs).toEqual(["", "about"]);
    });

    it("should derive correct slugs from file paths", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        const indexPage = pages.find((p) => p.slug === "");
        expect(indexPage).toBeDefined();
        expect(indexPage?.outputPattern).toBe("{lang}/index.html");

        const aboutPage = pages.find((p) => p.slug === "about");
        expect(aboutPage).toBeDefined();
        expect(aboutPage?.outputPattern).toBe("{lang}/about/index.html");
    });

    it("should discover colocated page translations", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        const indexPage = pages.find((p) => p.slug === "");
        expect(indexPage?.pageLocales).toBeDefined();
        expect(Object.keys(indexPage!.pageLocales)).toContain("en");
        expect(indexPage!.pageLocales["en"]).toContain("en.json");
    });

    it("should parse frontmatter from pages", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        const aboutPage = pages.find((p) => p.slug === "about");
        expect(aboutPage?.frontmatter.layout).toBe("default");
        expect(aboutPage?.frontmatter.priority).toBe(0.8);
    });

    it("should use default frontmatter when not specified", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        const indexPage = pages.find((p) => p.slug === "");
        expect(indexPage?.frontmatter.layout).toBe("default");
        expect(indexPage?.frontmatter.priority).toBe(0.5);
        expect(indexPage?.frontmatter.noindex).toBe(false);
    });
});
