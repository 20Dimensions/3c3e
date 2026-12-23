import { describe, it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Liquid } from "liquidjs";
import matter from "gray-matter";
import {
    PodcastStore,
    generatePodcastRss,
    podcastLiquidPlugin,
    validatePodcast,
    formatPodcastDuration,
    formatIsoDuration,
    applyAnalyticsPrefix,
    slugifyGerman,
    scanExistingEpisodes,
    renderEpisodeLiquid,
    type PodcastPluginConfig,
} from "../src/index.js";
import { validateRssXml } from "../src/cli.js";

const baseConfig: PodcastPluginConfig = {
    title: "Bodybuildertauben",
    description: "Der erste Podcast über Bodybuildertauben & die Unterwelt.",
    author: "The Bodybuildertauben Crew",
    language: "de-DE",
    owner: { name: "Annika & Chris", email: "hello@bodybuildertauben.de" },
    categories: [
        { name: "Comedy", subcategory: "Improv" },
        { name: "Fiction", subcategory: "Comedy Fiction" },
    ],
    explicit: false,
    coverImage: "cover.jpg",
    audioBaseUrl: "https://audio.bodybuildertauben.de",
    domain: "https://bodybuildertauben.de",
    defaultLanguage: "de",
    hosts: [
        { name: "Annika", role: "host" },
        { name: "Chris", role: "host" },
    ],
    platforms: {
        spotify: "https://open.spotify.com/show/0RziCBBlM57DiuP3X2koyJ",
    },
};

