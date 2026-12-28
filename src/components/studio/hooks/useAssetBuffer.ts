import { useState, useEffect } from 'react';
import { isActualMediaUrl } from '@/lib/media-streaming';

/**
 * Global cache to persist across re-renders and component unmounts.
 * Bounded with reference counting and LRU eviction to prevent unbounded memory growth.
 */
const globalBlobCache = new Map<string, string>();
const pendingDownloads = new Map<string, Promise<string>>();
const blobRefCount = new Map<string, number>();
const blobAccessList: string[] = [];
const MAX_CACHED_BLOBS = 35; // Strict bound on in-memory Blob URLs
const MAX_BLOB_DOWNLOAD_BYTES = 80 * 1024 * 1024; // 80MB ceiling for smooth instant-seek caching

/**
 * Checks whether a URL points to a streamable video file.
 */
export function isStreamableVideoUrl(url?: string): boolean {
    if (!url) return false;
    const cleanUrl = url.split('?')[0].toLowerCase();
    return (
        cleanUrl.endsWith('.mp4') ||
        cleanUrl.endsWith('.webm') ||
        cleanUrl.endsWith('.mov') ||
        cleanUrl.endsWith('.m4v') ||
        url.includes('/video/')
    );
}

/**
 * Resolves an asset URL into an optimal streaming proxy URL without downloading the file into memory.
 */
