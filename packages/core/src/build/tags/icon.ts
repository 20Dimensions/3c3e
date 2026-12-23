import type { Liquid, TagToken, Context } from "liquidjs";
import { escapeHtml } from "../../utils.js";

/** Icon names must match this pattern to prevent spritesheet injection */
const SAFE_ICON_NAME = /^[a-zA-Z0-9_-]+$/;

/**
 * LiquidJS plugin that registers the {% icon %} tag.
 * Automatically handles SVG spritemap references and accessibility defaults.
 */
export function liquidIconTagPlugin(engine: Liquid) {
    engine.registerTag("icon", {
        parse: function (tagToken: TagToken) {
            this.args = tagToken.args;
        },
        render: async function (scope: Context) {
            // TODO: Naive comma splitting might fail if an expression contains a comma. Consider using Tokenizer for advanced attribute parsing later.
            const parts = (this.args as string).split(",");
            // Support expressions by evaluating the first part
            const name = String(await this.liquid.evalValue(parts[0].trim(), scope));

            // Validate icon name to prevent spritesheet injection
            if (!SAFE_ICON_NAME.test(name)) {
                throw new Error(`Invalid icon name '${name}'. Icon names may only contain letters, numbers, hyphens, and underscores.`);
            }

            let attrs = "";
            let className = "icon";
            let hasAriaHidden = false;
            let hasAriaLabel = false;
            let hasRole = false;
            let titleText: string | undefined;

            for (let i = 1; i < parts.length; i++) {
                const colonIdx = parts[i].indexOf(":");
                if (colonIdx !== -1) {
                    const key = parts[i].slice(0, colonIdx).trim();
                    const rawVal = await this.liquid.evalValue(parts[i].slice(colonIdx + 1).trim(), scope);
                    const strVal = String(rawVal);

                    if (key === "class") {
                        className += ` ${strVal}`;
                    } else if (key === "title") {
                        titleText = escapeHtml(strVal);
                    } else {
                        attrs += ` ${escapeHtml(key)}="${escapeHtml(strVal)}"`;
                    }

                    if (key === "aria-hidden") hasAriaHidden = true;
                    if (key === "aria-label" || key === "aria-labelledby") hasAriaLabel = true;
                    if (key === "role") hasRole = true;
                }
            }

            // Accessibility: expose titled icons as labelled images with a child <title>,
            // otherwise hide decorative icons from screen readers unless explicitly overridden.
            if (titleText) {
                if (!hasRole) attrs += ` role="img"`;
                if (!hasAriaLabel) attrs += ` aria-label="${titleText}"`;
            } else if (!hasAriaHidden && !hasAriaLabel) {
                attrs += ` aria-hidden="true"`;
            }

            const titleEl = titleText ? `<title>${titleText}</title>` : "";
            return `<svg class="${escapeHtml(className)}"${attrs}>${titleEl}<use xlink:href="/__spritemap.svg#sprite-${name}"></use></svg>`;
        }
    });
}
