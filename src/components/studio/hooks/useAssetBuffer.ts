import { useState, useEffect, useRef } from 'react';

// Global cache to persist across re-renders and component unmounts
const globalBlobCache = new Map<string, string>();
const pendingDownloads = new Map<string, Promise<string>>();

/**
 * Synchronously retrieves already-buffered local Blob URL if present in cache.
 */
export function getBufferedAssetUrl(url?: string): string | undefined {
    if (!url) return undefined;
    return globalBlobCache.get(url);
}

export async function ensureAssetBuffered(url: string): Promise<string> {
    if (!url || url.startsWith('blob:') || url.startsWith('data:') || (!url.startsWith('http://') && !url.startsWith('https://'))) {
        return url;
    }
    
    if (globalBlobCache.has(url)) {
        return globalBlobCache.get(url)!;
    }

    if (pendingDownloads.has(url)) {
        return pendingDownloads.get(url)!;
    }

    const fetchAsset = async (): Promise<string> => {
        try {
            const proxyUrl = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
            console.log(`[AssetBuffer] Starting download for: ${url.substring(0, 50)}...`);
            
            console.time(`asset-fetch-${url}`);
            const response = await fetch(proxyUrl);
            console.timeEnd(`asset-fetch-${url}`);

            if (!response.ok) {
                throw new Error(`Fetch failed with status ${response.status}`);
            }

            const buffer = await response.arrayBuffer();
            const blob = new Blob([buffer], { type: response.headers.get('content-type') || 'video/mp4' });
            const localBlobUrl = URL.createObjectURL(blob);

            globalBlobCache.set(url, localBlobUrl);
            pendingDownloads.delete(url);
            return localBlobUrl;
        } catch (err) {
            pendingDownloads.delete(url);
            throw err;
        }
    };

    const promise = fetchAsset();
    pendingDownloads.set(url, promise);
    return promise;
}

export function useAssetBuffer(url?: string): string | undefined {
    const [blobUrl, setBlobUrl] = useState<string | undefined>(url ? globalBlobCache.get(url) : undefined);

    useEffect(() => {
        if (!url || url.startsWith('blob:')) {
            setBlobUrl(url);
            return;
        }

        let isMounted = true;

        ensureAssetBuffered(url).then(localBlobUrl => {
            if (isMounted) {
                setBlobUrl(localBlobUrl);
            }
        }).catch(err => {
            console.error(`[AssetBuffer] Failed to buffer asset: ${url}`, err);
        });

        return () => {
            isMounted = false;
        };
    }, [url]);

    return blobUrl;
}

/**
 * Clears the global asset buffer cache and revokes all blob URLs.
 * Exported for use in tests and debugging.
 */
export function clearAssetBufferCache(): void {
    for (const blobUrl of globalBlobCache.values()) {
        try {
            URL.revokeObjectURL(blobUrl);
        } catch {
            // ignore
        }
    }
    globalBlobCache.clear();
    pendingDownloads.clear();
}
