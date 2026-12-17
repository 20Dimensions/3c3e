import { resolve } from "path";
import { existsSync } from "fs";
import { createRequire } from "module";
import type { Plugin } from "vite";
import type { StaticSiteConfig } from "../../types.js";

const require = createRequire(import.meta.url);

/**
 * Wrapper for vite-plugin-svg-spritemap that only activates
 * if the package is installed and icons exist.
 * Uses the promise-in-array pattern supported by Vite 3+
 * to avoid returning plugins from the config hook (ignored in Vite 6+).
 */
export function svgIconsWrapperPlugin(options: StaticSiteConfig): Promise<Plugin | Plugin[] | null> | null {
    try {
        require.resolve("vite-plugin-svg-spritemap");
    } catch {
        // vite-plugin-svg-spritemap not installed — skip silently
        return null;
    }

    // Try to guess Vite root from CLI args
    let root = process.cwd();
    const args = process.argv;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === "serve" || args[i] === "build" || args[i] === "dev") {
            if (args[i + 1] && !args[i + 1].startsWith("-")) {
                root = resolve(process.cwd(), args[i + 1]);
            }
            break;
        } else if (args[i] === "--root" && args[i + 1]) {
            root = resolve(process.cwd(), args[i + 1]);
            break;
        }
    }

    const iconsDir = options.iconsDir
        ? resolve(process.cwd(), options.iconsDir)
        : resolve(root, "src/icons");

    return (async () => {
        try {
            // Only activate if icons actually exist
            if (!existsSync(iconsDir)) {
                return null;
            }

            const { svgSpritemap } = await import("vite-plugin-svg-spritemap");
            // Use absolute path normalized for fast-glob
            const pattern = resolve(iconsDir, "*.svg").replace(/\\/g, "/");

            return svgSpritemap({
                pattern,
                symbolId: "sprite-[name]",
                filename: "__spritemap.svg",
                svgo: {
                    plugins: [
                        {
                            name: "removeAttrs",
                            params: {
                                attrs: "svg:(width|height)",
                            },
                        },
                    ],
                },
            });
        } catch {
            return null;
        }
    })();
}
