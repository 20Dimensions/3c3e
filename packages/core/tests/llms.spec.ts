import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build as viteBuild, createServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { build } from "../src/build/index.js";
import type { StaticSiteConfig } from "../src/types.js";
import { liquidSitePlugin } from "../src/vite/plugin.js";

const template = "src/liquid/llms.txt.liquid";
const intro = "# {{ globals.name }}\n\n> Studio für Webdesign.\n\n";
const config: StaticSiteConfig = {
    domain: "https://example.com/",
    defaultLanguage: "en",
    globals: { name: "Studio" },
    llms: { template, include: ["services", 42, "services"] },
};

let root: string;
async function put(file: string, value: string | object) {
    const path = join(root, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, typeof value === "string" ? value : JSON.stringify(value));
    return path;
}
const read = (file: string) => readFile(join(root, file), "utf-8");
const run = (options = config, changedFile?: string) => build({ root, config: options, changedFile, silent: true });
const bundle = (options = config, publicDir?: string | false) => viteBuild({
    root, configFile: false, publicDir, logLevel: "silent", plugins: [liquidSitePlugin(options)],
    build: { outDir: "dist", emptyOutDir: true },
});

beforeEach(async () => {
    root = await mkdtemp(join(await realpath(tmpdir()), "3c3e-llms-"));
    await put(template, intro + "{{ llms.sections }}\n");
    await put("src/liquid/layouts/default.liquid", [
        '<!doctype html><html><head><title>{{ i18n.meta.title }}</title>',
        '<link rel="canonical" href="{{ canonicalUrl }}">',
        '<link rel="alternate" hreflang="x-default" href="{{ xDefaultUrl }}">',
        '</head><body>{% block content %}{% endblock %}</body></html>',
    ].join(""));
    await put("src/liquid/locales/en.json", { meta: { title: "Studio" } });
    await put("src/liquid/locales/de.json", { meta: { title: "Atelier", description: "Globaler Text." } });
    await put("src/liquid/pages/index.liquid", "---\nidentifier: 42\n---\n<h1>Home</h1>");
    await put("src/liquid/pages/work/index.liquid", [
        "---", "identifier: services", "aliases: [old]", "slug: { en: services, de: alt }", "---", "<h1>Work</h1>",
    ].join("\n"));
    await put("src/liquid/pages/work/en.json", {
        meta: { title: "Services [2026]", description: "Long version" },
        llms: { description: "Apps\n  and shops." },
    });
    await put("src/liquid/pages/work/de.json", {
        slug: "leistungen", meta: { title: "Unsere Leistungen" }, llms: { title: "Leistungen" },
    });
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

describe("curated llms.txt", () => {
    it("renders a single standalone template with ordered unique links, overrides and merged metadata", async () => {
        const result = await run();
        expect(result.filesWritten).toBe(4);
        expect(await read("dist/llms.txt")).toBe([
            "# Studio", "", "> Studio für Webdesign.", "",
            "## English", "",
            "- [Services \\[2026\\]](https://example.com/en/services/): Apps and shops.",
            "- [Studio](https://example.com/en/)", "",
            "## Deutsch", "",
            "- [Leistungen](https://example.com/de/leistungen/): Globaler Text.",
            "- [Atelier](https://example.com/de/): Globaler Text.", "",
        ].join("\n"));
        expect(await read("dist/de/leistungen/index.html")).toContain("<title>Unsere Leistungen</title>");
    });

    it("keeps all eligible pages in discovery order and skips private, redirected and 404 routes", async () => {
        for (const [slug, flag] of Object.entries({
            "404": "", "nested/404": "", "hidden": "noindex: true", "draft": "sitemap: false",
            "private": "llms: false", "moved": "redirect: /en/", "old-place": "redirectTo: /de/",
        })) {
            await put("src/liquid/pages/" + slug + ".liquid", "---\n" + flag + "\n---\n<h1>Other</h1>");
        }
        await run({ ...config, llms: { template } });
        const directory = await read("dist/llms.txt");
        expect(directory.match(/^- \[/gm)).toHaveLength(4);
        expect(directory.indexOf("https://example.com/en/)")).toBeLessThan(directory.indexOf("/en/services/"));
        expect(directory).not.toContain("/old/");
        expect(await read("dist/sitemap.xml")).toContain("/en/private/");
        await run({ ...config, llms: { template, include: ["private", "hidden", "404", "draft"] } });
        expect((await read("dist/llms.txt")).trim()).toBe("# Studio\n\n> Studio für Webdesign.");
    });

    it("keeps the introduction and unmodified links across both page and translation edits", async () => {
        await run();
        const page = await put("src/liquid/pages/work/index.liquid",
            "---\nidentifier: services\nslug: offers\n---\n<h1>Offers</h1>");
        expect((await run(config, page)).filesWritten).toBe(2);
        const directory = await read("dist/llms.txt");
        expect(directory).toContain("/en/offers/");
        expect(directory).not.toContain("/en/services/");
        expect(directory).toContain("[Studio](https://example.com/en/)");
        const locale = await put("src/liquid/pages/work/de.json", { slug: "angebote", meta: { title: "Angebote" } });
        await run(config, locale);
        const updated = await read("dist/llms.txt");
        expect(updated).toContain("# Studio\n\n> Studio für Webdesign.");
        expect(updated).toContain("/en/offers/");
        expect(updated).toContain("[Angebote](https://example.com/de/angebote/)");
        expect(updated).not.toContain("/de/leistungen/");
        expect(await read("dist/de/angebote/index.html")).toContain('href="https://example.com/de/angebote/"');
        expect(await read("dist/sitemap.xml")).toContain("<loc>https://example.com/de/angebote/</loc>");
    });

    it.each(["old", "work", "missing"])("rejects non-identifiers with the config index for %s", async id => {
        await expect(run({ ...config, llms: { template, include: [42, id] } }))
            .rejects.toThrow("llms.include[1]: unknown page identifier '" + id + "'");
    });

    it("rejects templates that would be discovered as HTML pages", async () => {
        await expect(run({ ...config, llms: { template: "src/liquid/pages/llms.liquid" } }))
            .rejects.toThrow(/llms\.template outside pagesDir/);
    });

    it("reports missing templates and keeps the source safe from self-overwrites", async () => {
        await expect(run({ ...config, llms: { template: "missing.liquid" } }))
            .rejects.toThrow(/llms\.template.*missing\.liquid/);
        const source = "# Keep this template\n\n{{ llms.sections }}";
        await put("dist/llms.txt", source);
        await expect(run({ ...config, llms: { template: "dist/llms.txt" } }))
            .rejects.toThrow(/llms\.template outside outputDir/);
        expect(await read("dist/llms.txt")).toBe(source);
    });

    it("supports the starter's top-level metadata and an intentionally empty list", async () => {
        await put("src/liquid/locales/en.json", { title: "Home", description: "Welcome." });
        await run({ ...config, llms: { template, include: [42] } });
        expect(await read("dist/llms.txt")).toContain("- [Home](https://example.com/en/): Welcome.");
        await run({ ...config, llms: { template, include: [] } });
        expect((await read("dist/llms.txt")).trim()).toBe("# Studio\n\n> Studio für Webdesign.");
    });

    it("uses frontmatter title/description and rejects templates anywhere inside outputDir", async () => {
        await put(
            "src/liquid/pages/fm-page.liquid",
            "---\nidentifier: fm\ntitle: Frontmatter Title\ndescription: Frontmatter description.\n---\n<h1>FM</h1>"
        );
        await run({ ...config, llms: { template, include: ["fm"] } });
        expect(await read("dist/llms.txt")).toContain(
            "- [Frontmatter Title](https://example.com/en/fm-page/): Frontmatter description."
        );
        await expect(run({ ...config, llms: { template: "dist/nested/llms.liquid" } }))
            .rejects.toThrow(/llms\.template outside outputDir/);
    });

    it("enforces strictLinks for unresolved page_url references inside llms.template", async () => {
        await put(template, "# Site\n\n{{ 'does-not-exist' | page_url }}\n");
        await expect(run({ ...config, strictLinks: true, llms: { template } }))
            .rejects.toThrow(/strictLinks/);
    });
});

describe("llms.txt in Vite", () => {
    it("emits the same file after output cleanup or with a separate intermediate directory", async () => {
        await run();
        const expected = await read("dist/llms.txt");
        await bundle();
        expect(await read("dist/llms.txt")).toBe(expected);
        await bundle({ ...config, outputDir: "intermediate" });
        expect(await read("dist/llms.txt")).toBe(expected);
        expect(await read("intermediate/llms.txt")).toBe(expected);
        await expect(read("dist/intermediate/llms.txt")).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("keeps static files when disabled and rejects collisions when enabled", async () => {
        const manual = "# Maintained by hand\n";
        await put("public/llms.txt", manual);
        await put("dist/llms.txt", "old generated text");
        await run({ ...config, llms: undefined });
        expect(await read("dist/llms.txt")).toBe("old generated text");
        await bundle({ ...config, llms: false });
        expect(await read("dist/llms.txt")).toBe(manual);
        await expect(run()).rejects.toThrow(/public\/llms.txt.*llms.template.*llms: false/);
        expect(await read("public/llms.txt")).toBe(manual);
        await put("static/llms.txt", manual);
        await expect(bundle(config, "static")).rejects.toThrow(/static\/llms.txt/);
        await bundle(config, false);
        expect(await read("dist/llms.txt")).toContain("## Deutsch");
    });

    it("serves plain text and refreshes the template and translations in dev", async () => {
        const custom = "content/directory.md";
        const file = await put(custom, "# First\n\n{{ llms.sections }}");
        const server = await createServer({
            root, configFile: false, logLevel: "silent", server: { host: "127.0.0.1", port: 0, hmr: false },
            plugins: [liquidSitePlugin({ ...config, llms: { template: custom } })],
        });
        try {
            await server.listen();
            const url = new URL("/llms.txt?check", server.resolvedUrls!.local[0]);
            const response = await fetch(url);
            expect(response.headers.get("content-type")).toMatch(/text\/plain; charset=utf-8/);
            expect(await response.text()).toBe(await read(".liquid-dev/llms.txt"));
            await writeFile(file, "# Second\n\n{{ llms.sections }}");
            await vi.waitFor(async () => expect(await (await fetch(url)).text()).toContain("# Second"), { timeout: 4000 });
            await put("src/liquid/pages/work/de.json", { slug: "aktuell", meta: { title: "Neu" } });
            await vi.waitFor(async () => {
                const text = await (await fetch(url)).text();
                expect(text).toContain("[Neu](https://example.com/de/aktuell/)");
                expect(text).not.toContain("/de/leistungen/");
                expect(text).toBe(await read(".liquid-dev/llms.txt"));
            }, { timeout: 4000 });
            await rm(join(root, "src/liquid/pages/work/de.json"));
            await vi.waitFor(async () => {
                const text = await (await fetch(url)).text();
                expect(text).toContain("[Atelier](https://example.com/de/alt/)");
                expect(text).not.toContain("/de/aktuell/");
            }, { timeout: 4000 });
        } finally {
            await server.close();
        }
    }, 16000);
});
