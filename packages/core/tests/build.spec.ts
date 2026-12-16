import { describe, it, expect, afterEach } from "vitest";
import { resolve } from "path";
import { existsSync, readFileSync, rmSync } from "fs";
import { build } from "../src/build/index.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("build (integration)", () => {
    // Clean up generated files after each test
    afterEach(() => {
        const distDir = resolve(FIXTURE_ROOT, "dist");
        if (existsSync(distDir)) {
            rmSync(distDir, { recursive: true, force: true });
        }
    });

    it("should build all pages for all languages", async () => {
        const result = await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        expect(result.languages).toEqual(["de", "en"]);
        expect(result.pages).toHaveLength(2);
        // 2 pages × 2 languages = 4 files
        expect(result.filesWritten).toBe(4);
    });

    it("should generate HTML files in correct locations", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        expect(existsSync(resolve(FIXTURE_ROOT, "dist/en/index.html"))).toBe(true);
        expect(existsSync(resolve(FIXTURE_ROOT, "dist/de/index.html"))).toBe(true);
        expect(existsSync(resolve(FIXTURE_ROOT, "dist/en/about/index.html"))).toBe(
            true
        );
        expect(existsSync(resolve(FIXTURE_ROOT, "dist/de/about/index.html"))).toBe(
            true
        );
    });

    it("should render translations correctly", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );
        const deIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/de/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain("<h1>Welcome</h1>");
        expect(enIndex).toContain('<html lang="en"');
        expect(deIndex).toContain("<h1>Willkommen</h1>");
        expect(deIndex).toContain('<html lang="de"');
    });

    it("should include hreflang alternate links", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain('hreflang="de"');
        expect(enIndex).toContain("https://example.com/de/");
    });

    it("should include canonical URL", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const enAbout = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/about/index.html"),
            "utf-8"
        );

        expect(enAbout).toContain(
            '<link rel="canonical" href="https://example.com/en/about/">'
        );
    });

    it("should render partials via render tag", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const enIndex = readFileSync(
            resolve(FIXTURE_ROOT, "dist/en/index.html"),
            "utf-8"
        );

        expect(enIndex).toContain("<nav>");
        expect(enIndex).toContain('href="/en/">Home</a>');
        expect(enIndex).toContain('href="/en/about/">About</a>');
    });

    it("should generate sitemap.xml", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const sitemapPath = resolve(FIXTURE_ROOT, "dist/sitemap.xml");
        expect(existsSync(sitemapPath)).toBe(true);

        const sitemap = readFileSync(sitemapPath, "utf-8");
        expect(sitemap).toContain("https://example.com/en/");
        expect(sitemap).toContain("https://example.com/de/");
        expect(sitemap).toContain("https://example.com/en/about/");
        expect(sitemap).toContain("https://example.com/de/about/");
        expect(sitemap).toContain('hreflang="en"');
        expect(sitemap).toContain('hreflang="de"');
    });

    it("should respect frontmatter priority in sitemap", async () => {
        await build({ root: FIXTURE_ROOT, config: TEST_CONFIG });

        const sitemap = readFileSync(
            resolve(FIXTURE_ROOT, "dist/sitemap.xml"),
            "utf-8"
        );

        // About page has priority 0.8
        expect(sitemap).toContain("<priority>0.8</priority>");
        // Index page has default priority 0.5
        expect(sitemap).toContain("<priority>0.5</priority>");
    });
});
