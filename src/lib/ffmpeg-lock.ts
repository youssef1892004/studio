/**
 * FFmpeg Lock - Mutex for singleton access.
 * Prevents concurrent exports from corrupting shared FS state.
 */

let chain = Promise.resolve();

/**
 * Execute a function with exclusive FFmpeg access.
 * All operations are queued and executed sequentially.
 */
export async function withFFmpegLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = chain;

    let release!: () => void;
    chain = new Promise<void>((r) => (release = r));

    // Wait for previous operation to complete
    await prev;

    try {
        return await fn();
    } finally {
        release();
    }
}
