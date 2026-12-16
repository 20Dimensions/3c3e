import { describe, it, expect } from "vitest";
import { parseFrontmatter } from "../src/build/frontmatter.js";

describe("parseFrontmatter", () => {
    it("should parse YAML frontmatter from content", () => {
        const raw = `---
layout: minimal
priority: 0.8
noindex: true
---
<section>Hello</section>`;

        const { frontmatter, content } = parseFrontmatter(raw);

        expect(frontmatter.layout).toBe("minimal");
        expect(frontmatter.priority).toBe(0.8);
        expect(frontmatter.noindex).toBe(true);
        expect(content.trim()).toBe("<section>Hello</section>");
    });

    it("should apply defaults when no frontmatter is present", () => {
        const raw = "<section>No frontmatter</section>";

        const { frontmatter, content } = parseFrontmatter(raw);

        expect(frontmatter.layout).toBe("default");
        expect(frontmatter.priority).toBe(0.5);
        expect(frontmatter.noindex).toBe(false);
        expect(content.trim()).toBe("<section>No frontmatter</section>");
    });

    it("should clamp invalid priority to default", () => {
        const raw = `---
priority: 5.0
---
Content`;

        const { frontmatter } = parseFrontmatter(raw);
        expect(frontmatter.priority).toBe(0.5);
    });

    it("should handle custom frontmatter fields", () => {
        const raw = `---
layout: default
customField: myValue
---
Content`;

        const { frontmatter } = parseFrontmatter(raw);
        expect(frontmatter.customField).toBe("myValue");
    });

    it("should handle empty frontmatter", () => {
        const raw = `---
---
Content`;

        const { frontmatter, content } = parseFrontmatter(raw);
        expect(frontmatter.layout).toBe("default");
        expect(content.trim()).toBe("Content");
    });
});
