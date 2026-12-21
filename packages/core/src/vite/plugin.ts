import type { Plugin } from "vite";
import type { StaticSiteConfig, SiteBuilderPlugin } from "../types.js";
import type { BuildContext } from "./types.js";

import { buildTriggerPlugin } from "./plugins/build-trigger.js";
import { postBuildPlugin } from "./plugins/post-build.js";
import { fileWatcherPlugin } from "./plugins/file-watcher.js";
import { serveHtmlPlugin } from "./plugins/serve-html.js";
import { svgIconsPlugin } from "./plugins/svg-icons.js";

/**
 * Vite plugin for the static site builder.
 * Returns an array of plugins that handle:
 * 1. Build trigger — runs the full build on start
 * 2. File watcher — watches .liquid/.json files and triggers rebuild + HMR
 * 3. Auto rollup inputs — discovers output HTML files for Vite's rollup input
 * 4. Root redirect — redirects / to /{defaultLanguage}/
 * 5. Post build — cleans up generated HTML roll-up chunks
 * 6. SVG icons — serves and emits the same spritemap in development and production
 */
export function liquidSitePlugin(options: StaticSiteConfig): Plugin[] {
    // Work on a shallow clone to avoid mutating the caller's options object
    const opts = { ...options };
    const userPlugins = opts.plugins || [];

    // Transfer native LiquidJS plugins from the unified plugins payload
    const extraLiquidPlugins = userPlugins.flatMap((p: SiteBuilderPlugin) => p.liquidPlugins || []);
    opts.liquidPlugins = [...(opts.liquidPlugins || []), ...extraLiquidPlugins];

    // Surface native Vite plugins
    const extraVitePlugins = userPlugins.flatMap((p: SiteBuilderPlugin) => p.vitePlugins || []);

    const ctx: BuildContext = {};

    return [
        ...extraVitePlugins,
        buildTriggerPlugin(opts, ctx),
        postBuildPlugin(ctx),
        fileWatcherPlugin(opts, ctx),
        serveHtmlPlugin(ctx),
        svgIconsPlugin(opts),
    ];
}
