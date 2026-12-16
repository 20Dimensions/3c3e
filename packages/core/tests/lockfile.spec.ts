import { describe, it, expect, afterEach } from "vitest";
import { resolve } from "path";
import { existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { acquireFileLock, getLockfilePath } from "../src/build/lockfile.js";

const TEST_DIR = resolve(__dirname, "fixtures/.lockfile-test-output");

describe("lockfile", () => {
    afterEach(() => {
        // Clean up test directory
        if (existsSync(TEST_DIR)) {
            rmSync(TEST_DIR, { recursive: true, force: true });
        }
    });

    it("should create and remove lockfile on acquire/release", async () => {
        mkdirSync(TEST_DIR, { recursive: true });
        const lockPath = getLockfilePath(TEST_DIR);

        const release = await acquireFileLock(TEST_DIR);

        // Lockfile should exist
        expect(existsSync(lockPath)).toBe(true);

        // Lockfile should contain our PID
        const content = JSON.parse(readFileSync(lockPath, "utf-8"));
        expect(content.pid).toBe(process.pid);
        expect(content.startedAt).toBeTruthy();

        await release();

        // Lockfile should be removed
        expect(existsSync(lockPath)).toBe(false);
    });

    it("should create output directory if it does not exist", async () => {
        const nestedDir = resolve(TEST_DIR, "nested/deep");
        expect(existsSync(nestedDir)).toBe(false);

        const release = await acquireFileLock(nestedDir);
        expect(existsSync(getLockfilePath(nestedDir))).toBe(true);

        await release();
    });

    it("should recover from stale lockfile (dead PID)", async () => {
        mkdirSync(TEST_DIR, { recursive: true });
        const lockPath = getLockfilePath(TEST_DIR);

        // Write a stale lockfile with a PID that (almost certainly) doesn't exist
        const stalePid = 2147483647; // Max PID on most systems — very unlikely to be alive
        writeFileSync(lockPath, JSON.stringify({
            pid: stalePid,
            startedAt: new Date().toISOString(),
            command: "stale-test",
        }));

        // Should recover from the stale lock
        const release = await acquireFileLock(TEST_DIR);

        // Should now hold the lock with our PID
        const content = JSON.parse(readFileSync(lockPath, "utf-8"));
        expect(content.pid).toBe(process.pid);

        await release();
    });

    it("should recover from corrupted lockfile", async () => {
        mkdirSync(TEST_DIR, { recursive: true });
        const lockPath = getLockfilePath(TEST_DIR);

        // Write a corrupted lockfile
        writeFileSync(lockPath, "not-json{{{");

        // Should treat corrupted lockfile as stale and recover
        const release = await acquireFileLock(TEST_DIR);
        expect(existsSync(lockPath)).toBe(true);

        await release();
    });

    it("should handle double release gracefully", async () => {
        mkdirSync(TEST_DIR, { recursive: true });

        const release = await acquireFileLock(TEST_DIR);
        await release();
        // Second release should not throw
        await release();
    });

    it("should serialize concurrent acquires from same process", async () => {
        mkdirSync(TEST_DIR, { recursive: true });

        const release1 = await acquireFileLock(TEST_DIR);

        // Second acquire from same process — lockfile PID matches ours,
        // so isProcessAlive(process.pid) returns true => it will wait/retry.
        // Since MAX_WAIT_MS is 10s, we release quickly to avoid timeout.
        const release1Timer = setTimeout(async () => {
            await release1();
        }, 300);

        const release2 = await acquireFileLock(TEST_DIR);

        clearTimeout(release1Timer);
        await release2();
    });

    it("getLockfilePath should place lock in the output directory", () => {
        const path = getLockfilePath("/some/output/dir");
        expect(path).toBe(resolve("/some/output/dir", ".liquid-build.lock"));
    });
});
