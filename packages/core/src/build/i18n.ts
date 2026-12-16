import { resolve, basename } from "path";
import fg from "fast-glob";
import { readFile, stat } from "fs/promises";
import type { I18nData, TranslationData } from "../types.js";

/** Maximum allowed locale file size (5 MB) */
const MAX_LOCALE_FILE_SIZE = 5 * 1024 * 1024;

/**
 * Auto-detect and load all locale JSON files from the locales directory.
 * Language codes are derived from filenames (e.g. en.json → 'en').
 */
export async function loadI18n(localesDir: string): Promise<I18nData> {
    const pattern = resolve(localesDir, "*.json").replace(/\\/g, "/");
    const files = await fg(pattern, { onlyFiles: true, absolute: true });

    const data: I18nData = {};

    for (const file of files.sort()) {
        const lang = basename(file, ".json");

        const fileStat = await stat(file);
        if (fileStat.size > MAX_LOCALE_FILE_SIZE) {
            throw new Error(
                `Locale file ${file} exceeds maximum allowed size of ${MAX_LOCALE_FILE_SIZE} bytes (${fileStat.size} bytes).`
            );
        }

        const content = await readFile(file, "utf-8");

        try {
            data[lang] = JSON.parse(content) as TranslationData;
        } catch {
            throw new Error(`Failed to parse locale file: ${file}`);
        }
    }

    return data;
}

/**
 * Collect all translation keys from a translation object (deep, dot-notation).
 * Used for cross-language validation.
 */
export function collectKeys(
    obj: TranslationData,
    prefix = ""
): Set<string> {
    const keys = new Set<string>();

    for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${key}` : key;

        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            for (const nested of collectKeys(
                value as TranslationData,
                fullKey
            )) {
                keys.add(nested);
            }
        } else {
            keys.add(fullKey);
        }
    }

    return keys;
}

/**
 * Find translation keys that exist in some languages but not others.
 * Returns a map of { missingKey → languages that lack it }.
 */
export function findMissingKeys(
    i18nData: I18nData
): Map<string, string[]> {
    const languages = Object.keys(i18nData);
    const allKeysByLang = new Map<string, Set<string>>();

    for (const lang of languages) {
        allKeysByLang.set(lang, collectKeys(i18nData[lang]));
    }

    // Union of all keys across all languages
    const allKeys = new Set<string>();
    for (const keys of allKeysByLang.values()) {
        for (const key of keys) {
            allKeys.add(key);
        }
    }

    const missing = new Map<string, string[]>();

    for (const key of allKeys) {
        const missingIn: string[] = [];
        for (const lang of languages) {
            if (!allKeysByLang.get(lang)?.has(key)) {
                missingIn.push(lang);
            }
        }
        if (missingIn.length > 0) {
            missing.set(key, missingIn);
        }
    }

    return missing;
}
