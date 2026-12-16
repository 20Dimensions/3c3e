import { describe, it, expect } from "vitest";
import { resolve } from "path";
import { loadI18n, collectKeys, findMissingKeys } from "../src/build/i18n.js";

const FIXTURE_LOCALES = resolve(
    __dirname,
    "fixtures/basic-site/src/liquid/locales"
);

describe("loadI18n", () => {
    it("should auto-detect languages from locale files", async () => {
        const data = await loadI18n(FIXTURE_LOCALES);

        expect(Object.keys(data)).toHaveLength(2);
        expect(Object.keys(data).sort()).toEqual(["de", "en"]);
    });

    it("should load translation data correctly", async () => {
        const data = await loadI18n(FIXTURE_LOCALES);

        expect(data.en.meta).toBeDefined();
        expect((data.en.meta as Record<string, string>).title).toBe(
            "Example Site"
        );
        expect((data.de.meta as Record<string, string>).title).toBe(
            "Beispiel-Seite"
        );
    });
});

describe("collectKeys", () => {
    it("should collect all nested keys in dot notation", () => {
        const obj = {
            a: "value",
            b: {
                c: "value",
                d: {
                    e: "value",
                },
            },
        };

        const keys = collectKeys(obj);
        expect(keys).toEqual(new Set(["a", "b.c", "b.d.e"]));
    });
});

describe("findMissingKeys", () => {
    it("should detect missing keys across languages", () => {
        const data = {
            en: { shared: "yes", enOnly: "value" },
            de: { shared: "ja" },
        };

        const missing = findMissingKeys(data);
        expect(missing.get("enOnly")).toEqual(["de"]);
    });

    it("should return empty map when all keys match", () => {
        const data = {
            en: { a: "1", b: "2" },
            de: { a: "1", b: "2" },
        };

        const missing = findMissingKeys(data);
        expect(missing.size).toBe(0);
    });
});
