import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { PodcastStore, SitePageLike, PageRegistryLike } from "./store.js";
import type { PodcastPluginConfig, PodcastValidationWarning } from "./types.js";

const KNOWN_EPISODE_KEYS = new Set([
    "guid",
    "title",
    "subtitle",
    "summary",
    "contentHtml",
    "pubDate",
    "audio",
    "byteLength",
    "mimeType",
    "duration",
    "episodeNumber",
    "episodeCode",
    "season",
    "episodeType",
    "explicit",
    "image",
    "guest",
    "youtubeId",
    "youtubeHighlights",
    "chapters",
    "transcript",
    "keywords",
    "draft",
]);

const VALID_EPISODE_TYPES = new Set(["full", "trailer", "bonus"]);

/** Validation context passed by @20dimensions/3c3e */
export interface SiteValidationContextLike {
    config: {
        root: string;
        domain: string;
        defaultLanguage: string;
        outputDir?: string;
    };
    pages: SitePageLike[];
    registry?: PageRegistryLike;
}

function validateRawEpisodeSchema(
    page: SitePageLike,
    rawEpisode: Record<string, unknown>,
    warnings: PodcastValidationWarning[]
): void {
    const label =
        (typeof rawEpisode.guid === "string" && rawEpisode.guid.trim()) ||
        (typeof rawEpisode.title === "string" && rawEpisode.title.trim()) ||
        page.sourcePath;

    for (const key of Object.keys(rawEpisode)) {
        if (!KNOWN_EPISODE_KEYS.has(key)) {
            warnings.push({
                type: "podcast-schema",
                message: `Unknown key '${key}' in 'episode:' block of '${label}'.`,
                file: page.sourcePath,
            });
        }
    }

    if (
        rawEpisode.episodeType !== undefined &&
        (typeof rawEpisode.episodeType !== "string" || !VALID_EPISODE_TYPES.has(rawEpisode.episodeType))
    ) {
        warnings.push({
            type: "podcast-schema",
            message: `Invalid 'episode.episodeType' ('${String(rawEpisode.episodeType)}') in '${label}'. Expected 'full', 'trailer', or 'bonus'.`,
            file: page.sourcePath,
        });
    }

    if (
        rawEpisode.episodeNumber !== undefined &&
        (typeof rawEpisode.episodeNumber !== "number" ||
            !Number.isFinite(rawEpisode.episodeNumber) ||
            rawEpisode.episodeNumber <= 0)
    ) {
        warnings.push({
            type: "podcast-schema",
            message: `Invalid 'episode.episodeNumber' in '${label}': must be a positive number.`,
            file: page.sourcePath,
        });
    }

    if (
        rawEpisode.season !== undefined &&
        (typeof rawEpisode.season !== "number" ||
            !Number.isInteger(rawEpisode.season) ||
            rawEpisode.season <= 0)
    ) {
        warnings.push({
            type: "podcast-schema",
            message: `Invalid 'episode.season' in '${label}': must be a positive integer.`,
            file: page.sourcePath,
        });
    }

    if (
        rawEpisode.byteLength !== undefined &&
        (typeof rawEpisode.byteLength !== "number" ||
            !Number.isInteger(rawEpisode.byteLength) ||
            rawEpisode.byteLength <= 0)
    ) {
        warnings.push({
            type: "podcast-schema",
            message: `Invalid 'episode.byteLength' in '${label}': must be a positive integer byte count.`,
            file: page.sourcePath,
        });
    }

    if (
        rawEpisode.duration !== undefined &&
        (typeof rawEpisode.duration !== "number" ||
            !Number.isFinite(rawEpisode.duration) ||
            rawEpisode.duration <= 0)
    ) {
        warnings.push({
            type: "podcast-schema",
            message: `Invalid 'episode.duration' in '${label}': must be a positive number of seconds.`,
            file: page.sourcePath,
        });
    }

    if (rawEpisode.chapters !== undefined) {
        if (!Array.isArray(rawEpisode.chapters)) {
            warnings.push({
                type: "podcast-chapters",
                message: `'episode.chapters' in '${label}' must be an array.`,
                file: page.sourcePath,
            });
        } else {
            for (const ch of rawEpisode.chapters) {
                const entry = ch && typeof ch === "object" ? (ch as Record<string, unknown>) : null;
                if (
                    !entry ||
                    typeof entry.startTime !== "number" ||
                    !Number.isFinite(entry.startTime) ||
                    entry.startTime < 0 ||
                    typeof entry.title !== "string" ||
                    !entry.title.trim()
                ) {
                    warnings.push({
                        type: "podcast-chapters",
                        message: `Invalid chapter entry in '${label}': each chapter requires numeric startTime >= 0 and non-empty title.`,
                        file: page.sourcePath,
                    });
                    break;
                }
            }
        }
    }
}

/**
 * Validate show metadata, cover art spec, episode frontmatter schema, and enclosures/GUIDs.
 * Syncs the shared PodcastStore so Liquid templates and Vite hooks always see fresh data.
 */
