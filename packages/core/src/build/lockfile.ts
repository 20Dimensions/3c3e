import { writeFile, readFile, unlink, mkdir } from "fs/promises";
import { resolve, dirname } from "path";

/**
 * Filesystem-based lockfile for cross-process build coordination.
 * Prevents concurrent builds from different processes (e.g. `npm run build`
 * while `npm run dev` is running) from clobbering the same output directory.
 *
 * Uses `{ flag: 'wx' }` (O_CREAT | O_EXCL) for atomic lockfile creation.
 */

/** How long to wait between lock retry attempts (initial, grows via backoff). */
const INITIAL_RETRY_DELAY_MS = 200;

/** Maximum total wait time before giving up (ms). */
const MAX_WAIT_MS = 10_000;

/** Maximum number of retry attempts. */
const MAX_RETRIES = 15;

interface LockfileContent {
    pid: number;
    startedAt: string;
    command: string;
}

/**
 * Check if a process with the given PID is still running.
 */
function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/**
 * Sleep for a given number of milliseconds.
 */
function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Get the lockfile path for a given output directory.
 * Places the lock inside the output dir itself.
 */
export function getLockfilePath(outputDir: string): string {
    return resolve(outputDir, ".liquid-build.lock");
}

/**
 * Attempt to acquire a filesystem lock for the given output directory.
 * If another process holds the lock, waits with exponential backoff.
 *
 * @returns A release function that must be called when the build is done.
 * @throws If the lock cannot be acquired within the timeout.
 */
export async function acquireFileLock(outputDir: string): Promise<() => Promise<void>> {
    const lockPath = getLockfilePath(outputDir);

    // Ensure the output directory exists (it may not on first build)
    await mkdir(dirname(lockPath), { recursive: true });

    const content: LockfileContent = {
        pid: process.pid,
        startedAt: new Date().toISOString(),
        command: process.argv.slice(1).join(" "),
    };

    let elapsed = 0;
    let attempt = 0;

    while (attempt < MAX_RETRIES && elapsed < MAX_WAIT_MS) {
        try {
            // Atomic create — fails if file already exists
            await writeFile(lockPath, JSON.stringify(content, null, 2), { flag: "wx" });

            // Lock acquired — return the release function
            return async () => {
                try {
                    await unlink(lockPath);
                } catch {
                    // Lockfile may already be cleaned up — not an error
                }
            };
        } catch (err: unknown) {
            if (err instanceof Error && "code" in err && (err as NodeJS.ErrnoException).code === "EEXIST") {
                // Lockfile exists — check if the holder is still alive
                const stale = await checkStaleLock(lockPath);
                if (stale) {
                    // Steal the stale lock
                    console.warn("[liquid-site-builder] Removing stale lockfile from a dead process.");
                    try {
                        await unlink(lockPath);
                    } catch {
                        // Another process may have cleaned it up — continue
                    }
                    continue; // Retry immediately
                }

                // Lock is held by a live process — wait and retry
                const delay = Math.min(INITIAL_RETRY_DELAY_MS * Math.pow(1.5, attempt), 2000);
                if (attempt === 0) {
                    console.log("[liquid-site-builder] Another build is in progress, waiting for lock...");
                }
                await sleep(delay);
                elapsed += delay;
                attempt++;
            } else {
                throw err; // Unexpected error
            }
        }
    }

    throw new Error(
        `[liquid-site-builder] Could not acquire build lock after ${Math.round(elapsed / 1000)}s. ` +
        `Another build process may be stuck. Check ${lockPath} and remove it if the other process is dead.`
    );
}

/**
 * Check if an existing lockfile is stale (i.e. the process that created it is dead).
 */
async function checkStaleLock(lockPath: string): Promise<boolean> {
    try {
        const raw = await readFile(lockPath, "utf-8");
        const data = JSON.parse(raw) as LockfileContent;
        return !isProcessAlive(data.pid);
    } catch {
        // If we can't read/parse the lockfile, assume it's stale
        return true;
    }
}
