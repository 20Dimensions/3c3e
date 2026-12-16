import { describe, it, expect } from "vitest";
import { resolve } from "path";
import { validate } from "../src/build/validate.js";
import { loadConfig } from "../src/build/config.js";
import { discoverPages } from "../src/build/discover.js";
import type { I18nData, PageDescriptor } from "../src/types.js";

const FIXTURE_ROOT = resolve(__dirname, "fixtures/basic-site");
const TEST_CONFIG = { domain: "https://example.com", defaultLanguage: "en" };

describe("validate", () => {
    it("should return no warnings for a valid site", async () => {
        const { config, i18nData } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);
        const warnings = await validate(config, pages, i18nData);

        expect(warnings).toEqual([]);
    });

    it("should warn about missing translation keys", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);
        const pages = await discoverPages(config);

        // Create i18n data where 'de' is missing a key
        const i18nData: I18nData = {
            en: { shared: "yes", enOnly: "value" },
            de: { shared: "ja" },
        };

        const warnings = await validate(config, pages, i18nData);
        const translationWarnings = warnings.filter(
            (w) => w.type === "missing-translation"
        );

        expect(translationWarnings.length).toBeGreaterThan(0);
        const missingEnOnly = translationWarnings.find((w) =>
            w.message.includes("enOnly")
        );
        expect(missingEnOnly).toBeDefined();
    });

    it("should warn about broken includes", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);

        // Create a page that references a non-existent partial
        const fakePage: PageDescriptor = {
            sourcePath: "/fake/page.liquid",
            slug: "fake",
            outputPattern: "{lang}/fake/index.html",
            frontmatter: { layout: "default", priority: 0.5, noindex: false },
            content: "{% render 'nonexistent-partial' %}",
            pageLocales: {},
        };

        const i18nData: I18nData = { en: {}, de: {} };
        const warnings = await validate(config, [fakePage], i18nData);

        const brokenIncludes = warnings.filter(
            (w) => w.type === "broken-include"
        );
        expect(brokenIncludes.length).toBeGreaterThan(0);
        expect(brokenIncludes[0].message).toContain("nonexistent-partial");
    });

    it("should warn about missing layout files", async () => {
        const { config } = await loadConfig(FIXTURE_ROOT, TEST_CONFIG);

        const fakePage: PageDescriptor = {
            sourcePath: "/fake/page.liquid",
            slug: "fake",
            outputPattern: "{lang}/fake/index.html",
            frontmatter: {
                layout: "nonexistent-layout",
                priority: 0.5,
                noindex: false,
            },
            content: "<p>test</p>",
            pageLocales: {},
        };

        const i18nData: I18nData = { en: {}, de: {} };
        const warnings = await validate(config, [fakePage], i18nData);

        const layoutWarnings = warnings.filter(
            (w) =>
                w.type === "broken-include" &&
                w.message.includes("nonexistent-layout")
        );
        expect(layoutWarnings).toHaveLength(1);
    });
});
