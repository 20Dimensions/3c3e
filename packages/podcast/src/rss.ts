import type { PodcastEpisode, PodcastPluginConfig } from "./types.js";

/** Escape special characters for XML text nodes and attributes */
export function escapeXml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

/** Wrap HTML content inside a safe CDATA section, splitting any `]]>` sequences */
export function wrapCdata(html: string): string {
    return `<![CDATA[${html.replace(/\]\]>/g, "]]]]><![CDATA[>")}]]>`;
}

/** Format an ISO-8601 date string into a valid RFC-2822 UTC pubDate */
export function formatRfc2822Date(dateStr: string): string {
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) {
        return new Date(0).toUTCString();
    }
    return parsed.toUTCString();
}

/** Build a Podcasting 2.0 JSON Chapters 1.2.0 payload */
export function generateChaptersJson(episode: PodcastEpisode): string {
    const payload = {
        version: "1.2.0",
        title: episode.title,
        chapters: (episode.chapters || []).map((chapter) => ({
            startTime: chapter.startTime,
            title: chapter.title,
            ...(chapter.url ? { url: chapter.url } : {}),
            ...(chapter.img ? { img: chapter.img } : {}),
        })),
    };
    return JSON.stringify(payload, null, 2);
}

/** Generate an Apple Podcasts, Spotify, and Podcasting 2.0 compliant RSS 2.0 XML document */
export function generatePodcastRss(
    config: PodcastPluginConfig,
    episodes: PodcastEpisode[],
    domainOverride?: string
): string {
    const domain = (domainOverride || config.domain || "").replace(/\/$/, "");
    const feedPath = config.feedPath || "/feed.xml";
    const coverPath = config.coverOutputPath || "/podcast-cover.jpg";
    const feedUrl = `${domain}${feedPath.startsWith("/") ? feedPath : `/${feedPath}`}`;
    const coverUrl = `${domain}${coverPath.startsWith("/") ? coverPath : `/${coverPath}`}`;
    const homeUrl = `${domain}/${config.defaultLanguage || "de"}/`;

    const published = episodes.filter((ep) => !ep.draft && ep.audioUrl);
    const lastBuildDate =
        published.length > 0
            ? formatRfc2822Date(published[0].pubDate)
            : new Date().toUTCString();

    const lines: string[] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"',
        '  xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"',
        '  xmlns:content="http://purl.org/rss/1.0/modules/content/"',
        '  xmlns:atom="http://www.w3.org/2005/Atom"',
        '  xmlns:podcast="https://podcastindex.org/namespace/1.0">',
        "  <channel>",
        `    <title>${escapeXml(config.title)}</title>`,
        `    <link>${escapeXml(homeUrl)}</link>`,
        `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
        `    <description>${escapeXml(config.description)}</description>`,
        `    <language>${escapeXml(config.language)}</language>`,
        `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
        `    <generator>@20dimensions/3c3e-podcast</generator>`,
    ];

    if (config.copyright) {
        lines.push(`    <copyright>${escapeXml(config.copyright)}</copyright>`);
    }
    if (config.subtitle) {
        lines.push(`    <itunes:subtitle>${escapeXml(config.subtitle)}</itunes:subtitle>`);
    }

    lines.push(
        `    <itunes:author>${escapeXml(config.author)}</itunes:author>`,
        `    <itunes:summary>${escapeXml(config.description)}</itunes:summary>`,
        `    <itunes:type>${config.type || "episodic"}</itunes:type>`,
        `    <itunes:explicit>${config.explicit ? "true" : "false"}</itunes:explicit>`,
        `    <itunes:image href="${escapeXml(coverUrl)}" />`,
        "    <image>",
        `      <url>${escapeXml(coverUrl)}</url>`,
        `      <title>${escapeXml(config.title)}</title>`,
        `      <link>${escapeXml(homeUrl)}</link>`,
        "    </image>",
        "    <itunes:owner>",
        `      <itunes:name>${escapeXml(config.owner.name)}</itunes:name>`,
        `      <itunes:email>${escapeXml(config.owner.email)}</itunes:email>`,
        "    </itunes:owner>"
    );

    if (config.podcastGuid) {
        lines.push(`    <podcast:guid>${escapeXml(config.podcastGuid)}</podcast:guid>`);
    }

    lines.push(
        `    <podcast:locked owner="${escapeXml(config.owner.email)}">${config.locked !== false ? "yes" : "no"}</podcast:locked>`
    );

    if (config.newFeedUrl) {
        lines.push(`    <itunes:new-feed-url>${escapeXml(config.newFeedUrl)}</itunes:new-feed-url>`);
    }

    for (const cat of config.categories) {
        if (cat.subcategory) {
            lines.push(
                `    <itunes:category text="${escapeXml(cat.name)}">`,
                `      <itunes:category text="${escapeXml(cat.subcategory)}" />`,
                "    </itunes:category>"
            );
        } else {
            lines.push(`    <itunes:category text="${escapeXml(cat.name)}" />`);
        }
    }

    if (config.hosts) {
        for (const host of config.hosts) {
            const hrefAttr = host.url ? ` href="${escapeXml(host.url)}"` : "";
            const imgAttr = host.img ? ` img="${escapeXml(host.img)}"` : "";
            lines.push(
                `    <podcast:person role="${escapeXml(host.role || "host")}"${hrefAttr}${imgAttr}>${escapeXml(host.name)}</podcast:person>`
            );
        }
    }

    for (const ep of published) {
        const epTitle = ep.episodeCode ? `${ep.title}` : ep.title;
        lines.push(
            "    <item>",
            `      <title>${escapeXml(epTitle)}</title>`,
            `      <link>${escapeXml(ep.url)}</link>`,
            `      <guid isPermaLink="false">${escapeXml(ep.guid)}</guid>`,
            `      <pubDate>${formatRfc2822Date(ep.pubDate)}</pubDate>`,
            `      <description>${escapeXml(ep.summary)}</description>`,
            `      <content:encoded>${wrapCdata(ep.contentHtml)}</content:encoded>`,
            `      <enclosure url="${escapeXml(ep.audioUrl)}" length="${Math.max(0, Math.round(ep.byteLength))}" type="${escapeXml(ep.mimeType)}" />`,
            `      <itunes:title>${escapeXml(epTitle)}</itunes:title>`,
            `      <itunes:summary>${escapeXml(ep.summary)}</itunes:summary>`,
            `      <itunes:duration>${Math.max(0, Math.round(ep.duration))}</itunes:duration>`,
            `      <itunes:episodeType>${ep.episodeType}</itunes:episodeType>`,
            `      <itunes:explicit>${ep.explicit ? "true" : "false"}</itunes:explicit>`
        );

        if (ep.subtitle) {
            lines.push(`      <itunes:subtitle>${escapeXml(ep.subtitle)}</itunes:subtitle>`);
        }

        // Apple Podcasts requires integer values for <itunes:episode> and <itunes:season>
        if (typeof ep.episodeNumber === "number" && Number.isInteger(ep.episodeNumber) && ep.episodeNumber > 0) {
            lines.push(`      <itunes:episode>${ep.episodeNumber}</itunes:episode>`);
        }
        if (typeof ep.season === "number" && Number.isInteger(ep.season) && ep.season > 0) {
            lines.push(`      <itunes:season>${ep.season}</itunes:season>`);
        }

        if (ep.image) {
            const epImgUrl = /^https?:\/\//i.test(ep.image)
                ? ep.image
                : `${domain}${ep.image.startsWith("/") ? ep.image : `/${ep.image}`}`;
            lines.push(`      <itunes:image href="${escapeXml(epImgUrl)}" />`);
        }

        if (ep.guest?.name) {
            const hrefAttr = ep.guest.url ? ` href="${escapeXml(ep.guest.url)}"` : "";
            lines.push(
                `      <podcast:person role="guest"${hrefAttr}>${escapeXml(ep.guest.name)}</podcast:person>`
            );
        }

        if (ep.chaptersPath && ep.chapters && ep.chapters.length > 0) {
            lines.push(
                `      <podcast:chapters url="${escapeXml(`${domain}${ep.chaptersPath}`)}" type="application/json+chapters" />`
            );
        }

        if (ep.transcript) {
            const trUrl = /^https?:\/\//i.test(ep.transcript)
                ? ep.transcript
                : `${domain}${ep.transcript.startsWith("/") ? ep.transcript : `/${ep.transcript}`}`;
            const trType = trUrl.endsWith(".vtt")
                ? "text/vtt"
                : trUrl.endsWith(".srt")
                  ? "application/srt"
                  : "text/plain";
            lines.push(`      <podcast:transcript url="${escapeXml(trUrl)}" type="${trType}" />`);
        }

        lines.push("    </item>");
    }

    lines.push("  </channel>", "</rss>");
    return lines.join("\n") + "\n";
}
