/**
 * Media Streaming & Fast Probing Engine
 * 
 * Provides HTTP 206 Partial Content (Range request) proxy routing,
 * prefetching, and fast dimension/duration probing without downloading entire media into RAM.
 */

/**
 * Checks if a URL is already an in-memory blob or local object URL.
 */
export function isBlobOrLocalUrl(url: string): boolean {
  if (!url) return false;
  return url.startsWith('blob:') || url.startsWith('data:');
}

/**
 * Checks if a URL can be streamed directly or via the proxy.
 */
export function isStreamingCapableVideoUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.endsWith('.mp4') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mov') ||
    lower.includes('/api/media/stream') ||
    lower.includes('.wasabisys.com') ||
    lower.includes('s3.')
  );
}

/**
 * Resolves a media URL into an optimal streaming endpoint.
 * In development or production, if it points to an S3/Wasabi origin that doesn't support
 * client-side Range requests or CORS, it wraps it with the streaming proxy endpoint.
 */
export function resolvePlayableMediaUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();

  // If it's already a blob or data URL, return as-is
  if (isBlobOrLocalUrl(trimmed)) {
    return trimmed;
  }

  // If it's already using the streaming proxy endpoint, keep it
  if (trimmed.includes('/api/media/stream') || trimmed.includes('/api/asset-proxy')) {
    return trimmed;
  }

  // If it's a relative path starting with / or uploads/
  if (trimmed.startsWith('/') || trimmed.startsWith('uploads/')) {
    return trimmed;
  }

  // Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (trimmed.includes('wasabisys.com') || trimmed.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  // Raw S3 keys without protocol (e.g. 'voicestudio/...' or 'studio-uploads/...')
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed.replace(/^\/+/, '')}`;
    return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
  }

  // External HTTP/HTTPS URLs (Stock media CDNs, Pixabay, Unsplash, etc.)
  // Under COEP: require-corp, external media must be proxied through same-origin asset-proxy
  // to attach CORP headers and avoid CSP connect-src / media-src blocking.
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  return trimmed;
}

// Deduplication cache and in-flight tracking for bounded range prefetches
const prefetchedRangeUrls = new Set<string>();
const inFlightPrefetches = new Map<string, Promise<void>>();

/**
 * Prefetches a strictly bounded initial chunk (HTTP Range 0-512KB max) of a media asset to warm up the cache.
 * Automatically resolves proxy URL, deduplicates in-flight and cached requests, supports abort signals,
 * and safely cancels response streams without consuming large payloads into memory.
 */
export async function prefetchMediaRange(
  rawUrl: string,
  requestedBytes: number = 512 * 1024,
  signal?: AbortSignal
): Promise<void> {
  if (!rawUrl || isBlobOrLocalUrl(rawUrl)) return;

  const targetUrl = resolvePlayableMediaUrl(rawUrl);
  if (!targetUrl || isBlobOrLocalUrl(targetUrl)) return;

  // Enforce strict upper bound of 512 KiB per prefetch request
  const boundedBytes = Math.max(1024, Math.min(requestedBytes, 512 * 1024));
  const cacheKey = `${targetUrl}:${boundedBytes}`;
  if (prefetchedRangeUrls.has(cacheKey)) return;

  const existingInFlight = inFlightPrefetches.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          Range: `bytes=0-${boundedBytes - 1}`,
        },
        cache: 'force-cache',
        signal,
      });

      // Safely release the stream without holding connection or buffering into memory
      if (response.body) {
        await response.body.cancel().catch(() => {});
      }

      // Keep prefetch cache bounded (max 200 URLs)
      if (prefetchedRangeUrls.size > 200) {
        const firstKey = prefetchedRangeUrls.values().next().value;
        if (firstKey) prefetchedRangeUrls.delete(firstKey);
      }
      prefetchedRangeUrls.add(cacheKey);
    } catch {
      // Graceful fallback: non-critical prefetch failure
    } finally {
      inFlightPrefetches.delete(cacheKey);
    }
  })();

  inFlightPrefetches.set(cacheKey, promise);
  return promise;
}

/**
 * Fast probes video dimensions and duration using the streaming URL
 * without waiting for full download.
 */
export function probeMediaMetadataWithRange(
  url: string,
  kind: 'video' | 'image' = 'video'
): Promise<{ width: number; height: number; duration?: number }> {
  const streamUrl = resolvePlayableMediaUrl(url);

  if (kind === 'image') {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error(`Failed to load image metadata for: ${url}`));
      img.src = streamUrl;
    });
  }

  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.crossOrigin = 'anonymous';

    const cleanUp = () => {
      video.removeAttribute('src');
      video.load();
    };

    video.onloadedmetadata = () => {
      const result = {
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
        duration: video.duration || 0
      };
      cleanUp();
      resolve(result);
    };

    video.onerror = () => {
      cleanUp();
      // Resolve standard default rather than breaking user experience
      resolve({ width: 1920, height: 1080, duration: 0 });
    };

    video.src = streamUrl;
  });
}
