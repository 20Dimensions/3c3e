import { describe, it, expect, afterEach } from "vitest";
import { resolve } from "path";
import { existsSync, readFileSync, rmSync } from "fs";
import { generateSitemap } from "../src/build/sitemap.js";
import { loadConfig } from "../src/build/config.js";
import { discoverPages } from "../src/build/discover.js";
import type { PageDescriptor } from "../src/types.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("generateSitemap", () => {
    afterEach(() => {
        const sitemapPath = resolve(FIXTURE_ROOT, "dist/sitemap.xml");
        if (existsSync(sitemapPath)) {
            rmSync(sitemapPath);
        }
    });

    it("should generate a valid sitemap.xml", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        await generateSitemap(config, pages);

        const sitemapPath = resolve(FIXTURE_ROOT, "dist/sitemap.xml");
        expect(existsSync(sitemapPath)).toBe(true);

        const sitemap = readFileSync(sitemapPath, "utf-8");
        expect(sitemap).toContain('<?xml version="1.0"');
        expect(sitemap).toContain("<urlset");
        expect(sitemap).toContain("https://example.com/en/");
        expect(sitemap).toContain("https://example.com/de/");
    });

    it("should exclude noindex pages from sitemap", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);

        const noindexPage: PageDescriptor = {
            sourcePath: resolve(FIXTURE_ROOT, "src/pages/index.liquid"),
            slug: "hidden",
            outputPattern: "{lang}/hidden/index.html",
            frontmatter: { layout: "default", priority: 0.5, noindex: true },
            content: "<p>hidden</p>",
            pageLocales: {},
        };

        const visiblePage: PageDescriptor = {
            sourcePath: resolve(FIXTURE_ROOT, "src/pages/about.liquid"),
            slug: "visible",
            outputPattern: "{lang}/visible/index.html",
            frontmatter: { layout: "default", priority: 0.8, noindex: false },
            content: "<p>visible</p>",
            pageLocales: {},
        };

        await generateSitemap(config, [noindexPage, visiblePage]);

        const sitemap = readFileSync(
            resolve(FIXTURE_ROOT, "dist/sitemap.xml"),
            "utf-8"
        );

        expect(sitemap).not.toContain("/hidden/");
        expect(sitemap).toContain("/visible/");
    });

    it("should include hreflang alternate links", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        await generateSitemap(config, pages);

        const sitemap = readFileSync(
            resolve(FIXTURE_ROOT, "dist/sitemap.xml"),
            "utf-8"
        );

        expect(sitemap).toContain('hreflang="en"');
        expect(sitemap).toContain('hreflang="de"');
        expect(sitemap).toContain("xhtml:link");
    });

    it("should respect frontmatter priority", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        await generateSitemap(config, pages);

        const sitemap = readFileSync(
            resolve(FIXTURE_ROOT, "dist/sitemap.xml"),
            "utf-8"
        );

        // About page has priority 0.8, index has default 0.5
        expect(sitemap).toContain("<priority>0.8</priority>");
        expect(sitemap).toContain("<priority>0.5</priority>");
    });
});
