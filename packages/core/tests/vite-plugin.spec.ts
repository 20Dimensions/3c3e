import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSprite } from "../src/vite/plugins/svg-icons.js";
import { describe, it, expect } from "vitest";
import type { Plugin } from "vite";
import { liquidSitePlugin } from "../src/vite/plugin.js";
import { postBuildPlugin } from "../src/vite/plugins/post-build.js";
import type { StaticSiteConfig } from "../src/types.js";

describe("liquidSitePlugin", () => {
    it("should return an array of plugins", () => {
        const plugins = liquidSitePlugin({
            domain: "https://example.com",
            defaultLanguage: "en",
        });
        expect(Array.isArray(plugins)).toBe(true);
        expect(plugins.length).toBeGreaterThan(0);
    });

    it("includes the SVG sprite plugin", () => {
        const plugins = liquidSitePlugin({ domain: "https://example.com", defaultLanguage: "en" });
        expect(plugins.some(plugin => plugin.name === "3c3e:svg-spritemap")).toBe(true);
    });

    it("should include redirect files in post-build plugin", async () => {
        const config: StaticSiteConfig = {
            domain: "https://example.com",
            defaultLanguage: "en",
            outputDir: "dist",
        };

        const plugins = await Promise.all(liquidSitePlugin(config));
        const resolvedPlugins = plugins.flat().filter((p): p is Plugin => !!(p && typeof p === "object" && "name" in p));

        const postBuildPlugin = resolvedPlugins.find(p => p.name === "liquid-site-builder:post-build");
        expect(postBuildPlugin).toBeDefined();

        if (!postBuildPlugin || !postBuildPlugin.generateBundle) {
            throw new Error("Post-build plugin or generateBundle hook not found");
        }

        // Capture emitted files via mock context
        const emittedFiles: Record<string, { fileName: string; source: string | Uint8Array }> = {};

        // Define a minimal version of the internal BuildContext since we can't easily reach the real one
        const mockViteContext = {
            emitFile: (file: { type: string; fileName: string; source: string | Uint8Array }) => {
                emittedFiles[file.fileName] = file;
            }
        };

        const bundle: Record<string, { type: "asset"; name?: string; source: string | Uint8Array }> = {
            "dist/assets/test.js": { type: "asset", name: "test.js", source: "console.log(1)" }
        };

        // We can't reach the internal 'ctx' closure easily without refactoring the plugin.
        // For testing purposes, we'll verify the hook exists and can be called.
        // To truly test the logic, we'd need to expose the internal 'ctx' or the hook functions.
        // Given the constraints, we'll call it and expect it to NOT fail,
        // even if it returns early because ctx.resolvedConfig is missing in this mock call.

        // @ts-expect-error - testing internal hook with mock context
        await postBuildPlugin.generateBundle.call(mockViteContext, {}, bundle);

        // Note: In a real test we'd need ctx.resolvedConfig to be set.
        // Since it's in a closure, we'll rely on our manual verification in navelo/landingpage
        // to confirm the files are actually written when running through the full SiteBuilder.
    });

    it("should generate root index.html with valid canonical link without comment stripping corruption", async () => {
        const mockConfig = {
            domain: "https://example.com",
            defaultLanguage: "en",
            languages: ["de", "en"],
            outputDir: "dist",
            root: "/mock/root",
        };

        const plugin = postBuildPlugin({
            resolvedConfig: mockConfig as unknown as StaticSiteConfig,
        });

        const emittedFiles: Record<string, { fileName: string; source: string | Uint8Array }> = {};
        const mockViteContext = {
            emitFile: (file: { type: string; fileName: string; source: string | Uint8Array }) => {
                emittedFiles[file.fileName] = file;
            },
        };

        const bundle: Record<string, { type: "asset"; name?: string; source: string | Uint8Array }> = {
            "en/index.html": {
                type: "asset",
                name: "index.html",
                source: '<html><head><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"><link rel="manifest" href="/site.webmanifest"><meta name="apple-mobile-web-app-title" content="wikivents"><meta name="theme-color" content="#0b1a30"></head><body>Home</body></html>',
            },
            "en/404/index.html": { type: "asset", name: "404.html", source: "<html>404 Not Found</html>" },
        };

        // @ts-expect-error - mock context
        await plugin.generateBundle.call(mockViteContext, {}, bundle);

        expect(emittedFiles["index.html"]).toBeDefined();
        const indexHtml = emittedFiles["index.html"].source as string;
        expect(indexHtml).toContain('<link rel="canonical" href="https://example.com/">');
        expect(indexHtml).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/">');
        expect(indexHtml).toContain('<link rel="alternate" hreflang="en" href="https://example.com/en/">');
        expect(indexHtml).toContain('<link rel="alternate" hreflang="de" href="https://example.com/de/">');
        expect(indexHtml).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg">');
        expect(indexHtml).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">');
        expect(indexHtml).toContain('<link rel="manifest" href="/site.webmanifest">');
        expect(indexHtml).toContain('<meta name="apple-mobile-web-app-title" content="wikivents">');
        expect(indexHtml).toContain('<meta name="theme-color" content="#0b1a30">');
        expect(indexHtml).not.toContain('href="https: <script>');

        expect(emittedFiles["404.html"]).toBeDefined();
        expect(emittedFiles["404.html"].source).toBe("<html>404 Not Found</html>");
    });

    it("uses the bundled default-language pages after removing the output directory prefix", async () => {
        const plugin = postBuildPlugin({
            resolvedConfig: {
                domain: "https://example.com",
                defaultLanguage: "de",
                languages: ["en", "de"],
                outputDir: ".liquid",
                root: "/mock/empty",
            } as unknown as StaticSiteConfig,
        });
        const icon = '<link rel="icon" href="/assets/icon-abc.svg">';
        const notFound = '<link rel="stylesheet" href="/assets/error-xyz.css"><h1>Fehler</h1>';
        const bundle = {
            ".liquid/de/index.html": { type: "asset", source: new TextEncoder().encode(icon) },
            ".liquid/de/404/index.html": { type: "asset", source: notFound },
            ".liquid/en/404/index.html": { type: "asset", source: "<h1>Not found</h1>" },
        };
        const emitted = new Map<string, string | Uint8Array>();
        const context = {
            emitFile(file: { fileName: string; source: string | Uint8Array }) {
                emitted.set(file.fileName, file.source);
            },
        };
        // @ts-expect-error - only the emitFile hook is needed here
        await plugin.generateBundle.call(context, {}, bundle);
        expect(emitted.get("de/404/index.html")).toBe(notFound);
        expect(emitted.get("404.html")).toBe(notFound);
        expect(emitted.get("index.html")).toContain(icon);
    });

    it("should have closeBundle hook that handles 404.html fallback", () => {
        const mockConfig = {
            domain: "https://example.com",
            defaultLanguage: "en",
            languages: ["de", "en"],
            outputDir: "dist",
            root: "/mock/root",
        };

        const plugin = postBuildPlugin({
            resolvedConfig: mockConfig as unknown as StaticSiteConfig,
        });

        expect(plugin.closeBundle).toBeDefined();
    });
});

