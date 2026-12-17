import { trimTrailingSlashes } from "../utils.js";
import type { PageDescriptor, PageRegistry } from "../types.js";

/**
 * Creates a centralized PageRegistry that indexes all pages, resolves localized links,
 * and detects collisions or duplicate identifiers across pages.
 */
export function createPageRegistry(
    pages: PageDescriptor[],
    languages: string[]
): PageRegistry {
    const lookupMap = new Map<string | number, PageDescriptor>();
    const duplicateExplicitIdentifiers: Array<{ id: string | number; pages: PageDescriptor[] }> = [];

    // Temporary map to track explicit identifiers
    const explicitIdMap = new Map<string | number, PageDescriptor[]>();

    for (const page of pages) {
        // Track explicit frontmatter identifier collisions
        if (page.frontmatter.identifier !== undefined) {
            const rawId = page.frontmatter.identifier;
            const existing = explicitIdMap.get(rawId) || [];
            existing.push(page);
            explicitIdMap.set(rawId, existing);
        }

        // Register primary identifier
        lookupMap.set(page.identifier, page);
        if (typeof page.identifier === "number") {
            lookupMap.set(String(page.identifier), page);
        }

        // Register canonical slug
        if (page.canonicalSlug) {
            lookupMap.set(page.canonicalSlug, page);
        }

        // Register aliases
        if (page.aliases && Array.isArray(page.aliases)) {
            for (const alias of page.aliases) {
                lookupMap.set(alias, page);
                if (typeof alias === "number") {
                    lookupMap.set(String(alias), page);
                }
            }
        }
    }

    // Check for duplicate explicit identifiers
    for (const [id, idPages] of explicitIdMap.entries()) {
        if (idPages.length > 1) {
            duplicateExplicitIdentifiers.push({ id, pages: idPages });
        }
    }

    if (duplicateExplicitIdentifiers.length > 0) {
        const details = duplicateExplicitIdentifiers
            .map(({ id, pages: pList }) => `  - Identifier '${id}' is used in multiple files:\n${pList.map((p) => `      • ${p.sourcePath}`).join("\n")}`)
            .join("\n");
        throw new Error(`Duplicate page identifiers detected:\n${details}`);
    }

    return {
        pages,

        getByIdentifier(id: string | number): PageDescriptor | undefined {
            let direct = lookupMap.get(id);
            if (direct) return direct;

            if (typeof id === "number") {
                return lookupMap.get(String(id));
            }

            if (typeof id === "string") {
                // Try trimming leading/trailing slashes if someone wrote '/about/'
                const trimmed = trimTrailingSlashes(id.replace(/^\/+/, ""));
                if (trimmed !== id) {
                    direct = lookupMap.get(trimmed);
                    if (direct) return direct;
                }
                // Try number if string represents a pure integer
                if (/^\d+$/.test(id)) {
                    direct = lookupMap.get(Number(id));
                    if (direct) return direct;
                }
            }

            return undefined;
        },

        resolveUrl(id: string | number, lang: string, hash?: string): string | undefined {
            let targetId = id;
            let targetHash = hash;

            // Handle inline hash in identifier e.g. "about#team" or "42#contact"
            if (typeof id === "string" && id.includes("#")) {
                const parts = id.split("#");
                targetId = parts[0];
                if (!targetHash) {
                    targetHash = parts.slice(1).join("#");
                }
            }

            const page = this.getByIdentifier(targetId);
            if (!page) {
                return undefined;
            }

            // Fallback: localized slug -> canonicalSlug -> ""
            const localizedSlug = page.slugs[lang] ?? page.canonicalSlug ?? "";
            const basePath = localizedSlug === "" ? `/${lang}/` : `/${lang}/${localizedSlug}/`;

            if (targetHash) {
                const cleanHash = targetHash.startsWith("#") ? targetHash : `#${targetHash}`;
                return `${basePath}${cleanHash}`;
            }

            return basePath;
        },

        getAllRoutes(): Set<string> {
            const routes = new Set<string>();
            for (const lang of languages) {
                for (const page of pages) {
                    const localizedSlug = page.slugs[lang] ?? page.canonicalSlug ?? "";
                    const pathWithSlash = localizedSlug === "" ? `/${lang}/` : `/${lang}/${localizedSlug}/`;
                    routes.add(pathWithSlash);
                    if (pathWithSlash.endsWith("/")) {
                        routes.add(pathWithSlash.slice(0, -1));
                    }
                }
            }
            return routes;
        },

        findCollisions(): Array<{ path: string; pages: PageDescriptor[]; lang: string }> {
            const collisions: Array<{ path: string; pages: PageDescriptor[]; lang: string }> = [];

            for (const lang of languages) {
                const routeMap = new Map<string, PageDescriptor[]>();

                for (const page of pages) {
                    const localizedSlug = page.slugs[lang] ?? page.canonicalSlug ?? "";
                    const path = localizedSlug === "" ? `/${lang}/` : `/${lang}/${localizedSlug}/`;

                    const existing = routeMap.get(path) || [];
                    existing.push(page);
                    routeMap.set(path, existing);
                }

                for (const [path, pageList] of routeMap.entries()) {
                    if (pageList.length > 1) {
                        collisions.push({ path, pages: pageList, lang });
                    }
                }
            }

            return collisions;
        },
    };
}
