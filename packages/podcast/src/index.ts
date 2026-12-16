import { PodcastStore, applyAnalyticsPrefix, inferAudioMimeType } from "./store.js";
import { generatePodcastRss, generateChaptersJson, formatRfc2822Date } from "./rss.js";
import {
    podcastLiquidPlugin,
    formatPodcastDuration,
    formatIsoDuration,
    formatGermanDate,
    buildPodcastSeriesJsonLd,
    buildPodcastEpisodeJsonLd,
} from "./liquid.js";
import { podcastVitePlugin } from "./vite.js";
import { validatePodcast, type SiteValidationContextLike } from "./validate.js";
import {
    slugifyGerman,
    scanExistingEpisodes,
    findUnusedFiles,
    probeSingleAudio,
    renderEpisodeLiquid,
} from "./scaffold.js";
import type { PodcastPluginConfig } from "./types.js";

export * from "./types.js";
export {
    PodcastStore,
    applyAnalyticsPrefix,
    inferAudioMimeType,
    generatePodcastRss,
    generateChaptersJson,
    formatRfc2822Date,
    podcastLiquidPlugin,
    podcastVitePlugin,
    validatePodcast,
    formatPodcastDuration,
    formatIsoDuration,
    formatGermanDate,
    buildPodcastSeriesJsonLd,
    buildPodcastEpisodeJsonLd,
    slugifyGerman,
    scanExistingEpisodes,
    findUnusedFiles,
    probeSingleAudio,
    renderEpisodeLiquid,
};

/**
 * Unified SiteBuilderPlugin factory for @20dimensions/3c3e.
 */
export function liquidPodcastPlugin(config: PodcastPluginConfig) {
    const store = new PodcastStore(config);

    return {
        name: "3c3e-podcast",
        vitePlugins: [podcastVitePlugin(config, store)],
        liquidPlugins: [podcastLiquidPlugin(config, store)],
        validate: (context: SiteValidationContextLike) =>
            validatePodcast(context, config, store),
    };
}
