import { describe, it, expect } from "vitest";
import { findUnoptimizedImagesInContent, validateUnoptimizedImages } from "../src/validate.js";

describe("Image Optimization Guardrail (Unoptimized <img> detector)", () => {
    it("checks the path rather than query values and handles multiline tags", () => {
        const warnings = findUnoptimizedImagesInContent(
            '<img\n   src="/hero.jpg?fallback=logo.svg"> <img src="/logo.SVG#icon">',
            "index.liquid"
        );
        expect(warnings).toHaveLength(1);
        expect(warnings[0].message).toContain("/hero.jpg");
    });

    it("should warn on raw <img> tags with raster images (.jpg, .png, etc.)", () => {
        const content = `
            <div class="hero">
                <img src="/assets/hero.jpg" alt="Hero Banner" class="w-full">
            </div>
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/pages/index.liquid");
        expect(warnings.length).toBe(1);
        expect(warnings[0].type).toBe("unoptimized-image");
        expect(warnings[0].message).toContain("Raw <img> tag for '/assets/hero.jpg'");
        expect(warnings[0].message).toContain("{% optimized_image \"/assets/hero.jpg\" %}");
        expect(warnings[0].file).toBe("src/pages/index.liquid");
        expect(warnings[0].line).toBe(3);
    });

    it("should NOT warn on SVG vector graphics", () => {
        const content = `
            <header>
                <img src="/assets/icons/logo.svg" alt="Company Logo" width="120" height="40">
                <img src="/assets/icons/chevron.svg?v=1" alt="Arrow">
            </header>
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/layouts/default.liquid");
        expect(warnings.length).toBe(0);
    });

    it("should NOT warn on external URLs or CDN links", () => {
        const content = `
            <article>
                <img src="https://images.unsplash.com/photo-12345.jpg" alt="Unsplash photo">
                <img src="//cdn.partner.com/banner.png" alt="Partner">
            </article>
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/pages/blog.liquid");
        expect(warnings.length).toBe(0);
    });

    it("should NOT warn on inline data URIs", () => {
        const content = `
            <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=" alt="Pixel">
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/components/pixel.liquid");
        expect(warnings.length).toBe(0);
    });

    it("should NOT warn when data-no-optimize or data-unoptimized is present", () => {
        const content = `
            <img src="/assets/raw-graphic.png" data-no-optimize alt="Raw Graphic">
            <img data-unoptimized src="/assets/test.jpg" alt="Test">
            <img src="/assets/skip.webp" data-skip-optimize alt="Skip">
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/pages/custom.liquid");
        expect(warnings.length).toBe(0);
    });

    it("should respect ignoreImages config option (strings and RegExp)", () => {
        const content = `
            <img src="/assets/legacy/photo.jpg" alt="Legacy">
            <img src="/assets/special/header.png" alt="Special">
            <img src="/assets/regular.jpg" alt="Regular">
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/pages/index.liquid", {
            ignoreImages: ["/assets/legacy/*", /\/special\//],
        });
        expect(warnings.length).toBe(1);
        expect(warnings[0].message).toContain("/assets/regular.jpg");
    });

    it("should respect warnUnoptimizedImages: false config option", () => {
        const content = `
            <img src="/assets/photo.jpg" alt="Photo">
        `;
        const warnings = findUnoptimizedImagesInContent(content, "src/pages/index.liquid", {
            warnUnoptimizedImages: false,
        });
        expect(warnings.length).toBe(0);
    });

    it("should work via validateUnoptimizedImages in liquid-site-builder context", async () => {
        const context = {
            pages: [
                {
                    sourcePath: "/site/src/pages/index.liquid",
                    content: `<img src="/assets/hero.jpg" alt="Hero">`,
                },
                {
                    sourcePath: "/site/src/pages/about.liquid",
                    content: `<img src="/assets/logo.svg" alt="Logo">`,
                },
            ],
        };
        const warnings = await validateUnoptimizedImages(context);
        expect(warnings.length).toBe(1);
        expect(warnings[0].file).toBe("/site/src/pages/index.liquid");
    });
});
