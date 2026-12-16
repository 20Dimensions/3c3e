import matter from "gray-matter";
import yaml from "js-yaml";
import type { Frontmatter } from "../types.js";

const FRONTMATTER_DEFAULTS: Frontmatter = {
    layout: "default",
    priority: 0.5,
    noindex: false,
};

/** Restricted YAML engine that only allows safe scalar types */
const safeYamlEngine = {
    parse: (content: string) =>
        yaml.load(content, { schema: yaml.JSON_SCHEMA }) as Record<string, unknown>,
    stringify: (obj: object) => yaml.dump(obj),
};

/**
 * Parse YAML frontmatter from a Liquid template file.
 * Returns the parsed frontmatter (merged with defaults) and the remaining content.
 *
 * Example input:
 * ```
 * ---
 * layout: minimal
 * priority: 0.8
 * noindex: true
 * ---
 * <section>...</section>
 * ```
 */
export function parseFrontmatter(raw: string): {
    frontmatter: Frontmatter;
    content: string;
} {
    const { data, content } = matter(raw, {
        engines: { yaml: safeYamlEngine },
    });

    const frontmatter: Frontmatter = {
        ...FRONTMATTER_DEFAULTS,
        ...data,
    };

    // Validate priority range
    if (
        typeof frontmatter.priority !== "number" ||
        frontmatter.priority < 0 ||
        frontmatter.priority > 1
    ) {
        frontmatter.priority = FRONTMATTER_DEFAULTS.priority;
    }

    return { frontmatter, content };
}