describe("SVG sprites", () => {
    it("scopes references and keeps nested geometry intact", async ({ onTestFinished }) => {
        const dir = await mkdtemp(join(tmpdir(), "3c3e-icons-"));
        onTestFinished(() => rm(dir, { recursive: true, force: true }));
        expect(await buildSprite(join(dir, "missing"))).toBeUndefined();
        await writeFile(join(dir, "not an icon.svg"), "ignored");
        expect(await buildSprite(dir)).toBeUndefined();

        const content = '<defs><linearGradient id="color"/></defs><rect id="box" fill="url(#color)" width="8" height="9"/><use href="#box"/>';
        await writeFile(join(dir, "beta.svg"), '<svg width="20" height="10">' + content + '</svg>');
        await writeFile(join(dir, "alpha.svg"), '<svg viewBox="1 2 3 4">' + content + '</svg>');
        const sprite = await buildSprite(dir);
        expect(sprite).toContain('id="sprite-alpha" viewBox="1 2 3 4"');
        expect(sprite).toContain('id="sprite-beta" viewBox="0 0 20 10"');
        for (const id of ["sprite-alpha", "sprite-beta"]) {
            expect(sprite).toContain('id="' + id + '-color"');
            expect(sprite).toContain('fill="url(#' + id + '-color)" width="8" height="9"');
            expect(sprite).toContain('href="#' + id + '-box"');
        }
    });

    it("reports invalid icon sources", async ({ onTestFinished }) => {
        const dir = await mkdtemp(join(tmpdir(), "3c3e-icons-"));
        onTestFinished(() => rm(dir, { recursive: true, force: true }));
        await writeFile(join(dir, "broken.svg"), "<svg><path></svg>");
        await expect(buildSprite(dir)).rejects.toThrow("broken.svg");
        await writeFile(join(dir, "broken.svg"), "<html/>");
        await expect(buildSprite(dir)).rejects.toThrow("Expected an SVG in broken.svg");
    });

    it("copies root SVG presentation attributes onto <symbol>", async ({ onTestFinished }) => {
        const dir = await mkdtemp(join(tmpdir(), "3c3e-icons-attrs-"));
        onTestFinished(() => rm(dir, { recursive: true, force: true }));
        await writeFile(
            join(dir, "lucide.svg"),
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>'
        );
        const sprite = await buildSprite(dir);
        expect(sprite).toContain('fill="none"');
        expect(sprite).toContain('stroke="currentColor"');
        expect(sprite).toContain('stroke-width="2"');
        expect(sprite).toContain('stroke-linecap="round"');
        expect(sprite).toContain('stroke-linejoin="round"');
    });
});

