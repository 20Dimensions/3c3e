/** Category entry following Apple Podcasts specification */
export interface PodcastCategory {
    name: string;
    subcategory?: string;
}

/** Podcast owner (required by Apple Podcasts) */
export interface PodcastOwner {
    name: string;
    email: string;
}

/** Host or contributor profile for Podcasting 2.0 <podcast:person> */
export interface PodcastPerson {
    name: string;
    role?: "host" | "co-host" | "guest" | "editor" | "producer";
    group?: string;
    url?: string;
    img?: string;
}

/** Optional external platform links for templates & Schema.org sameAs */
export interface PodcastPlatforms {
    spotify?: string;
    apple?: string;
    youtube?: string;
    instagram?: string;
    pocketCasts?: string;
    amazon?: string;
    deezer?: string;
    rss?: string;
    [key: string]: string | undefined;
}

/** Configuration passed to liquidPodcastPlugin() */
export interface PodcastPluginConfig {
    /** Show title */
    title: string;
    /** Optional short subtitle */
    subtitle?: string;
    /** Rich show description (used in RSS <description>, <itunes:summary>, and Schema.org) */
    description: string;
    /** Show author / creator name */
    author: string;
    /** BCP-47 / RSS language code, e.g. 'de-DE' or 'de' */
    language: string;
    /** Copyright string, e.g. '© 2026 The Bodybuildertauben Crew' */
    copyright?: string;
    /** Apple Podcasts owner contact */
    owner: PodcastOwner;
    /** Apple Podcasts categories */
    categories: PodcastCategory[];
    /** Explicit content flag */
    explicit: boolean;
    /** Show type ('episodic' or 'serial'). Default: 'episodic' */
    type?: "episodic" | "serial";
    /** Source path to local square JPEG/PNG cover artwork (1400–3000px) */
    coverImage: string;
    /** Public path where the cover artwork is emitted. Default: '/podcast-cover.jpg' */
    coverOutputPath?: string;
    /** Public path where the RSS feed is emitted. Default: '/feed.xml' */
    feedPath?: string;
    /** Public base URL for hosted audio enclosures (e.g. 'https://audio.bodybuildertauben.de') */
    audioBaseUrl: string;
    /** Optional local folder containing master audio files for dev streaming & auto-probing */
    localAudioDir?: string;
    /** Optional transparent analytics prefix (e.g. 'https://op3.dev/e/') */
    analyticsPrefix?: string;
    /** Optional Podcasting 2.0 UUIDv5 GUID */
    podcastGuid?: string;
    /** Podcasting 2.0 <podcast:locked>. Default: true */
    locked?: boolean;
    /** Optional <itunes:new-feed-url> for feed migrations */
    newFeedUrl?: string;
    /** Show hosts emitted as <podcast:person> */
    hosts?: PodcastPerson[];
    /** External platform URLs */
    platforms?: PodcastPlatforms;
    /** Canonical production domain (auto-detected from liquid-site-builder if omitted) */
    domain?: string;
    /** Default language code (auto-detected from liquid-site-builder if omitted) */
    defaultLanguage?: string;
}

/** Episode guest metadata */
export interface PodcastGuest {
    name: string;
    handle?: string;
    url?: string;
    pigeonName?: string;
    pigeonSlug?: string;
    bio?: string;
}

/** Episode YouTube highlight clip */
export interface PodcastYouTubeClip {
    id: string;
    title: string;
    duration?: string;
}

/** Podcasting 2.0 Chapter marker */
export interface PodcastChapter {
    startTime: number;
    title: string;
    url?: string;
    img?: string;
}

/** Frontmatter shape under `episode:` in an episode .liquid file */
export interface PodcastEpisodeInput {
    guid: string;
    title?: string;
    subtitle?: string;
    summary: string;
    contentHtml?: string;
    pubDate: string;
    audio: string;
    byteLength?: number;
    mimeType?: string;
    duration?: number;
    episodeNumber?: number;
    episodeCode?: string;
    season?: number;
    episodeType?: "full" | "trailer" | "bonus";
    explicit?: boolean;
    image?: string;
    guest?: PodcastGuest;
    youtubeId?: string;
    youtubeHighlights?: PodcastYouTubeClip[];
    chapters?: PodcastChapter[];
    transcript?: string;
    keywords?: string[];
    draft?: boolean;
}

/** Resolved episode descriptor stored in PodcastStore */
export interface PodcastEpisode {
    guid: string;
    slug: string;
    identifier: string | number;
    url: string;
    relativeUrl: string;
    title: string;
    subtitle?: string;
    summary: string;
    contentHtml: string;
    pubDate: string;
    audio: string;
    audioUrl: string;
    devAudioUrl: string;
    hasLocalAudio: boolean;
    byteLength: number;
    mimeType: string;
    duration: number;
    episodeNumber?: number;
    episodeCode?: string;
    season?: number;
    episodeType: "full" | "trailer" | "bonus";
    explicit: boolean;
    image?: string;
    guest?: PodcastGuest;
    youtubeId?: string;
    youtubeHighlights?: PodcastYouTubeClip[];
    chapters?: PodcastChapter[];
    chaptersPath?: string;
    transcript?: string;
    keywords?: string[];
    draft: boolean;
    sourcePath?: string;
}

/** Validation warning compatible with @20dimensions/3c3e */
export interface PodcastValidationWarning {
    type: string;
    message: string;
    file?: string;
    line?: number;
}
