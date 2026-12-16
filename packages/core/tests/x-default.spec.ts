import { describe, it, expect, afterEach } from "vitest";
import { resolve } from "path";
import { existsSync, readFileSync, rmSync } from "fs";
import { generateSitemap } from "../src/build/sitemap.js";
import { loadConfig } from "../src/build/config.js";
import { discoverPages } from "../src/build/discover.js";
import { build } from "../src/build/index.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("x-default and canonical handling", () => {
    afterEach(() => {
        const distDir = resolve(FIXTURE_ROOT, "dist");
        if (existsSync(distDir)) {
            rmSync(distDir, { recursive: true, force: true });
        }
    });

    it("should include x-default in generated sitemap.xml", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        await generateSitemap(config, pages);

        const sitemapPath = resolve(FIXTURE_ROOT, "dist/sitemap.xml");
        expect(existsSync(sitemapPath)).toBe(true);

        const sitemap = readFileSync(sitemapPath, "utf-8");
        // Homepage should point x-default to root domain
        expect(sitemap).toContain('hreflang="x-default" href="https://example.com/"');
        // Subpage (about) should point x-default to default language (en)
        expect(sitemap).toContain('hreflang="x-default" href="https://example.com/en/about/"');
    });

    it("should render x-default in pages when layout references xDefaultUrl", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG, silent: true });

        // Verify built sitemap exists and contains x-default
        const sitemap = readFileSync(resolve(FIXTURE_ROOT, "dist/sitemap.xml"), "utf-8");
        expect(sitemap).toContain('hreflang="x-default" href="https://example.com/"');
        expect(sitemap).toContain('hreflang="x-default" href="https://example.com/en/about/"');

        // Verify HTML page includes x-default tag
        const enIndex = readFileSync(resolve(FIXTURE_ROOT, "dist/en/index.html"), "utf-8");
        expect(enIndex).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/">');
        const enAbout = readFileSync(resolve(FIXTURE_ROOT, "dist/en/about/index.html"), "utf-8");
        expect(enAbout).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/en/about/">');
    });
});