describe("@20dimensions/3c3e-podcast", () => {
    it("generates spec-compliant RSS 2.0 XML with iTunes & Podcasting 2.0 tags", async () => {
        const store = new PodcastStore(baseConfig);
        store.setSiteContext(process.cwd(), "https://bodybuildertauben.de", "de");

        await store.syncFromPages([
            {
                sourcePath: "ep10.liquid",
                identifier: "bbt-10",
                canonicalSlug: "episoden/bbt-10",
                slugs: { de: "episoden/bbt-10" },
                content: "",
                frontmatter: {
                    episode: {
                        guid: "bbt-10",
                        title: "paulas confession, eistee what else?! - BBT 10",
                        summary: "Unser Gast Paula präsentiert Beach Taube Babsi & mehr.",
                        contentHtml: "<p>Shownotes mit ]]&gt; und ]]> Test</p>",
                        pubDate: "2020-07-23T06:00:00Z",
                        audio: "bbt-10.m4a",
                        byteLength: 48413497,
                        duration: 2988,
                        episodeNumber: 10,
                        episodeType: "full",
                        guest: { name: "Paula", pigeonName: "Beach Taube Babsi" },
                        chapters: [{ startTime: 0, title: "Intro" }],
                    },
                },
            },
            {
                sourcePath: "ep7-2.liquid",
                identifier: "bbt-07-2",
                canonicalSlug: "episoden/bbt-7-2",
                slugs: { de: "episoden/bbt-7-2" },
                content: "",
                frontmatter: {
                    episode: {
                        guid: "bbt-07-2",
                        title: "jochen hat nen vogel - BBT 7.2",
                        summary: "Teil 2 Improtheater mit Jochen.",
                        pubDate: "2020-06-11T06:00:00Z",
                        audio: "bbt-7-2.m4a",
                        byteLength: 35462313,
                        duration: 2188,
                        episodeNumber: 7.2,
                        episodeType: "full",
                    },
                },
            },
        ]);

        const xml = generatePodcastRss(baseConfig, store.getEpisodes(), "https://bodybuildertauben.de");

        expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
        expect(xml).toContain('<atom:link href="https://bodybuildertauben.de/feed.xml" rel="self" type="application/rss+xml" />');
        expect(xml).toContain("<itunes:episode>10</itunes:episode>");
        // Non-integer 7.2 must not emit <itunes:episode> per Apple Podcasts validator rules
        expect(xml).not.toContain("<itunes:episode>7.2</itunes:episode>");
        expect(xml).toContain('<enclosure url="https://audio.bodybuildertauben.de/bbt-10.m4a" length="48413497" type="audio/mp4" />');
        expect(xml).toContain("]]]]><![CDATA[>");
        expect(xml).toContain('<podcast:person role="guest">Paula</podcast:person>');
        expect(xml).toContain('<podcast:chapters url="https://bodybuildertauben.de/chapters/bbt-10.json"');

        const validation = validateRssXml(xml);
        expect(validation.valid).toBe(true);
        expect(validation.itemCount).toBe(2);
    });

    it("applies OP3 analytics prefix cleanly", () => {
        expect(applyAnalyticsPrefix("https://audio.bodybuildertauben.de/ep1.m4a", "https://op3.dev/e/")).toBe(
            "https://op3.dev/e/audio.bodybuildertauben.de/ep1.m4a"
        );
    });

    it("renders Liquid tags and filters cleanly", async () => {
        const store = new PodcastStore(baseConfig);
        store.setSiteContext(process.cwd(), "https://bodybuildertauben.de", "de");
        store.setMode("serve");

        await store.syncFromPages([
            {
                sourcePath: "trailer.liquid",
                identifier: "bbt-trailer",
                canonicalSlug: "episoden/trailer",
                slugs: { de: "episoden/trailer" },
                content: "",
                frontmatter: {
                    episode: {
                        guid: "bbt-trailer",
                        title: "Trailer",
                        summary: "Trailer",
                        pubDate: "2019-08-07T06:00:00Z",
                        audio: "trailer.m4a",
                        byteLength: 1620249,
                        duration: 98,
                        episodeType: "trailer",
                    },
                },
            },
            {
                sourcePath: "ep1.liquid",
                identifier: "bbt-01",
                canonicalSlug: "episoden/bbt-1",
                slugs: { de: "episoden/bbt-1" },
                content: "",
                frontmatter: {
                    episode: {
                        guid: "bbt-01",
                        title: "Folge 1",
                        summary: "Pilot",
                        pubDate: "2019-08-08T06:00:00Z",
                        audio: "ep1.m4a",
                        byteLength: 49477029,
                        duration: 4402,
                        episodeNumber: 1,
                        episodeType: "full",
                    },
                },
            },
        ]);

        const engine = new Liquid();
        engine.plugin(podcastLiquidPlugin(baseConfig, store));

        const tpl = `{% podcast_show as show %}{% podcast_episodes exclude_trailer: true as eps %}{{ show.episodeCount }}|{{ eps.size }}|{{ eps[0].duration | podcast_duration }}|{{ eps[0].duration | podcast_duration: 'clock' }}|{{ eps[0] | podcast_audio_url }}`;
        const output = await engine.parseAndRender(tpl);

        expect(output).toBe("2|1|1 Std. 13 Min.|1:13:22|https://audio.bodybuildertauben.de/ep1.m4a");
        expect(formatPodcastDuration(2988, "clock")).toBe("49:48");
        expect(formatIsoDuration(4402)).toBe("PT1H13M22S");
    });

    it("detects duplicate GUIDs, missing enclosures, and invalid cover format in validatePodcast", async () => {
        const tmp = await mkdtemp(join(tmpdir(), "3c3e-podcast-test-"));
        try {
            await writeFile(join(tmp, "cover.webp"), "fake");

            const badConfig: PodcastPluginConfig = {
                ...baseConfig,
                coverImage: "cover.webp",
                owner: { name: "Test", email: "invalid-email" },
            };
            const store = new PodcastStore(badConfig);

            const warnings = await validatePodcast(
                {
                    config: { root: tmp, domain: "https://bodybuildertauben.de", defaultLanguage: "de" },
                    pages: [
                        {
                            sourcePath: "a.liquid",
                            identifier: "a",
                            canonicalSlug: "a",
                            slugs: { de: "a" },
                            content: "",
                            frontmatter: {
                                episode: {
                                    guid: "dup-1",
                                    summary: "A",
                                    pubDate: "bad-date",
                                    audio: "",
                                    byteLength: 0,
                                    duration: 0,
                                },
                            },
                        },
                        {
                            sourcePath: "b.liquid",
                            identifier: "b",
                            canonicalSlug: "b",
                            slugs: { de: "b" },
                            content: "",
                            frontmatter: {
                                episode: {
                                    guid: "dup-1",
                                    summary: "B",
                                    pubDate: "2020-01-01T00:00:00Z",
                                    audio: "b.m4a",
                                    byteLength: 100,
                                    duration: 60,
                                },
                            },
                        },
                    ],
                },
                badConfig,
                store
            );

            const types = warnings.map((w) => w.type);
            expect(types).toContain("podcast-config");
            expect(types).toContain("podcast-cover");
            expect(types).toContain("podcast-guid");
            expect(types).toContain("podcast-date");
            expect(types).toContain("podcast-enclosure");
            expect(types).toContain("podcast-duration");
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    });

    it("catches unknown keys, invalid enums/numbers, missing summary, missing image, and invalid chapters", async () => {
        const tmp = await mkdtemp(join(tmpdir(), "3c3e-podcast-schema-"));
        try {
            await writeFile(join(tmp, "cover.jpg"), "fake-jpg");
            const store = new PodcastStore(baseConfig);

            const warnings = await validatePodcast(
                {
                    config: { root: tmp, domain: "https://bodybuildertauben.de", defaultLanguage: "de" },
                    pages: [
                        {
                            sourcePath: "bad-schema.liquid",
                            identifier: "bad-schema",
                            canonicalSlug: "episoden/bad",
                            slugs: { de: "episoden/bad" },
                            content: "",
                            frontmatter: {
                                episode: {
                                    guid: "bad-schema",
                                    pubdate: "2020-01-01T00:00:00Z", // typo key
                                    pubDate: "2020-01-01T00:00:00Z",
                                    episodeType: "interview", // invalid enum
                                    episodeNumber: -3, // non-positive
                                    summary: "   ", // blank
                                    audio: "bad.m4a",
                                    byteLength: 500,
                                    duration: 120,
                                    image: "src/images/tauben/missing.png",
                                    chapters: [{ startTime: -5, title: "" }],
                                },
                            },
                        },
                    ],
                },
                baseConfig,
                store
            );

            const types = warnings.map((w) => w.type);
            expect(types).toContain("podcast-schema");
            expect(types).toContain("podcast-metadata");
            expect(types).toContain("podcast-image");
            expect(types).toContain("podcast-chapters");
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    });

    it("scaffolds episode .liquid templates cleanly with German slugification and episode scan", async () => {
        expect(slugifyGerman("Größte Taube über Köln - BBT 12")).toBe("groesste-taube-ueber-koeln-bbt-12");
        expect(slugifyGerman(" —... Hallo... Welt! — ")).toBe("hallo-welt");
        expect(slugifyGerman("...")).toBe("");

        const tmp = await mkdtemp(join(tmpdir(), "3c3e-podcast-scaffold-"));
        try {
            const epDir = join(tmp, "bbt-11");
            await mkdir(epDir, { recursive: true });
            await writeFile(
                join(epDir, "index.liquid"),
                `---\nepisode:\n  guid: bbt-11\n  episodeNumber: 11\n  episodeCode: "BBT 11"\n  audio: "bbt-11.m4a"\n  image: "src/images/tauben/bapsi.png"\n---\n`,
                "utf-8"
            );

            const scan = await scanExistingEpisodes(tmp);
            expect(scan.nextEpisodeNumber).toBe(12);
            expect(scan.detectedPrefix).toBe("BBT");
            expect(scan.usedAudioFiles.has("bbt-11.m4a")).toBe(true);
            expect(scan.usedGuids.has("bbt-11")).toBe(true);

            const rendered = renderEpisodeLiquid({
                identifier: "bbt-12",
                slug: "episoden/groesste-taube-ueber-koeln-bbt-12",
                pageTitle: 'Folge 12: "Tauben & Co." – Bodybuildertauben',
                description: "Test: mit Doppelpunkt & Sonderzeichen!",
                guid: "bbt-12",
                episodeNumber: 12,
                episodeCode: "BBT 12",
                episodeType: "full",
                title: 'Folge 12: "Tauben & Co."',
                summary: "Test: mit Doppelpunkt & Sonderzeichen!",
                pubDate: "2026-12-15T06:00:00Z",
                audio: "bbt-12.m4a",
                byteLength: 1234567,
                mimeType: "audio/mp4",
                duration: 1800,
                guestName: "Max",
                pigeonName: "Dom-Taube",
            });

            const parsed = matter(rendered);
            expect(parsed.data.identifier).toBe("bbt-12");
            expect(parsed.data.episode.episodeNumber).toBe(12);
            expect(parsed.data.episode.title).toBe('Folge 12: "Tauben & Co."');
            expect(parsed.data.episode.guest.pigeonName).toBe("Dom-Taube");
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    });

    it("unwraps page.episode in podcast_episode_json_ld and podcast_audio_url", async () => {
        const store = new PodcastStore(baseConfig);
        store.setSiteContext(process.cwd(), "https://bodybuildertauben.de", "de");
        await store.syncFromPages([
            {
                sourcePath: "ep42.liquid",
                identifier: "ep-42",
                canonicalSlug: "s2/ep-42",
                slugs: { de: "s2/ep-42" },
                content: "",
                frontmatter: {
                    episode: {
                        guid: "ep-42-guid",
                        title: "Episode 42",
                        summary: "Summary 42",
                        pubDate: "2026-01-15T10:00:00Z",
                        audio: "ep-42.m4a",
                        byteLength: 1024,
                        duration: 600,
                        episodeNumber: 42,
                        chapters: [{ startTime: 0, title: "Start" }],
                    },
                },
            },
        ]);

        const engine = new Liquid();
        engine.plugin(podcastLiquidPlugin(baseConfig, store));
        const page = {
            identifier: "ep-42",
            episode: { guid: "ep-42-guid", audio: "ep-42.m4a" },
        };
        const audio = await engine.parseAndRender("{{ page | podcast_audio_url }}", { page });
        expect(audio).toBe("https://audio.bodybuildertauben.de/ep-42.m4a");

        const jsonStr = await engine.parseAndRender(
            "{{ page | podcast_episode_json_ld | json }}",
            { page, canonicalUrl: "https://bodybuildertauben.de/de/s2/ep-42/" }
        );
        const ld = JSON.parse(jsonStr);
        expect(ld["@type"]).toBe("PodcastEpisode");
        expect(ld.datePublished).toBe("2026-01-15T10:00:00Z");
        expect(ld.episodeNumber).toBe(42);
        expect(ld.timeRequired).toBe("PT10M");
        expect(ld.associatedMedia.contentUrl).toBe("https://audio.bodybuildertauben.de/ep-42.m4a");

        // chaptersPath uses GUID rather than leaf slug to prevent cross-season collisions
        expect(store.getEpisodeByGuid("ep-42-guid")?.chaptersPath).toBe("/chapters/ep-42-guid.json");
    });

    it("quotes identifier and slug safely in YAML frontmatter when containing special characters", () => {
        const rendered = renderEpisodeLiquid({
            identifier: "ep:42 #special",
            slug: "episoden/ep:42",
            pageTitle: "Special",
            description: "Desc",
            guid: "ep:42 #special",
            episodeCode: "EP 42",
            episodeType: "full",
            title: "Special",
            summary: "Desc",
            pubDate: "2026-01-15T10:00:00Z",
            audio: "ep-42.m4a",
            byteLength: 100,
            mimeType: "audio/mp4",
            duration: 60,
        });
        const parsed = matter(rendered);
        expect(parsed.data.identifier).toBe("ep:42 #special");
        expect(parsed.data.slug).toBe("episoden/ep:42");
    });
});
