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
            let hasTitle = false;

            for (let i = 1; i < parts.length; i++) {
                const pair = parts[i].split(":");
                if (pair.length === 2) {
                    const key = pair[0].trim();
                    const rawVal = await this.liquid.evalValue(pair[1].trim(), scope);
                    const val = escapeHtml(String(rawVal));

                    if (key === "class") {
                        className += ` ${val}`;
                    } else {
                        attrs += ` ${escapeHtml(key)}="${val}"`;
                    }

                    if (key === "aria-hidden") hasAriaHidden = true;
                    if (key === "title") hasTitle = true;
                }
            }


            // Accessibility: hide the icon from screen readers if no title is provided and aria-hidden is not explicitly set
            if (!hasAriaHidden && !hasTitle) {
                attrs += ` aria-hidden="true"`;
            }

            return `<svg class="${escapeHtml(className)}"${attrs}><use xlink:href="/__spritemap.svg#sprite-${name}"></use></svg>`;
        }
    });
}
