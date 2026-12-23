import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import matter from "gray-matter";
import { parseFile } from "music-metadata";
import { inferAudioMimeType } from "./store.js";

const AUDIO_EXTS = new Set([".m4a", ".mp3", ".mp4", ".aac", ".ogg", ".opus", ".wav"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export interface ExistingEpisodesScan {
    nextEpisodeNumber: number;
    usedAudioFiles: Set<string>;
    usedImages: Set<string>;
    usedGuids: Set<string>;
    detectedPrefix: string;
}

export interface ProbedAudioMeta {
    byteLength: number;
    durationSeconds: number;
    mimeType: string;
}

export interface EpisodeScaffoldInput {
    identifier: string;
    slug: string;
    pageTitle: string;
    description: string;
    guid: string;
    episodeNumber?: number;
    episodeCode: string;
    episodeType: "full" | "trailer" | "bonus";
    title: string;
    summary: string;
    pubDate: string;
    audio: string;
    byteLength: number;
    mimeType: string;
    duration: number;
    image?: string;
    guestName?: string;
    // TODO: deprecate show-specific pigeonName alias in v1.0
    pigeonName?: string;
    guestBio?: string;
    draft?: boolean;
}

/** Convert German & Latin strings into clean URL slugs */
export function slugifyGerman(input: string): string {
    return input
        .toLowerCase()
        .replace(/ä/g, "ae")
        .replace(/ö/g, "oe")
        .replace(/ü/g, "ue")
        .replace(/ß/g, "ss")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
}

async function collectLiquidFiles(dir: string): Promise<string[]> {
    if (!existsSync(dir)) return [];
    const out: string[] = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...(await collectLiquidFiles(full)));
        } else if (entry.isFile() && entry.name.endsWith(".liquid")) {
            out.push(full);
        }
    }
    return out;
}

/** Scan existing episode templates to infer next episode number, prefix, and used files */
export async function scanExistingEpisodes(pagesDir: string): Promise<ExistingEpisodesScan> {
    const absPagesDir = resolve(process.cwd(), pagesDir);
    const files = await collectLiquidFiles(absPagesDir);
    const usedAudioFiles = new Set<string>();
    const usedImages = new Set<string>();
    const usedGuids = new Set<string>();

    let maxNum = 0;
    let detectedPrefix = "EP";

    for (const file of files) {
        const raw = await readFile(file, "utf-8");
        const parsed = matter(raw);
        const ep = parsed.data?.episode as Record<string, unknown> | undefined;
        if (!ep || typeof ep !== "object") continue;

        if (typeof ep.episodeNumber === "number" && Number.isFinite(ep.episodeNumber)) {
            maxNum = Math.max(maxNum, Math.floor(ep.episodeNumber));
        }
        if (typeof ep.guid === "string" && ep.guid.trim()) {
            usedGuids.add(ep.guid.trim());
        }
        if (typeof ep.audio === "string" && ep.audio.trim()) {
            usedAudioFiles.add(basename(ep.audio.trim()));
        }
        if (typeof ep.image === "string" && ep.image.trim()) {
            usedImages.add(ep.image.trim().replace(/^\/+/, ""));
        }
        if (typeof ep.episodeCode === "string") {
            const match = ep.episodeCode.trim().match(/^([A-Za-z]+)\s+\d+/);
            if (match) {
                detectedPrefix = match[1].toUpperCase();
            }
        }
    }

    return {
        nextEpisodeNumber: maxNum + 1,
        usedAudioFiles,
        usedImages,
        usedGuids,
        detectedPrefix,
    };
}

/** Find files in a directory not yet referenced by any episode */
export async function findUnusedFiles(
    dir: string,
    allowedExts: Set<string>,
    usedSet: Set<string>,
    cwdRelative = false
): Promise<string[]> {
    const absDir = resolve(process.cwd(), dir);
    if (!existsSync(absDir)) return [];

    const entries = (await readdir(absDir)).sort();
    const unused: string[] = [];
    for (const name of entries) {
        if (!allowedExts.has(extname(name).toLowerCase())) continue;
        const abs = join(absDir, name);
        const rel = relative(process.cwd(), abs).replace(/\\/g, "/");
        if (usedSet.has(name) || usedSet.has(rel)) continue;
        unused.push(cwdRelative ? rel : name);
    }
    return unused;
}

