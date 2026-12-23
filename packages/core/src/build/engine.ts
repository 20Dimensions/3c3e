import { Liquid, type TagToken, type Context } from "liquidjs";
import type { FilterImpl } from "liquidjs/dist/template/filter-impl-options.js";
import type { PageRegistry } from "../types.js";
import { liquidIconTagPlugin } from "./tags/icon.js";

/**
 * Assign a stable unique ID to each plugin reference so distinct closures
 * (for example, fresh ImageStore/PodcastStore bindings on Vite config reload)
 * never collide on an anonymous cache key.
 */
const pluginIdMap = new WeakMap<object, number>();
let nextPluginId = 1;
const MAX_LIQUID_CACHE_SIZE = 32;

function getPluginCacheId(plugin: Parameters<Liquid["plugin"]>[0]): string {
    if (plugin !== null && (typeof plugin === "function" || typeof plugin === "object")) {
        let id = pluginIdMap.get(plugin);
        if (id === undefined) {
            id = nextPluginId++;
            pluginIdMap.set(plugin, id);
        }
        return `ref:${id}`;
    }
    return String(plugin);
}

/**
 * Cached Liquid engine instances keyed by root directories and plugin identities.
 * Avoids re-instantiation during dev watch mode rebuilds.
 */
const liquidCache = new Map<string, Liquid>();

export function getLiquidEngine(
    layoutsDir: string,
    componentsDir: string,
    plugins: Parameters<Liquid["plugin"]>[0][] = []
): Liquid {
    const pluginIds = plugins.map(getPluginCacheId).join(",");
    const key = `${layoutsDir}:${componentsDir}:${pluginIds}`;
    let engine = liquidCache.get(key);

    if (!engine) {
        engine = new Liquid({
            root: [layoutsDir, componentsDir],
            extname: ".liquid",
            strictFilters: false,
            strictVariables: false,
        });

        // Register the built-in icon tag plugin
        liquidIconTagPlugin(engine);

        // Register a filter for safely embedding JSON-LD structured data in <script> tags
        engine.registerFilter("json_ld", (val: unknown) => {
            return JSON.stringify(val, null, 2).replace(/<\//g, "<\\/");
        });

        // Register a translation filter 't' that looks up dot-notated keys in the current i18n context
        engine.registerFilter("t", function (this: FilterImpl, key: string) {
            const globals = this.context.getAll() as Record<string, unknown>;
            const i18n = globals.i18n as Record<string, unknown> | undefined;

            if (!i18n || typeof key !== "string") {
                return key;
            }

            // Resolve dot notation (e.g., "error404.title" -> i18n["error404"]["title"])
            const parts = key.split(".");
            let current: unknown = i18n;

            for (const part of parts) {
                if (current === null || current === undefined || typeof current !== "object") {
                    return key; // Fallback to the raw key if not found
                }
                current = (current as Record<string, unknown>)[part];
            }

            if (current === null || current === undefined || typeof current === "object") {
                return key;
            }
            return String(current);
        });

        // Register the 'page_url' filter for resilient slug-driven and identifier-driven internal links
        engine.registerFilter(
            "page_url",
            function (
                this: FilterImpl,
                target: string | number,
                targetLangOrHash?: string,
                explicitHash?: string
            ) {
                const globals = this.context.getAll() as Record<string, unknown>;
                const registry = globals._pageRegistry as PageRegistry | undefined;
                const currentLang = (globals.lang as string) || "en";
                const allLangs = (globals.allLangs as string[] | undefined) || [];

                let targetLang = currentLang;
                let targetHash = explicitHash;

                if (typeof targetLangOrHash === "string") {
                    if (targetLangOrHash.startsWith("#")) {
                        targetHash = targetLangOrHash;
                    } else if (allLangs.includes(targetLangOrHash)) {
                        targetLang = targetLangOrHash;
                    } else if (!targetHash) {
                        targetHash = targetLangOrHash;
                    }
                }

                if (!registry) {
                    return typeof target === "string" ? target : String(target);
                }

                const resolved = registry.resolveUrl(target, targetLang, targetHash);
                if (!resolved) {
                    const brokenCollector = globals._brokenPageRefs as
                        | Array<{ target: string | number; sourceFile?: string }>
                        | undefined;
                    if (brokenCollector) {
                        brokenCollector.push({
                            target,
                            sourceFile: globals._currentSourcePath as string | undefined,
                        });
                    }
                    return `#broken-link-${target}`;
                }

                return resolved;
            }
        );

        // Register the 'page_url' tag: {% page_url 'about' %} or {% page_url 42 %}
        engine.registerTag("page_url", {
            parse: function (tagToken: TagToken) {
                this.args = tagToken.args;
            },
            render: async function (scope: Context) {
                const globals = scope.getAll() as Record<string, unknown>;
                const registry = globals._pageRegistry as PageRegistry | undefined;
                const currentLang = (globals.lang as string) || "en";

                const evaluated = await this.liquid.evalValue(this.args, scope);
                let target = evaluated;
                const targetLang = currentLang;
                let targetHash: string | undefined;

                if (typeof evaluated === "string" && evaluated.includes("#")) {
                    const parts = evaluated.split("#");
                    target = parts[0];
                    targetHash = parts.slice(1).join("#");
                }

                if (!registry) {
                    return String(target);
                }

                const resolved = registry.resolveUrl(target, targetLang, targetHash);
                if (!resolved) {
                    const brokenCollector = globals._brokenPageRefs as
                        | Array<{ target: string | number; sourceFile?: string }>
                        | undefined;
                    if (brokenCollector) {
                        brokenCollector.push({
                            target,
                            sourceFile: globals._currentSourcePath as string | undefined,
                        });
                    }
                    return `#broken-link-${target}`;
                }

                return resolved;
            },
        });

        for (const plugin of plugins) {
            engine.plugin(plugin);
        }

        if (liquidCache.size >= MAX_LIQUID_CACHE_SIZE) {
            liquidCache.clear();
        }
        liquidCache.set(key, engine);
    }
    return engine;
}
