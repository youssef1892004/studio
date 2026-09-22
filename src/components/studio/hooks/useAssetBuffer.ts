import { useState, useEffect } from 'react';

// Bounded LRU cache to prevent unbounded memory growth during long editing sessions
const MAX_CACHE_SIZE = 20;
const globalBlobCache = new Map<string, string>();
const cacheAccessOrder: string[] = [];
const pendingDownloads = new Map<string, Promise<string>>();

/**
 * Purges and revokes all cached Blob URLs on project switch or unmount.
 */
export function clearAssetBufferCache(): void {
  for (const [, blobUrl] of globalBlobCache.entries()) {
    if (blobUrl.startsWith('blob:')) {
      URL.revokeObjectURL(blobUrl);
    }
  }
  globalBlobCache.clear();
  cacheAccessOrder.length = 0;
  pendingDownloads.clear();
}

/**
 * Evicts oldest cached blobs when capacity exceeds MAX_CACHE_SIZE.
 */
function evictOldestIfNeeded(): void {
  while (globalBlobCache.size >= MAX_CACHE_SIZE && cacheAccessOrder.length > 0) {
    const oldestKey = cacheAccessOrder.shift();
    if (oldestKey && globalBlobCache.has(oldestKey)) {
      const blobUrl = globalBlobCache.get(oldestKey);
      if (blobUrl && blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(blobUrl);
      }
      globalBlobCache.delete(oldestKey);
    }
  }
}

function touchKey(url: string): void {
  const idx = cacheAccessOrder.indexOf(url);
  if (idx !== -1) {
    cacheAccessOrder.splice(idx, 1);
  }
  cacheAccessOrder.push(url);
}

export async function ensureAssetBuffered(url: string): Promise<string> {
  if (
    !url ||
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    (!url.startsWith('http://') && !url.startsWith('https://'))
  ) {
    return url;
  }

  if (globalBlobCache.has(url)) {
    touchKey(url);
    return globalBlobCache.get(url)!;
  }

  if (pendingDownloads.has(url)) {
    return pendingDownloads.get(url)!;
  }

  const fetchAsset = async (): Promise<string> => {
    try {
      const proxyUrl = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
      const response = await fetch(proxyUrl);

      if (!response.ok) {
        throw new Error(`Fetch failed with status ${response.status}`);
      }

      const buffer = await response.arrayBuffer();
      const blob = new Blob([buffer], {
        type: response.headers.get('content-type') || 'video/mp4',
      });
      const localBlobUrl = URL.createObjectURL(blob);

      evictOldestIfNeeded();
      globalBlobCache.set(url, localBlobUrl);
      touchKey(url);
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
  const [blobUrl, setBlobUrl] = useState<string | undefined>(
    url ? globalBlobCache.get(url) : undefined
  );

  useEffect(() => {
    if (!url || url.startsWith('blob:')) {
      setBlobUrl(url);
      return;
    }

    let isMounted = true;

    ensureAssetBuffered(url)
      .then((localBlobUrl) => {
        if (isMounted) {
          setBlobUrl(localBlobUrl);
        }
      })
      .catch((err) => {
        console.error(`[AssetBuffer] Failed to buffer asset: ${url}`, err);
      });

    return () => {
      isMounted = false;
    };
  }, [url]);

  return blobUrl;
}
