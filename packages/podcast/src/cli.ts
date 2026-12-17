#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFile } from "music-metadata";
import { inferAudioMimeType } from "./store.js";
import { runNewEpisodeCli } from "./scaffold.js";

interface ProbeResult {
    file: string;
    byteLength: number;
    durationSeconds: number;
    mimeType: string;
}

const SUPPORTED_AUDIO_EXTS = new Set([".m4a", ".mp3", ".mp4", ".aac", ".ogg", ".opus", ".wav"]);

async function runProbe(audioDirArg: string): Promise<void> {
    const audioDir = resolve(process.cwd(), audioDirArg);
    if (!existsSync(audioDir)) {
        console.error(`Audio directory not found: ${audioDir}`);
        process.exit(1);
    }

    const entries = (await readdir(audioDir)).sort();
    const results: ProbeResult[] = [];

    for (const file of entries) {
        if (!SUPPORTED_AUDIO_EXTS.has(extname(file).toLowerCase())) continue;
        const abs = join(audioDir, file);
        const fileStat = await stat(abs);
        if (!fileStat.isFile()) continue;

        let durationSeconds = 0;
        try {
            const meta = await parseFile(abs, { duration: true, skipCovers: true });
            if (typeof meta.format.duration === "number" && Number.isFinite(meta.format.duration)) {
                durationSeconds = Math.round(meta.format.duration);
            }
        } catch {
            // Leave 0 if unreadable
        }

        results.push({
            file,
            byteLength: fileStat.size,
            durationSeconds,
            mimeType: inferAudioMimeType(file),
        });
    }

    console.log(JSON.stringify(results, null, 2));
}

export function validateRssXml(xml: string): { valid: boolean; errors: string[]; itemCount: number } {
    const errors: string[] = [];

    if (!xml.includes('<?xml version="1.0"') || !xml.includes("<rss")) {
        errors.push("Missing XML declaration or <rss> root element.");
    }
    if (!xml.includes("<channel>") || !xml.includes("</channel>")) {
        errors.push("Missing <channel> container.");
    }
    for (const tag of ["<title>", "<description>", "<language>", "<itunes:owner>", "<itunes:image", "<atom:link"]) {
        if (!xml.includes(tag)) {
            errors.push(`Missing required channel element: ${tag}`);
        }
    }

    const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
    if (itemMatches.length === 0) {
        errors.push("Feed contains zero <item> episodes.");
    }

    const guids = new Set<string>();
    for (let i = 0; i < itemMatches.length; i++) {
        const block = itemMatches[i][1];
        const title = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || `item #${i + 1}`;
        const guid = block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/)?.[1]?.trim();
        const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim();
        const enclosure = block.match(/<enclosure\s+([^>]+?)\/>/);
        const duration = block.match(/<itunes:duration>([\s\S]*?)<\/itunes:duration>/)?.[1]?.trim();

        if (!guid) {
            errors.push(`Item '${title}' is missing <guid>.`);
        } else if (guids.has(guid)) {
            errors.push(`Duplicate <guid> detected: '${guid}'.`);
        } else {
            guids.add(guid);
        }

        if (!pubDate || Number.isNaN(Date.parse(pubDate))) {
            errors.push(`Item '${title}' has invalid <pubDate>: '${pubDate ?? ""}'.`);
        }

        if (!enclosure) {
            errors.push(`Item '${title}' is missing <enclosure>.`);
        } else {
            const attrs = enclosure[1];
            const urlMatch = attrs.match(/url="([^"]+)"/);
            const lenMatch = attrs.match(/length="(\d+)"/);
            const typeMatch = attrs.match(/type="([^"]+)"/);
            if (!urlMatch || !/^https?:\/\//i.test(urlMatch[1])) {
                errors.push(`Item '${title}' has invalid enclosure url.`);
            }
            if (!lenMatch || Number.parseInt(lenMatch[1], 10) <= 0) {
                errors.push(`Item '${title}' has non-positive enclosure length.`);
            }
            if (!typeMatch) {
                errors.push(`Item '${title}' is missing enclosure type.`);
            }
        }

        if (!duration || Number.parseInt(duration, 10) <= 0) {
            errors.push(`Item '${title}' has non-positive <itunes:duration>.`);
        }
    }

    return { valid: errors.length === 0, errors, itemCount: itemMatches.length };
}

async function runValidate(feedArg: string): Promise<void> {
    const absFeed = resolve(process.cwd(), feedArg);
    if (!existsSync(absFeed)) {
        console.error(`RSS feed file not found: ${absFeed}`);
        process.exit(1);
    }

    const xml = await readFile(absFeed, "utf-8");
    const result = validateRssXml(xml);

    if (!result.valid) {
        console.error(`RSS validation failed (${result.errors.length} error(s)):`);
        for (const err of result.errors) {
            console.error(`  - ${err}`);
        }
        process.exit(1);
    }

    console.log(`RSS feed valid (${result.itemCount} episode(s)): ${absFeed}`);
}

// npm runs the binary via a symlink named 3c3e-podcast on Unix.
const isCliEntry = process.argv[1] && existsSync(process.argv[1])
    && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCliEntry) {
    const [, , command, target] = process.argv;
    if (command === "probe" && target) {
        await runProbe(target);
    } else if (command === "validate" && target) {
        await runValidate(target);
    } else if (command === "new") {
        await runNewEpisodeCli(process.argv.slice(3));
    } else {
        console.error("Usage: 3c3e-podcast <probe <audioDir> | validate <feedXml> | new [options]>");
        process.exit(1);
    }
}
