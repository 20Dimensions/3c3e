import type { Context, Liquid, TagToken } from "liquidjs";
import type { FilterImpl } from "liquidjs/dist/template/filter-impl-options.js";
import type { PodcastStore } from "./store.js";
import type { PodcastEpisode, PodcastPluginConfig } from "./types.js";

/** Unwrap either a PodcastEpisode or a page frontmatter object containing `episode: { ... }`. */
function unwrapEpisode(
    input: unknown,
    store: PodcastStore
): (Partial<PodcastEpisode> & { audioUrl?: string; devAudioUrl?: string }) | undefined {
    if (!input || typeof input !== "object") return undefined;
    const raw = input as Record<string, unknown>;
    const nested =
        raw.episode && typeof raw.episode === "object"
            ? (raw.episode as Partial<PodcastEpisode>)
            : undefined;
    const candidate: Partial<PodcastEpisode> = nested
        ? {
              ...nested,
              title: nested.title || (typeof raw.title === "string" ? raw.title : undefined),
              identifier:
                  nested.identifier ??
                  (typeof raw.identifier === "string" || typeof raw.identifier === "number"
                      ? raw.identifier
                      : undefined),
          }
        : (raw as Partial<PodcastEpisode>);

    const matched =
        (candidate.guid ? store.getEpisodeByGuid(candidate.guid) : undefined) ||
        (candidate.identifier !== undefined
            ? store.getEpisodeByIdentifier(candidate.identifier)
            : undefined);

    return matched || candidate;
}