/** Probe audio file size, duration, and MIME type */
export async function probeSingleAudio(absAudioPath: string): Promise<ProbedAudioMeta> {
    const info = await stat(absAudioPath);
    let durationSeconds = 0;
    try {
        const meta = await parseFile(absAudioPath, { duration: true, skipCovers: true });
        if (typeof meta.format.duration === "number" && Number.isFinite(meta.format.duration)) {
            durationSeconds = Math.round(meta.format.duration);
        }
    } catch {
        // Leave 0 if unreadable
    }
    return {
        byteLength: info.size,
        durationSeconds,
        mimeType: inferAudioMimeType(absAudioPath),
    };
}

/** Render a complete `.liquid` episode template with safe YAML-escaped values */
export function renderEpisodeLiquid(input: EpisodeScaffoldInput): string {
    const lines = [
        "---",
        "layout: episode",
        `identifier: ${JSON.stringify(input.identifier)}`,
        `slug: ${JSON.stringify(input.slug)}`,
        "priority: 0.8",
        `title: ${JSON.stringify(input.pageTitle)}`,
        `description: ${JSON.stringify(input.description)}`,
        "episode:",
        `  guid: ${JSON.stringify(input.guid)}`,
    ];

    if (typeof input.episodeNumber === "number" && Number.isFinite(input.episodeNumber)) {
        lines.push(`  episodeNumber: ${input.episodeNumber}`);
    }

    lines.push(
        `  episodeCode: ${JSON.stringify(input.episodeCode)}`,
        `  episodeType: ${JSON.stringify(input.episodeType)}`,
        `  title: ${JSON.stringify(input.title)}`,
        `  summary: ${JSON.stringify(input.summary)}`,
        `  pubDate: ${JSON.stringify(input.pubDate)}`,
        `  audio: ${JSON.stringify(input.audio)}`,
        `  byteLength: ${input.byteLength}`,
        `  mimeType: ${JSON.stringify(input.mimeType)}`,
        `  duration: ${input.duration}`
    );

    if (input.image) {
        lines.push(`  image: ${JSON.stringify(input.image)}`);
    }

    if (input.guestName || input.pigeonName) {
        lines.push("  guest:");
        if (input.guestName) {
            lines.push(`    name: ${JSON.stringify(input.guestName)}`);
        }
        if (input.pigeonName) {
            lines.push(`    pigeonName: ${JSON.stringify(input.pigeonName)}`);
        }
        if (input.guestBio) {
            lines.push(`    bio: ${JSON.stringify(input.guestBio)}`);
        }
    }

    if (input.draft) {
        lines.push("  draft: true");
    }

    lines.push(
        "---",
        `<h2>Darum geht's in ${escapeHtmlText(input.episodeCode)}</h2>`,
        `<p>${escapeHtmlText(input.summary)}</p>`,
        "<ul>",
        input.pigeonName
            ? `  <li>Neue Figur im Tauben-Lexikon: <strong>${escapeHtmlText(input.pigeonName)}</strong></li>`
            : "  <li>Erster Gesprächspunkt</li>",
        "  <li>Zweiter Gesprächspunkt</li>",
        "</ul>",
        ""
    );

    return lines.join("\n");
}

function escapeHtmlText(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function parseCliFlags(argv: string[]): Record<string, string | boolean> {
    const flags: Record<string, string | boolean> = {};
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (!arg.startsWith("--")) continue;
        const eqIdx = arg.indexOf("=");
        if (eqIdx !== -1) {
            flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
            continue;
        }
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
            flags[key] = next;
            i += 1;
        } else {
            flags[key] = true;
        }
    }
    return flags;
}