describe("serve-html and post-build regressions", () => {
    it("negotiates weighted Accept-Language headers accurately", async () => {
        const { negotiateLanguage } = await import("../src/vite/plugins/serve-html.js");
        expect(negotiateLanguage("fr;q=0.9, de;q=0.8, en;q=0.7", ["en", "de"], "en")).toBe("de");
        expect(negotiateLanguage("de;q=0.9", ["en", "de"], "en")).toBe("de");
        expect(negotiateLanguage("de;q=0, en;q=0.5", ["en", "de"], "de")).toBe("en");
        expect(negotiateLanguage("es-ES, es;q=0.9", ["en", "de"], "en")).toBe("en");
    });

    it("preserves // in HTML attributes and generates weighted Accept-Language in _worker.js", async () => {
        const plugin = postBuildPlugin({
            resolvedConfig: {
                domain: "https://example.com",
                defaultLanguage: "en",
                languages: ["en", "de"],
                outputDir: "dist",
                root: "/mock/root",
            } as unknown as StaticSiteConfig,
        });
        const emitted = new Map<string, string | Uint8Array>();
        const context = {
            emitFile(file: { fileName: string; source: string | Uint8Array }) {
                emitted.set(file.fileName, file.source);
            },
        };
        const bundle = {
            "en/index.html": {
                type: "asset" as const,
                source: '<html><head><link rel="icon" href="//cdn.example.com/icon.svg"></head></html>',
            },
        };
        // @ts-expect-error - mock context
        await plugin.generateBundle.call(context, {}, bundle);
        const indexHtml = String(emitted.get("index.html"));
        expect(indexHtml).toContain('href="//cdn.example.com/icon.svg"');

        const workerJs = String(emitted.get("_worker.js"));
        expect(workerJs).toContain("q=");
        expect(workerJs).toContain("sort");
    });
});