export async function validatePodcast(
    context: SiteValidationContextLike,
    config: PodcastPluginConfig,
    store: PodcastStore
): Promise<PodcastValidationWarning[]> {
    if (context.config.outputDir === ".liquid-dev") {
        store.setMode("serve");
    }
    store.setSiteContext(context.config.root, context.config.domain, context.config.defaultLanguage);
    await store.syncFromPages(context.pages, context.registry);

    const warnings: PodcastValidationWarning[] = [];

    if (!config.title?.trim()) {
        warnings.push({ type: "podcast-config", message: "Podcast show title is empty." });
    }
    if (!config.description?.trim()) {
        warnings.push({ type: "podcast-config", message: "Podcast show description is empty." });
    }
    if (!config.owner?.email?.includes("@")) {
        warnings.push({
            type: "podcast-config",
            message: "Valid Apple Podcasts owner email (<itunes:owner>) is required.",
        });
    }
    if (!config.categories || config.categories.length === 0) {
        warnings.push({
            type: "podcast-config",
            message: "At least one Apple Podcasts category (<itunes:category>) is required.",
        });
    }

    // Validate cover art format & existence (Apple Podcasts rejects WebP/AVIF covers)
    const coverPath = resolve(context.config.root, config.coverImage);
    if (!existsSync(coverPath)) {
        warnings.push({
            type: "podcast-cover",
            message: `Podcast cover image not found at '${config.coverImage}'.`,
        });
    } else {
        const ext = extname(coverPath).toLowerCase();
        if (ext !== ".jpg" && ext !== ".jpeg" && ext !== ".png") {
            warnings.push({
                type: "podcast-cover",
                message: `Podcast RSS cover '${config.coverImage}' must be JPEG or PNG (got '${ext}').`,
            });
        }
    }

    for (const page of context.pages) {
        const rawEpisode = page.frontmatter?.episode;
        if (rawEpisode !== undefined) {
            if (!rawEpisode || typeof rawEpisode !== "object" || Array.isArray(rawEpisode)) {
                warnings.push({
                    type: "podcast-schema",
                    message: "'episode:' frontmatter must be a YAML mapping.",
                    file: page.sourcePath,
                });
            } else {
                validateRawEpisodeSchema(page, rawEpisode as Record<string, unknown>, warnings);
            }
        }
    }

    const seenGuids = new Set<string>();
    for (const ep of store.getEpisodes(false)) {
        if (!ep.guid) {
            warnings.push({
                type: "podcast-guid",
                message: "Episode is missing a permanent 'episode.guid' value.",
                file: ep.sourcePath,
            });
        } else if (seenGuids.has(ep.guid)) {
            warnings.push({
                type: "podcast-guid",
                message: `Duplicate episode GUID '${ep.guid}' detected.`,
                file: ep.sourcePath,
            });
        } else {
            seenGuids.add(ep.guid);
        }

        if (!ep.title?.trim()) {
            warnings.push({
                type: "podcast-metadata",
                message: `Episode '${ep.guid || ep.sourcePath}' is missing 'episode.title'.`,
                file: ep.sourcePath,
            });
        }

        if (!ep.summary?.trim()) {
            warnings.push({
                type: "podcast-metadata",
                message: `Episode '${ep.guid || ep.title}' is missing 'episode.summary'.`,
                file: ep.sourcePath,
            });
        }

        if (!ep.pubDate || Number.isNaN(Date.parse(ep.pubDate))) {
            warnings.push({
                type: "podcast-date",
                message: `Invalid or missing 'episode.pubDate' ('${ep.pubDate}') in episode '${ep.guid || ep.title}'.`,
                file: ep.sourcePath,
            });
        }

        if (!ep.audioUrl) {
            warnings.push({
                type: "podcast-enclosure",
                message: `Episode '${ep.guid || ep.title}' is missing 'episode.audio'.`,
                file: ep.sourcePath,
            });
        }

        if (ep.byteLength <= 0) {
            warnings.push({
                type: "podcast-enclosure",
                message: `Episode '${ep.guid || ep.title}' has byteLength <= 0 (RSS <enclosure length> requires exact bytes).`,
                file: ep.sourcePath,
            });
        }

        if (ep.duration <= 0) {
            warnings.push({
                type: "podcast-duration",
                message: `Episode '${ep.guid || ep.title}' has duration <= 0 seconds.`,
                file: ep.sourcePath,
            });
        }

        if (ep.image && !/^https?:\/\//i.test(ep.image)) {
            const imgPath = resolve(context.config.root, ep.image);
            if (!existsSync(imgPath)) {
                warnings.push({
                    type: "podcast-image",
                    message: `Episode artwork '${ep.image}' not found for '${ep.guid || ep.title}'.`,
                    file: ep.sourcePath,
                });
            }
        }
    }

    return warnings;
}