/** Format seconds into human-readable German duration ("1 Std. 13 Min.") or clock ("49:48" / "1:13:22") */
export function formatPodcastDuration(secondsInput: unknown, style: "human" | "clock" = "human"): string {
    const total = Math.max(0, Math.round(Number(secondsInput) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    if (style === "clock") {
        const pad = (n: number) => String(n).padStart(2, "0");
        if (hours > 0) {
            return `${hours}:${pad(minutes)}:${pad(seconds)}`;
        }
        return `${minutes}:${pad(seconds)}`;
    }

    if (hours > 0) {
        return minutes > 0 ? `${hours} Std. ${minutes} Min.` : `${hours} Std.`;
    }
    const min = Math.max(1, Math.floor(total / 60));
    if (total < 120) {
        return `${minutes} Min. ${seconds} Sek.`;
    }
    return `${min} Min.`;
}

/** Format seconds into ISO-8601 duration ("PT1H13M22S") for Schema.org */
export function formatIsoDuration(secondsInput: unknown): string {
    const total = Math.max(0, Math.round(Number(secondsInput) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    let out = "PT";
    if (hours > 0) out += `${hours}H`;
    if (minutes > 0) out += `${minutes}M`;
    if (seconds > 0 || (hours === 0 && minutes === 0)) out += `${seconds}S`;
    return out;
}

/** Format an ISO-8601 date string into German date ("22. Okt. 2020") */
export function formatGermanDate(dateInput: unknown): string {
    if (typeof dateInput !== "string" || !dateInput.trim()) return "";
    const date = new Date(dateInput);
    if (Number.isNaN(date.getTime())) return String(dateInput);
    return new Intl.DateTimeFormat("de-DE", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    }).format(date);
}

/** Build Schema.org PodcastSeries JSON-LD object */
export function buildPodcastSeriesJsonLd(
    config: PodcastPluginConfig,
    domainOverride?: string
): Record<string, unknown> {
    const domain = (domainOverride || config.domain || "").replace(/\/$/, "");
    const feedPath = config.feedPath || "/feed.xml";
    const coverPath = config.coverOutputPath || "/podcast-cover.jpg";
    const sameAs = Object.values(config.platforms || {}).filter(
        (v): v is string => typeof v === "string" && /^https?:\/\//i.test(v)
    );

    return {
        "@context": "https://schema.org",
        "@type": "PodcastSeries",
        "@id": `${domain}/#podcast`,
        name: config.title,
        description: config.description,
        url: `${domain}/${config.defaultLanguage || "de"}/`,
        webFeed: `${domain}${feedPath.startsWith("/") ? feedPath : `/${feedPath}`}`,
        image: `${domain}${coverPath.startsWith("/") ? coverPath : `/${coverPath}`}`,
        inLanguage: config.language,
        author: {
            "@type": "Organization",
            name: config.author,
        },
        ...(sameAs.length > 0 ? { sameAs } : {}),
    };
}

/** Build Schema.org PodcastEpisode JSON-LD object */
export function buildPodcastEpisodeJsonLd(
    config: PodcastPluginConfig,
    episode: Partial<PodcastEpisode> & { url?: string; audioUrl?: string },
    domainOverride?: string
): Record<string, unknown> {
    const domain = (domainOverride || config.domain || "").replace(/\/$/, "");
    const coverPath = config.coverOutputPath || "/podcast-cover.jpg";
    const coverUrl = `${domain}${coverPath.startsWith("/") ? coverPath : `/${coverPath}`}`;
    const audioBase = config.audioBaseUrl.replace(/\/$/, "");
    const resolvedAudio =
        episode.audioUrl ||
        (episode.audio ? `${audioBase}/${String(episode.audio).replace(/^\/+/, "")}` : undefined);

    return {
        "@context": "https://schema.org",
        "@type": "PodcastEpisode",
        name: episode.title || config.title,
        description: episode.summary || config.description,
        url: episode.url || `${domain}/`,
        datePublished: episode.pubDate,
        ...(episode.duration ? { timeRequired: formatIsoDuration(episode.duration) } : {}),
        ...(typeof episode.episodeNumber === "number" ? { episodeNumber: episode.episodeNumber } : {}),
        image: episode.image
            ? /^https?:\/\//i.test(episode.image)
                ? episode.image
                : `${domain}${episode.image.startsWith("/") ? episode.image : `/${episode.image}`}`
            : coverUrl,
        partOfSeries: {
            "@type": "PodcastSeries",
            "@id": `${domain}/#podcast`,
            name: config.title,
            url: `${domain}/${config.defaultLanguage || "de"}/`,
        },
        ...(resolvedAudio
            ? {
                  associatedMedia: {
                      "@type": "MediaObject",
                      contentUrl: resolvedAudio,
                      encodingFormat: episode.mimeType || "audio/mp4",
                      ...(episode.byteLength ? { contentSize: String(episode.byteLength) } : {}),
                  },
              }
            : {}),
        ...(episode.guest?.name
            ? {
                  contributor: {
                      "@type": "Person",
                      name: episode.guest.name,
                  },
              }
            : {}),
    };
}

interface ParsedEpisodesTagArgs {
    varName: string;
    limit?: number;
    excludeTrailer?: boolean;
    onlyType?: "full" | "trailer" | "bonus";
    onlyWithGuest?: boolean;
}

function parseEpisodesTagArgs(raw: string): ParsedEpisodesTagArgs {
    const asMatch = raw.match(/\bas\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*$/);
    const varName = asMatch ? asMatch[1] : "episodes";
    const optionsPart = asMatch ? raw.slice(0, asMatch.index).trim() : raw;

    const limitMatch = optionsPart.match(/\blimit\s*:\s*(\d+)/);
    const excludeTrailerMatch = optionsPart.match(/\bexclude_trailer\s*:\s*(true|false)/);
    const typeMatch = optionsPart.match(/\bonly_type\s*:\s*['"]?(full|trailer|bonus)['"]?/);
    const guestMatch = optionsPart.match(/\bonly_guest\s*:\s*(true|false)/);

    return {
        varName,
        limit: limitMatch ? Number.parseInt(limitMatch[1], 10) : undefined,
        excludeTrailer: excludeTrailerMatch ? excludeTrailerMatch[1] === "true" : false,
        onlyType: typeMatch ? (typeMatch[1] as "full" | "trailer" | "bonus") : undefined,
        onlyWithGuest: guestMatch ? guestMatch[1] === "true" : false,
    };
}

/** LiquidJS plugin registering podcast tags and filters */
export function podcastLiquidPlugin(config: PodcastPluginConfig, store: PodcastStore) {
    return function (this: Liquid) {
        // {% podcast_episodes limit: 4, exclude_trailer: true as episodes %}
        this.registerTag("podcast_episodes", {
            parse(tagToken: TagToken) {
                (this as unknown as { parsed: ParsedEpisodesTagArgs }).parsed = parseEpisodesTagArgs(
                    tagToken.args.trim()
                );
            },
            render(scope: Context) {
                const parsed = (this as unknown as { parsed: ParsedEpisodesTagArgs }).parsed;
                let items = store.getEpisodes(false);

                if (parsed.excludeTrailer) {
                    items = items.filter((ep) => ep.episodeType !== "trailer");
                }
                if (parsed.onlyType) {
                    items = items.filter((ep) => ep.episodeType === parsed.onlyType);
                }
                if (parsed.onlyWithGuest) {
                    items = items.filter((ep) => Boolean(ep.guest?.name));
                }
                if (typeof parsed.limit === "number" && parsed.limit > 0) {
                    items = items.slice(0, parsed.limit);
                }

                scope.bottom()[parsed.varName] = items;
            },
        });

        // {% podcast_show as show %}
        this.registerTag("podcast_show", {
            parse(tagToken: TagToken) {
                const asMatch = tagToken.args.trim().match(/^(?:as\s+)?([a-zA-Z_][a-zA-Z0-9_]*)$/);
                (this as unknown as { varName: string }).varName = asMatch ? asMatch[1] : "show";
            },
            render(scope: Context) {
                const varName = (this as unknown as { varName: string }).varName;
                const domain = store.getDomain();
                const feedPath = config.feedPath || "/feed.xml";
                const coverPath = config.coverOutputPath || "/podcast-cover.jpg";

                scope.bottom()[varName] = {
                    ...config,
                    domain,
                    feedUrl: `${domain}${feedPath.startsWith("/") ? feedPath : `/${feedPath}`}`,
                    coverUrl: `${domain}${coverPath.startsWith("/") ? coverPath : `/${coverPath}`}`,
                    episodeCount: store.getEpisodes(false).length,
                };
            },
        });

        // Returns devAudioUrl during `vite dev` (HTTP 206 local streaming) or audioUrl in production build
        this.registerFilter("podcast_audio_url", (episodeOrInput: unknown) => {
            const ep = unwrapEpisode(episodeOrInput, store);
            if (!ep) return "";

            if (store.getMode() === "serve" && ep.devAudioUrl) {
                return ep.devAudioUrl;
            }
            if (ep.audioUrl) {
                return ep.audioUrl;
            }
            if (ep.audio) {
                const base = config.audioBaseUrl.replace(/\/$/, "");
                return /^https?:\/\//i.test(ep.audio)
                    ? ep.audio
                    : `${base}/${ep.audio.replace(/^\/+/, "")}`;
            }
            return "";
        });

        // Returns full episode descriptor by identifier or guid from PodcastStore
        this.registerFilter("podcast_episode", (guidOrId: unknown) => {
            if (typeof guidOrId !== "string" && typeof guidOrId !== "number") return undefined;
            return (
                store.getEpisodeByGuid(String(guidOrId)) ||
                store.getEpisodeByIdentifier(guidOrId)
            );
        });

        this.registerFilter("podcast_duration", (seconds: unknown, style?: "human" | "clock") =>
            formatPodcastDuration(seconds, style === "clock" ? "clock" : "human")
        );

        this.registerFilter("podcast_iso_duration", (seconds: unknown) =>
            formatIsoDuration(seconds)
        );

        this.registerFilter("podcast_date_de", (dateStr: unknown) => formatGermanDate(dateStr));

        this.registerFilter("podcast_series_json_ld", () =>
            buildPodcastSeriesJsonLd(config, store.getDomain())
        );

        this.registerFilter(
            "podcast_episode_json_ld",
            function (this: FilterImpl, episodeOrGuid: unknown, pageUrl?: string) {
                let ep: Partial<PodcastEpisode> | undefined;
                if (typeof episodeOrGuid === "string") {
                    ep = store.getEpisodeByGuid(episodeOrGuid);
                } else {
                    ep = unwrapEpisode(episodeOrGuid, store);
                }
                if (!ep) return {};
                const globals = this.context?.getAll?.() as Record<string, unknown> | undefined;
                const contextUrl =
                    typeof globals?.canonicalUrl === "string" ? globals.canonicalUrl : undefined;
                return buildPodcastEpisodeJsonLd(
                    config,
                    { ...ep, url: ep.url || pageUrl || contextUrl },
                    store.getDomain()
                );
            }
        );
    };
}
