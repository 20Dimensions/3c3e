/**
 * Lightweight async mutex for serializing concurrent build operations.
 * Prevents interleaved file writes when multiple builds are triggered
 * within the same Node process (e.g. file-watcher rebuilds + initial build).
 */

type Releaser = () => void;

export class BuildMutex {
    private _queue: Array<(release: Releaser) => void> = [];
    private _locked = false;

    /** Whether the mutex is currently held. */
    get isLocked(): boolean {
        return this._locked;
    }

    /** Number of callers waiting for the lock (not including the current holder). */
    get queueLength(): number {
        return this._queue.length;
    }

    /**
     * Acquire the lock. Returns a release function.
     * If the lock is already held, the returned promise won't resolve
     * until the current holder (and all earlier waiters) have released.
     *
     * @example
     * ```ts
     * const release = await mutex.acquire();
     * try {
     *     await doBuild();
     * } finally {
     *     release();
     * }
     * ```
     */
    acquire(): Promise<Releaser> {
        if (!this._locked) {
            this._locked = true;
            return Promise.resolve(this._createReleaser());
        }

        return new Promise<Releaser>((resolve) => {
            this._queue.push(resolve);
        });
    }

    private _createReleaser(): Releaser {
        let released = false;
        return () => {
            if (released) return; // idempotent release
            released = true;

            const next = this._queue.shift();
            if (next) {
                // Hand the lock directly to the next waiter
                next(this._createReleaser());
            } else {
                this._locked = false;
            }
        };
    }
}

/** Singleton build mutex shared across the entire process. */
export const buildMutex = new BuildMutex();
