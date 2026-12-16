import { describe, it, expect } from "vitest";
import { BuildMutex } from "../src/build/mutex.js";

describe("BuildMutex", () => {
    it("should allow immediate acquisition when unlocked", async () => {
        const mutex = new BuildMutex();
        expect(mutex.isLocked).toBe(false);
        expect(mutex.queueLength).toBe(0);

        const release = await mutex.acquire();
        expect(mutex.isLocked).toBe(true);

        release();
        expect(mutex.isLocked).toBe(false);
    });

    it("should serialize concurrent acquires", async () => {
        const mutex = new BuildMutex();
        const order: number[] = [];

        const release1 = await mutex.acquire();
        expect(mutex.isLocked).toBe(true);

        // These will queue up
        const p2 = mutex.acquire().then((release) => {
            order.push(2);
            return release;
        });
        const p3 = mutex.acquire().then((release) => {
            order.push(3);
            return release;
        });

        expect(mutex.queueLength).toBe(2);

        // Nothing should have run yet
        expect(order).toEqual([]);

        // Release first — second should acquire
        order.push(1);
        release1();

        const release2 = await p2;
        expect(order).toEqual([1, 2]);
        expect(mutex.isLocked).toBe(true);
        expect(mutex.queueLength).toBe(1);

        release2();

        const release3 = await p3;
        expect(order).toEqual([1, 2, 3]);
        expect(mutex.isLocked).toBe(true);
        expect(mutex.queueLength).toBe(0);

        release3();
        expect(mutex.isLocked).toBe(false);
    });

    it("should handle idempotent release", async () => {
        const mutex = new BuildMutex();
        const release = await mutex.acquire();

        release();
        expect(mutex.isLocked).toBe(false);

        // Double-release should be safe (no-op)
        release();
        expect(mutex.isLocked).toBe(false);
    });

    it("should correctly report queue length", async () => {
        const mutex = new BuildMutex();
        const release1 = await mutex.acquire();

        const promises = Array.from({ length: 5 }, () => mutex.acquire());
        expect(mutex.queueLength).toBe(5);

        release1();

        // Drain all
        for (const p of promises) {
            const r = await p;
            r();
        }

        expect(mutex.isLocked).toBe(false);
        expect(mutex.queueLength).toBe(0);
    });

    it("should maintain mutual exclusion under concurrent pressure", async () => {
        const mutex = new BuildMutex();
        let concurrency = 0;
        let maxConcurrency = 0;

        const tasks = Array.from({ length: 10 }, async () => {
            const release = await mutex.acquire();
            concurrency++;
            maxConcurrency = Math.max(maxConcurrency, concurrency);

            // Simulate async work
            await new Promise((r) => setTimeout(r, 5));

            concurrency--;
            release();
        });

        await Promise.all(tasks);

        // If the mutex works correctly, max concurrency should be exactly 1
        expect(maxConcurrency).toBe(1);
        expect(concurrency).toBe(0);
        expect(mutex.isLocked).toBe(false);
    });
});