/** Interactive + flag-driven `3c3e-podcast new` CLI runner */
export async function runNewEpisodeCli(argv: string[]): Promise<void> {
    const flags = parseCliFlags(argv);
    const pagesDir = typeof flags["pages-dir"] === "string" ? flags["pages-dir"] : "src/liquid/pages/episoden";
    const audioDir = typeof flags["audio-dir"] === "string" ? flags["audio-dir"] : "podcasts";
    const imagesDir = typeof flags["images-dir"] === "string" ? flags["images-dir"] : "src/images/episodes";
    const showTitle = typeof flags.show === "string" ? flags.show.trim() : "";
    const dryRun = flags["dry-run"] === true;
    const force = flags.force === true;

    const scan = await scanExistingEpisodes(pagesDir);
    const prefix = typeof flags.prefix === "string" ? flags.prefix : scan.detectedPrefix;
    const unusedAudio = await findUnusedFiles(audioDir, AUDIO_EXTS, scan.usedAudioFiles, false);
    const unusedImages = await findUnusedFiles(imagesDir, IMAGE_EXTS, scan.usedImages, true);

    const hasRequiredFlags = typeof flags.title === "string" && typeof flags.audio === "string";
    const rl = hasRequiredFlags
        ? null
        : createInterface({ input: process.stdin, output: process.stdout });

    const ask = async (label: string, fallback = ""): Promise<string> => {
        if (!rl) return fallback;
        const suffix = fallback ? ` [${fallback}]` : "";
        const answer = (await rl.question(`${label}${suffix}: `)).trim();
        return answer || fallback;
    };

    try {
        if (rl) {
            console.log("\nNeue Podcast-Folge anlegen");
            console.log("────────────────────────────────────────");
            if (unusedAudio.length > 0) {
                console.log(`Unzugeordnete Audio-Dateien in ${audioDir}/: ${unusedAudio.join(", ")}`);
            }
            if (unusedImages.length > 0) {
                console.log(`Unzugeordnete Bilder in ${imagesDir}/: ${unusedImages.join(", ")}`);
            }
            console.log("");
        }

        const audioInput =
            typeof flags.audio === "string"
                ? flags.audio.trim()
                : await ask("Audio-Dateiname in " + audioDir + "/", unusedAudio[0] || "");
        if (!audioInput) {
            throw new Error("Audio filename is required (--audio).");
        }
        const audio = basename(audioInput);

        const defaultNumber = String(scan.nextEpisodeNumber);
        const numberStr =
            typeof flags.number === "string"
                ? flags.number.trim()
                : await ask("Episoden-Nummer", defaultNumber);
        const parsedNumber = Number.parseFloat(numberStr);
        const episodeNumber =
            Number.isFinite(parsedNumber) && parsedNumber > 0 ? parsedNumber : undefined;

        const defaultCode = episodeNumber ? `${prefix} ${episodeNumber}` : `${prefix} Spezial`;
        const episodeCode =
            typeof flags.code === "string"
                ? flags.code.trim()
                : await ask("Episoden-Code", defaultCode);

        const rawType =
            typeof flags.type === "string"
                ? flags.type.trim()
                : await ask("Episoden-Typ (full/trailer/bonus)", "full");
        const episodeType: "full" | "trailer" | "bonus" =
            rawType === "trailer" || rawType === "bonus" ? rawType : "full";

        const rawTitle =
            typeof flags.title === "string" ? flags.title.trim() : await ask("Folgen-Titel");
        if (!rawTitle) {
            throw new Error("Episode title is required (--title).");
        }

        const codeSuffixPattern = new RegExp(`\\b${slugifyGerman(episodeCode)}$`, "i");
        const normalizedTitle =
            codeSuffixPattern.test(slugifyGerman(rawTitle)) || rawTitle.includes(episodeCode)
                ? rawTitle
                : `${rawTitle} - ${episodeCode}`;

        const defaultSummary = "Kurzbeschreibung zur Folge.";
        const summary =
            typeof flags.summary === "string"
                ? flags.summary.trim()
                : await ask("Kurzbeschreibung / Teaser", defaultSummary);

        const guestName =
            typeof flags.guest === "string" ? flags.guest.trim() : await ask("Gast-Name (optional)");

        const pigeonName = typeof flags.pigeon === "string" ? flags.pigeon.trim() : "";

        const imageInput =
            typeof flags.image === "string"
                ? flags.image.trim()
                : rl
                  ? await ask("Episoden-Bildpfad (optional)", unusedImages[0] || "")
                  : "";
        const image = imageInput
            ? imageInput.includes("/")
                ? imageInput.replace(/^\/+/, "")
                : join(imagesDir, imageInput).replace(/\\/g, "/")
            : undefined;

        const defaultGuid =
            episodeNumber && Number.isInteger(episodeNumber)
                ? `${prefix.toLowerCase()}-${String(episodeNumber).padStart(2, "0")}`
                : slugifyGerman(episodeCode);
        const guid =
            typeof flags.guid === "string" ? flags.guid.trim() : await ask("Permanente GUID", defaultGuid);

        if (scan.usedGuids.has(guid) && !force) {
            throw new Error(`GUID '${guid}' already exists. Pass another --guid or use --force.`);
        }

        const defaultDate = `${new Date().toISOString().slice(0, 10)}T06:00:00Z`;
        const pubDate =
            typeof flags["pub-date"] === "string"
                ? flags["pub-date"].trim()
                : await ask("Veröffentlichungsdatum (ISO UTC)", defaultDate);

        const draftAnswer =
            flags.draft === true
                ? "j"
                : flags.draft === "false"
                  ? "n"
                  : rl
                    ? await ask("Als Entwurf markieren? (j/N)", "n")
                    : "n";
        const draft = /^j|y|true$/i.test(draftAnswer);

        const absAudioPath = resolve(process.cwd(), audioDir, audio);
        let byteLength = 0;
        let duration = 0;
        let mimeType = inferAudioMimeType(audio);

        if (existsSync(absAudioPath)) {
            const probed = await probeSingleAudio(absAudioPath);
            byteLength = probed.byteLength;
            duration = probed.durationSeconds;
            mimeType = probed.mimeType;
        } else {
            console.warn(`Warnung: Lokale Datei ${absAudioPath} nicht gefunden (byteLength/duration = 0).`);
        }

        const folderSlug = slugifyGerman(normalizedTitle);
        const fullSlug = `episoden/${folderSlug}`;
        const outDir = resolve(process.cwd(), pagesDir, folderSlug);
        const outFile = join(outDir, "index.liquid");

        if (existsSync(outFile) && !force) {
            throw new Error(`Episode template already exists at ${outFile}. Use --force to overwrite.`);
        }

        const rendered = renderEpisodeLiquid({
            identifier: guid,
            slug: fullSlug,
            pageTitle: showTitle ? `${normalizedTitle} – ${showTitle}` : normalizedTitle,
            description: summary,
            guid,
            episodeNumber,
            episodeCode,
            episodeType,
            title: normalizedTitle,
            summary,
            pubDate,
            audio,
            byteLength,
            mimeType,
            duration,
            image,
            guestName: guestName || undefined,
            pigeonName: pigeonName || undefined,
            guestBio:
                pigeonName && guestName
                    ? `${pigeonName} – entstanden mit Gast ${guestName} in ${episodeCode}.`
                    : undefined,
            draft,
        });

        if (dryRun) {
            console.log(`\n[DRY RUN] Zielpfad: ${relative(process.cwd(), outFile)}`);
            console.log(`Audio-Probe: ${byteLength} Bytes, ${duration} Sek., ${mimeType}\n`);
            console.log(rendered);
            return;
        }

        await mkdir(outDir, { recursive: true });
        await writeFile(outFile, rendered, "utf-8");

        console.log(`\nFolge angelegt: ${relative(process.cwd(), outFile)}`);
        console.log(`Audio-Metadaten: ${byteLength} Bytes · ${duration} Sek. · ${mimeType}`);
        console.log("\nNächste Schritte:");
        console.log("  1. Shownotes & ggf. Kapitel im Liquid-Template ergänzen");
        console.log("  2. Audio auf deinen Hosting-Speicher hochladen");
        console.log("  3. Prüfen & bauen: npx vite build && npx 3c3e-podcast validate dist/feed.xml");
    } finally {
        rl?.close();
    }
}