export function getStreamingAssetUrl(url: string): string {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed || !isActualMediaUrl(trimmed)) return '';

    if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('/api/')) {
        return trimmed;
    }
    if (trimmed.includes('wasabisys.com') || trimmed.includes('amazonaws.com')) {
        return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        if (
            trimmed.startsWith('voicestudio/') ||
            trimmed.startsWith('studio-uploads/') ||
            trimmed.startsWith('uploads/') ||
            /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(trimmed) ||
            /\.(mp4|webm|mov|mkv|avi|m4v|jpg|jpeg|png|webp|gif|svg|mp3|wav|m4a|aac|ogg|flac)$/i.test(trimmed.split('?')[0])
        ) {
            const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed.replace(/^\/+/, '')}`;
            return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
        }
        return '';
    }
    // External HTTP/HTTPS URLs (Stock media CDNs, Pixabay, Unsplash, etc.)
    // Under COEP: require-corp, external media must be proxied through same-origin asset-proxy
    // to attach CORP headers and avoid CSP connect-src / media-src blocking.
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
    }
    return '';
}

/**
 * Synchronously retrieves already-buffered local Blob URL if present in cache.
 */
export function getBufferedAssetUrl(url?: string): string | undefined {
    if (!url) return undefined;
    const cached = globalBlobCache.get(url);
    if (cached) {
        touchAccess(url);
    }
    return cached;
}

function touchAccess(url: string): void {
    const idx = blobAccessList.indexOf(url);
    if (idx > -1) {
        blobAccessList.splice(idx, 1);
    }
    blobAccessList.push(url);
}

function evictUnusedBlobs(): void {
    while (globalBlobCache.size > MAX_CACHED_BLOBS && blobAccessList.length > 0) {
        const oldestUrl = blobAccessList.shift();
        if (!oldestUrl) break;
        const refCount = blobRefCount.get(oldestUrl) || 0;
        // Do not revoke while an active component still depends on it
        if (refCount <= 0) {
            const blobUrl = globalBlobCache.get(oldestUrl);
            if (blobUrl) {
                try {
                    URL.revokeObjectURL(blobUrl);
                } catch {
                    // ignore
                }
                globalBlobCache.delete(oldestUrl);
                blobRefCount.delete(oldestUrl);
                console.log(`[AssetBuffer] Evicted unreferenced Blob URL for: ${oldestUrl.substring(0, 45)}...`);
            }
        } else {
            // Put back at the end of the queue if still referenced
            blobAccessList.push(oldestUrl);
            break;
        }
    }
}

export interface AssetBufferOptions {
    asBlob?: boolean;
    maxSizeBytes?: number;
}

let activePrefetchToken = 0;

/**
 * Quietly pre-warms timeline audio & video assets (up to MAX_BLOB_DOWNLOAD_BYTES) into
 * local Blob URLs in the background so playback and seeking to any timestamp are instant (0ms).
 * Large videos (> 80MB) skip RAM caching and stream smoothly via the 12MB Range proxy.
 */
export function prefetchTimelineMedia(rawUrls: string[]): void {
    if (typeof window === 'undefined' || !rawUrls.length) return;
    const uniqueUrls = Array.from(
        new Set(
            rawUrls
                .map((u) => (typeof u === 'string' ? u.trim() : ''))
                .filter((u) => u && isActualMediaUrl(u) && !u.startsWith('blob:') && !u.startsWith('data:'))
                .filter((u) => !globalBlobCache.has(u) && !pendingDownloads.has(u))
        )
    );
    if (uniqueUrls.length === 0) return;

    const myToken = ++activePrefetchToken;
    (async () => {
        for (const url of uniqueUrls) {
            if (myToken !== activePrefetchToken) return;
            if (globalBlobCache.has(url)) continue;
            try {
                await ensureAssetBuffered(url, { asBlob: true, maxSizeBytes: MAX_BLOB_DOWNLOAD_BYTES });
            } catch {
                // Non-fatal: playback still falls back to Range streaming
            }
        }
    })();
}

/**
 * Ensures an asset is ready for preview.
 * For video assets, defaults to the HTTP Range-streaming proxy URL unless asBlob is explicitly requested.
 * For audio or small assets, buffers into memory with a 25MB ceiling.
 */
export async function ensureAssetBuffered(
    url: string,
    options?: AssetBufferOptions
): Promise<string> {
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) {
        return url;
    }

    // If already in memory cache, reuse immediately
    if (globalBlobCache.has(url)) {
        touchAccess(url);
        return globalBlobCache.get(url)!;
    }

    // Video assets without explicit asBlob request stream via range proxy to avoid downloading entire file into RAM
    const isVideo = isStreamableVideoUrl(url);
    if (isVideo && !options?.asBlob) {
        return getStreamingAssetUrl(url);
    }

    if (pendingDownloads.has(url)) {
        return pendingDownloads.get(url)!;
    }

    const fetchAsset = async (): Promise<string> => {
        try {
            const streamingUrl = getStreamingAssetUrl(url);
            console.log(`[AssetBuffer] Loading asset: ${url.substring(0, 50)}...`);

            const response = await fetch(streamingUrl);
            if (!response.ok) {
                throw new Error(`Fetch failed with status ${response.status}`);
            }

            // Size guard: if Content-Length exceeds ceiling, abort blob conversion and return streaming URL
            const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
            const maxBytes = options?.maxSizeBytes || MAX_BLOB_DOWNLOAD_BYTES;
            if (contentLength > maxBytes && isVideo) {
                console.warn(
                    `[AssetBuffer] Asset size (${(contentLength / 1024 / 1024).toFixed(1)}MB) exceeds blob ceiling (${(maxBytes / 1024 / 1024).toFixed(1)}MB). Falling back to HTTP Range streaming.`
                );
                if (response.body) {
                    response.body.cancel().catch(() => {});
                }
                return streamingUrl;
            }

            const buffer = await response.arrayBuffer();
            const blob = new Blob([buffer], { type: response.headers.get('content-type') || 'application/octet-stream' });
            const localBlobUrl = URL.createObjectURL(blob);

            globalBlobCache.set(url, localBlobUrl);
            touchAccess(url);
            evictUnusedBlobs();
            pendingDownloads.delete(url);
            return localBlobUrl;
        } catch (err) {
            pendingDownloads.delete(url);
            // On failure, fall back to streaming URL instead of failing completely
            return getStreamingAssetUrl(url);
        }
    };

    const promise = fetchAsset();
    pendingDownloads.set(url, promise);
    return promise;
}

/**
 * React hook to buffer audio or small assets.
 * Tracks references so Blob URLs are kept alive while components are mounted.
 */
export function useAssetBuffer(url?: string, options?: AssetBufferOptions): string | undefined {
    const isVideo = isStreamableVideoUrl(url);
    // For video without explicit asBlob, provide streaming URL synchronously
    const initialUrl = url
        ? (globalBlobCache.get(url) || (!options?.asBlob && isVideo ? getStreamingAssetUrl(url) : undefined))
        : undefined;

    const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(initialUrl);

    useEffect(() => {
        if (!url || url.startsWith('blob:') || url.startsWith('data:')) {
            setResolvedUrl(url);
            return;
        }

        // For video without explicit asBlob, use streaming URL directly
        if (isStreamableVideoUrl(url) && !options?.asBlob) {
            setResolvedUrl(getStreamingAssetUrl(url));
            return;
        }

        let isMounted = true;
        blobRefCount.set(url, (blobRefCount.get(url) || 0) + 1);

        ensureAssetBuffered(url, options)
            .then((readyUrl) => {
                if (isMounted) {
                    setResolvedUrl(readyUrl);
                }
            })
            .catch((err) => {
                console.error(`[AssetBuffer] Failed to buffer asset: ${url}`, err);
                if (isMounted) {
                    setResolvedUrl(getStreamingAssetUrl(url));
                }
            });

        return () => {
            isMounted = false;
            const currentRefs = blobRefCount.get(url) || 1;
            if (currentRefs <= 1) {
                blobRefCount.delete(url);
            } else {
                blobRefCount.set(url, currentRefs - 1);
            }
        };
    }, [url, options?.asBlob, options?.maxSizeBytes]);

    return resolvedUrl;
}

/**
 * Clears the global asset buffer cache and revokes all blob URLs.
 */
export function clearAssetBufferCache(): void {
    for (const [url, blobUrl] of globalBlobCache.entries()) {
        const refs = blobRefCount.get(url) || 0;
        // Retain Blobs currently leased by active preview components
        if (refs <= 0) {
            try {
                URL.revokeObjectURL(blobUrl);
            } catch {
                // ignore
            }
            globalBlobCache.delete(url);
            blobRefCount.delete(url);
        }
    }
    blobAccessList.length = 0;
    pendingDownloads.clear();
}
