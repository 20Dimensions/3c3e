import { stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { parseFile } from "music-metadata";
import type {
    PodcastEpisode,
    PodcastEpisodeInput,
    PodcastPluginConfig,
} from "./types.js";

/** Minimal subset of PageDescriptor from @20dimensions/3c3e */
export interface SitePageLike {
    sourcePath: string;
    identifier: string | number;
    canonicalSlug: string;
    slugs: Record<string, string>;
    frontmatter: Record<string, unknown>;
    content: string;
}

/** Minimal subset of PageRegistry from @20dimensions/3c3e */
export interface PageRegistryLike {
    pages: SitePageLike[];
    resolveUrl(id: string | number, lang: string, hash?: string): string | undefined;
}

interface ProbedAudioCacheEntry {
    mtimeMs: number;
    byteLength: number;
    duration: number;
    mimeType: string;
}

/** Infer audio MIME type from filename extension */
export function inferAudioMimeType(filename: string): string {
    const ext = extname(filename).toLowerCase();
    switch (ext) {
        case ".mp3":
            return "audio/mpeg";
        case ".m4a":
        case ".mp4":
            return "audio/mp4";
        case ".aac":
            return "audio/aac";
        case ".ogg":
        case ".oga":
            return "audio/ogg";
        case ".opus":
            return "audio/opus";
        case ".wav":
            return "audio/wav";
        default:
            return "application/octet-stream";
    }
}

/** Prefix an enclosure URL with an optional analytics redirect (e.g. OP3) */
export function applyAnalyticsPrefix(url: string, prefix?: string): string {
    if (!prefix) return url;
    const trimmed = prefix.trim();
    if (!trimmed) return url;
    if (trimmed.includes("op3.dev/e")) {
        const cleanPrefix = trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
        return `${cleanPrefix}${url.replace(/^https?:\/\//i, "")}`;
    }
    return `${trimmed}${url}`;
}

/** Shared in-memory store holding synced show metadata and episode entries */
export class PodcastStore {
    private episodes: PodcastEpisode[] = [];
    private mode: "serve" | "build" = "build";
    private rootDir: string = process.cwd();
    private domain: string;
    private defaultLanguage: string;
    private readonly probeCache = new Map<string, ProbedAudioCacheEntry>();

    constructor(private readonly config: PodcastPluginConfig) {
        this.domain = (config.domain || "").replace(/\/$/, "");
        this.defaultLanguage = config.defaultLanguage || "de";
    }

    setMode(mode: "serve" | "build"): void {
        this.mode = mode;
    }

    getMode(): "serve" | "build" {
        return this.mode;
    }

    setSiteContext(rootDir: string, domain: string, defaultLanguage: string): void {
        this.rootDir = rootDir;
        this.domain = domain.replace(/\/$/, "");
        this.defaultLanguage = defaultLanguage;
    }

    getRootDir(): string {
        return this.rootDir;
    }

    getDomain(): string {
        return this.domain || (this.config.domain || "").replace(/\/$/, "");
    }

    getConfig(): PodcastPluginConfig {
        return this.config;
    }

    getEpisodes(includeDrafts = false): PodcastEpisode[] {
        return includeDrafts
            ? [...this.episodes]
            : this.episodes.filter((ep) => !ep.draft);
    }

    getEpisodeByGuid(guid: string): PodcastEpisode | undefined {
        return this.episodes.find((ep) => ep.guid === guid);
    }

    getEpisodeByIdentifier(id: string | number): PodcastEpisode | undefined {
        return this.episodes.find((ep) => ep.identifier === id);
    }

    /** Probe a local audio file for byte length, duration, and MIME type with mtime caching */
    private async probeLocalAudio(audioFile: string): Promise<ProbedAudioCacheEntry | undefined> {
        if (!this.config.localAudioDir) return undefined;
        if (/^https?:\/\//i.test(audioFile)) return undefined;

        const audioDir = resolve(this.rootDir, this.config.localAudioDir);
        const absPath = resolve(audioDir, audioFile);
        if (!absPath.startsWith(audioDir + sep)) {
            return undefined;
        }
        if (!existsSync(absPath)) return undefined;

        const fileStat = await stat(absPath);
        if (!fileStat.isFile()) return undefined;

        const cached = this.probeCache.get(absPath);
        if (cached && cached.mtimeMs === fileStat.mtimeMs) {
            return cached;
        }

        let duration = 0;
        try {
            const meta = await parseFile(absPath, { duration: true, skipCovers: true });
            if (typeof meta.format.duration === "number" && Number.isFinite(meta.format.duration)) {
                duration = Math.round(meta.format.duration);
            }
        } catch {
            // Fall back to frontmatter duration if metadata cannot be parsed
        }

        const entry: ProbedAudioCacheEntry = {
            mtimeMs: fileStat.mtimeMs,
            byteLength: fileStat.size,
            duration,
            mimeType: inferAudioMimeType(audioFile),
        };
        this.probeCache.set(absPath, entry);
        return entry;
    }

    /** Sync all episode descriptors from discovered site pages */
    async syncFromPages(pages: SitePageLike[], registry?: PageRegistryLike): Promise<void> {
        const sourcePages = registry?.pages?.length ? registry.pages : pages;
        const collected: PodcastEpisode[] = [];
        const domain = this.getDomain();
        const audioBase = this.config.audioBaseUrl.replace(/\/$/, "");

        for (const page of sourcePages) {
            const rawEpisode = page.frontmatter?.episode as Partial<PodcastEpisodeInput> | undefined;
            if (!rawEpisode || typeof rawEpisode !== "object") {
                continue;
            }

            const audio = typeof rawEpisode.audio === "string" ? rawEpisode.audio.trim() : "";
            const probed = audio ? await this.probeLocalAudio(audio) : undefined;

            const isAbsoluteAudio = /^https?:\/\//i.test(audio);
            const rawAudioUrl = isAbsoluteAudio
                ? audio
                : audio
                  ? `${audioBase}/${audio.replace(/^\/+/, "")}`
                  : "";
            const audioUrl = rawAudioUrl
                ? applyAnalyticsPrefix(rawAudioUrl, this.config.analyticsPrefix)
                : "";

            const hasLocalAudio = Boolean(probed);
            const devAudioUrl = hasLocalAudio
                ? `/__podcast_audio/${encodeURIComponent(audio)}`
                : audioUrl;

            const resolvedRelUrl =
                registry?.resolveUrl(page.identifier, this.defaultLanguage) ||
                (page.slugs?.[this.defaultLanguage]
                    ? `/${this.defaultLanguage}/${page.slugs[this.defaultLanguage]}/`
                    : `/${this.defaultLanguage}/${page.canonicalSlug}/`);

            const fullUrl = domain ? `${domain}${resolvedRelUrl}` : resolvedRelUrl;

            const byteLength =
                typeof rawEpisode.byteLength === "number" && rawEpisode.byteLength > 0
                    ? rawEpisode.byteLength
                    : probed?.byteLength ?? 0;

            const duration =
                typeof rawEpisode.duration === "number" && rawEpisode.duration > 0
                    ? Math.round(rawEpisode.duration)
                    : probed?.duration ?? 0;

            const mimeType =
                typeof rawEpisode.mimeType === "string" && rawEpisode.mimeType.trim()
                    ? rawEpisode.mimeType.trim()
                    : probed?.mimeType ?? inferAudioMimeType(audio);

            const title =
                (typeof rawEpisode.title === "string" && rawEpisode.title.trim()) ||
                (typeof page.frontmatter.title === "string" && page.frontmatter.title.trim()) ||
                String(page.identifier);

            const summary = typeof rawEpisode.summary === "string" ? rawEpisode.summary.trim() : "";
            const contentHtml =
                typeof rawEpisode.contentHtml === "string" && rawEpisode.contentHtml.trim()
                    ? rawEpisode.contentHtml.trim()
                    : `<p>${escapeBasicHtml(summary)}</p>`;

            const slug = page.slugs?.[this.defaultLanguage] || page.canonicalSlug;
            const chapters = Array.isArray(rawEpisode.chapters) ? rawEpisode.chapters : undefined;
            const guidStem =
                typeof rawEpisode.guid === "string" && rawEpisode.guid.trim()
                    ? rawEpisode.guid.trim().replace(/[^a-zA-Z0-9_-]+/g, "-")
                    : "";
            const chaptersStem = guidStem || slug.split("/").pop() || "episode";
            const chaptersPath =
                chapters && chapters.length > 0 ? `/chapters/${chaptersStem}.json` : undefined;

            collected.push({
                guid: typeof rawEpisode.guid === "string" ? rawEpisode.guid.trim() : "",
                slug,
                identifier: page.identifier,
                url: fullUrl,
                relativeUrl: resolvedRelUrl,
                title,
                subtitle: typeof rawEpisode.subtitle === "string" ? rawEpisode.subtitle : undefined,
                summary,
                contentHtml,
                pubDate: typeof rawEpisode.pubDate === "string" ? rawEpisode.pubDate.trim() : "",
                audio,
                audioUrl,
                devAudioUrl,
                hasLocalAudio,
                byteLength,
                mimeType,
                duration,
                episodeNumber:
                    typeof rawEpisode.episodeNumber === "number"
                        ? rawEpisode.episodeNumber
                        : undefined,
                episodeCode:
                    typeof rawEpisode.episodeCode === "string" ? rawEpisode.episodeCode : undefined,
                season: typeof rawEpisode.season === "number" ? rawEpisode.season : undefined,
                episodeType: rawEpisode.episodeType || "full",
                explicit:
                    typeof rawEpisode.explicit === "boolean"
                        ? rawEpisode.explicit
                        : this.config.explicit,
                image: typeof rawEpisode.image === "string" ? rawEpisode.image : undefined,
                guest: rawEpisode.guest,
                youtubeId: typeof rawEpisode.youtubeId === "string" ? rawEpisode.youtubeId : undefined,
                youtubeHighlights: Array.isArray(rawEpisode.youtubeHighlights)
                    ? rawEpisode.youtubeHighlights
                    : undefined,
                chapters,
                chaptersPath,
                transcript:
                    typeof rawEpisode.transcript === "string" ? rawEpisode.transcript : undefined,
                keywords: Array.isArray(rawEpisode.keywords) ? rawEpisode.keywords : undefined,
                draft: rawEpisode.draft === true,
                sourcePath: page.sourcePath,
            });
        }

        collected.sort((a, b) => {
            const ta = Date.parse(a.pubDate) || 0;
            const tb = Date.parse(b.pubDate) || 0;
            return tb - ta;
        });

        this.episodes = collected;
    }
}

function escapeBasicHtml(input: string): string {
    return input
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
