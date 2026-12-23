import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import type { Plugin } from "vite";
import type { StaticSiteConfig } from "../../types.js";

const filename = "__spritemap.svg";
const svgNS = "http://www.w3.org/2000/svg";

const PRESENTATION_ATTRS = [
    "fill",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "fill-rule",
    "clip-rule",
    "opacity",
] as const;

function symbol(name: string, source: string): string {
    const doc = new DOMParser({
        onError(_level, message) { throw new Error(`${name}.svg: ${message}`); },
    }).parseFromString(source, "image/svg+xml");
    const svg = doc.documentElement;
    if (!svg || svg.localName !== "svg") throw new Error(`Expected an SVG in ${name}.svg`);

    const id = "sprite-" + name;
    const result = doc.createElementNS(svgNS, "symbol");
    result.setAttribute("id", id);
    const width = Number(svg.getAttribute("width"));
    const height = Number(svg.getAttribute("height"));
    const viewBox = svg.getAttribute("viewBox") || (width && height ? `0 0 ${width} ${height}` : "");
    if (viewBox) result.setAttribute("viewBox", viewBox);
    for (const attr of PRESENTATION_ATTRS) {
        const value = svg.getAttribute(attr);
        if (value) result.setAttribute(attr, value);
    }

    // Keep references to gradients, masks and clip paths local to each symbol.
    for (const element of Array.from(svg.getElementsByTagName("*"))) {
        for (const attr of Array.from(element.attributes)) {
            if (attr.name === "id") {
                attr.value = id + "-" + attr.value;
            } else if (attr.localName === "href" && attr.value.startsWith("#")) {
                attr.value = "#" + id + "-" + attr.value.slice(1);
            } else if (attr.value.includes("url(")) {
                attr.value = attr.value.replace(/url\(\s*(['"]?)#([^)'"]+)\1\s*\)/g, `url(#${id}-$2)`);
            }
        }
    }
    while (svg.firstChild) result.appendChild(svg.firstChild);
    return new XMLSerializer().serializeToString(result);
}

export async function buildSprite(directory: string): Promise<string | undefined> {
    if (!existsSync(directory)) return;
    const files = (await readdir(directory)).filter(file => /^[a-zA-Z0-9_-]+\.svg$/.test(file)).sort();
    if (!files.length) return;
    const symbols = await Promise.all(files.map(async file =>
        symbol(file.slice(0, -4), await readFile(join(directory, file), "utf8"))
    ));
    return `<svg xmlns="${svgNS}">${symbols.join("")}</svg>`;
}

export function svgIconsPlugin(options: StaticSiteConfig): Plugin {
    let directory: string;
    return {
        name: "3c3e:svg-spritemap",
        configResolved(config) {
            directory = resolve(config.root, options.iconsDir ?? "src/icons");
        },
        async generateBundle() {
            const source = await buildSprite(directory);
            if (source) this.emitFile({ type: "asset", fileName: filename, source });
        },
        configureServer(server) {
            server.watcher.add(directory);
            server.watcher.on("all", (event, file) => {
                if (dirname(resolve(file)) === directory && file.endsWith(".svg")
                    && ["add", "change", "unlink"].includes(event)) {
                    server.ws.send({ type: "full-reload" });
                }
            });
            server.middlewares.use(async (req, res, next) => {
                if (req.url?.split("?")[0] !== "/" + filename) return next();
                try {
                    const source = await buildSprite(directory);
                    if (!source) return next();
                    res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
                    res.end(source);
                } catch (error) {
                    next(error);
                }
            });
        },
    };
}
