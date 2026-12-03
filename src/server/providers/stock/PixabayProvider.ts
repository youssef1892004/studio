import {
  IStockMediaProvider,
  StockSearchParams,
  StockSearchQuery,
  RawStockItem
} from './IStockMediaProvider';
import { PixabayCache } from './PixabayCache';

export type { RawStockItem, StockSearchParams, StockSearchQuery, IStockMediaProvider };

/**
 * Pixabay Stock Media Provider Adapter (Phase 2A)
 * 
 * Strict Isolation:
 * - Server-side only (PIXABAY_API_KEY is never exposed to frontend or client)
 * - Conforms to official Pixabay API specifications (100 req/60s rate limits, 24h caching)
 * - Rate-limit aware, with timeout, exponential backoff retries, and 429 handling
 * - Zero knowledge of Timeline, Intent, or UI.
 */
export class PixabayProvider implements IStockMediaProvider {
  public readonly name = 'pixabay' as const;
  private apiKey: string;
  private readonly baseUrl = 'https://pixabay.com/api/';
  private readonly videosUrl = 'https://pixabay.com/api/videos/';
  private cache = PixabayCache.getInstance();

  // Rate Limiter: 100 requests per 60 seconds rolling window
  private static requestTimestamps: number[] = [];
  private static readonly RATE_LIMIT_WINDOW_MS = 60 * 1000;
  private static readonly MAX_REQUESTS_PER_WINDOW = 95; // 95 to stay safely under 100
  private static readonly REQUEST_TIMEOUT_MS = 8000; // 8 seconds timeout
  private static readonly MAX_RETRIES = 2; // Up to 2 retries for transient 5xx

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.PIXABAY_API_KEY || '';
  }

  /**
   * Helper: Normalize search query according to Pixabay constraints (max 100 chars, trimmed)
   */
  public normalizeQuery(query: string): string {
    if (!query) return '';
    return query
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/[^\w\s\u0600-\u06FF-]/g, '') // Keep letters, numbers, spaces, Arabic, and hyphens
      .slice(0, 100)
      .trim();
  }

  /**
   * Check and record rate limit usage
   */
  private checkRateLimit(): boolean {
    const now = Date.now();
    PixabayProvider.requestTimestamps = PixabayProvider.requestTimestamps.filter(
      ts => now - ts < PixabayProvider.RATE_LIMIT_WINDOW_MS
    );

    if (PixabayProvider.requestTimestamps.length >= PixabayProvider.MAX_REQUESTS_PER_WINDOW) {
      console.warn('[PixabayProvider] Approaching rate limit (95 req/60s). Throttling.');
      return false;
    }

    PixabayProvider.requestTimestamps.push(now);
    return true;
  }

  /**
   * Search Videos on Pixabay (Official API videos/)
   */
  public async searchVideos(params: StockSearchParams): Promise<RawStockItem[]> {
    if (params.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const query = this.normalizeQuery(params.query || '');
    if (!query) return [];

    // 1. Check 24-Hour Server Cache (Pixabay API Requirement)
    const cacheKey = this.cache.generateKey('video', {
      q: query,
      orientation: params.orientation || 'all',
      page: params.page || 1,
      perPage: params.perPage || 8,
    });

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 2. Mock fallback if API key is not present in environment
    if (!this.apiKey) {
      const mockResults = this.generateMockStockResults(params, 'video');
      this.cache.set(cacheKey, mockResults);
      return mockResults;
    }

    // 3. Rate-limit guard — never return deceptive mock clips on API throttling
    if (!this.checkRateLimit()) {
      console.warn('[PixabayProvider] Local rate-limit reached on video search; returning empty results cleanly.');
      return [];
    }

    // 4. Build official URL
    const url = new URL(this.videosUrl);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('q', query);
    url.searchParams.set('per_page', String(Math.min(params.perPage || 8, 20)));
    url.searchParams.set('page', String(params.page || 1));

    if (params.orientation && params.orientation !== 'all') {
      url.searchParams.set('orientation', params.orientation);
    }

    // 5. Execute with Timeout and Retries
    const items = await this.executeFetchWithRetry(
      url.toString(),
      (data) => {
        if (!Array.isArray(data?.hits)) return [];
        return data.hits.map((hit: any) => this.normalizeVideoHit(hit));
      },
      params.signal
    );

    // 6. Cache for 24 hours
    this.cache.set(cacheKey, items);
    return items;
  }

  /**
   * Search Images on Pixabay (Official API api/)
   */
  public async searchImages(params: StockSearchParams): Promise<RawStockItem[]> {
    if (params.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const query = this.normalizeQuery(params.query || '');
    if (!query) return [];

    // 1. Check 24-Hour Server Cache (Pixabay API Requirement)
    const cacheKey = this.cache.generateKey('image', {
      q: query,
      orientation: params.orientation || 'all',
      page: params.page || 1,
      perPage: params.perPage || 8,
    });

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    if (!this.apiKey) {
      const mockResults = this.generateMockStockResults(params, 'image');
      this.cache.set(cacheKey, mockResults);
      return mockResults;
    }

    if (!this.checkRateLimit()) {
      console.warn('[PixabayProvider] Local rate-limit reached on image search; returning empty results cleanly.');
      return [];
    }

    const url = new URL(this.baseUrl);
    url.searchParams.set('key', this.apiKey);
    url.searchParams.set('q', query);
    url.searchParams.set('image_type', 'photo');
    url.searchParams.set('per_page', String(Math.min(params.perPage || 8, 20)));
    url.searchParams.set('page', String(params.page || 1));

    if (params.orientation && params.orientation !== 'all') {
      url.searchParams.set('orientation', params.orientation);
    }

    const items = await this.executeFetchWithRetry(
      url.toString(),
      (data) => {
        if (!Array.isArray(data?.hits)) return [];
        return data.hits.map((hit: any) => this.normalizeImageHit(hit));
      },
      params.signal
    );

    this.cache.set(cacheKey, items);
    return items;
  }

  /**
   * Flexible multi-query search conforming to StockSearchQuery
   */
  public async search(query: StockSearchQuery): Promise<RawStockItem[]> {
    if (query.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const mediaType = query.mediaType || 'video';
    const orientation = query.orientation || 'all';
    const limit = query.limit || 8;
    const allResults: RawStockItem[] = [];
    const seenIds = new Set<string>();

    for (const q of query.queries) {
      if (query.signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const items = mediaType === 'image'
        ? await this.searchImages({ query: q, orientation, perPage: limit, signal: query.signal })
        : await this.searchVideos({ query: q, orientation, perPage: limit, signal: query.signal });

      for (const item of items) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          allResults.push(item);
        }
      }

      if (allResults.length >= limit) break;
    }

    return allResults.slice(0, limit);
  }

  /**
   * Resilient Fetch with Timeout, 429 detection, and exponential retry
   */
  private async executeFetchWithRetry(
    urlStr: string,
    normalizer: (data: any) => RawStockItem[],
    externalSignal?: AbortSignal
  ): Promise<RawStockItem[]> {
    if (externalSignal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    let attempt = 0;

    while (attempt <= PixabayProvider.MAX_RETRIES) {
      if (externalSignal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      attempt++;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PixabayProvider.REQUEST_TIMEOUT_MS);
      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      try {
        const res = await fetch(urlStr, {
          signal: controller.signal,
          headers: { 'Accept': 'application/json' },
        });

        clearTimeout(timeoutId);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }

        // 429 Rate Limit Handling
        if (res.status === 429) {
          console.warn('[PixabayProvider] Received HTTP 429 (Too Many Requests). Pixabay rate limit reached.');
          return [];
        }

        // Transient Server Errors (502, 503, 504) -> Retry with backoff
        if ([502, 503, 504].includes(res.status) && attempt <= PixabayProvider.MAX_RETRIES) {
          const delayMs = attempt * 500;
          console.warn(`[PixabayProvider] Transient error ${res.status}. Retrying in ${delayMs}ms (attempt ${attempt})...`);
          await new Promise(r => setTimeout(r, delayMs));
          continue;
        }

        if (!res.ok) {
          console.warn(`[PixabayProvider] Request failed with HTTP ${res.status}: ${res.statusText}`);
          return [];
        }

        // Safe JSON parsing
        const text = await res.text();
        let data: any;
        try {
          data = JSON.parse(text);
        } catch {
          console.warn('[PixabayProvider] Invalid JSON response from Pixabay API');
          return [];
        }

        return normalizer(data);
      } catch (err: any) {
        clearTimeout(timeoutId);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (externalSignal?.aborted) {
          const abortErr = new Error('JOB_CANCELLED');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (err.name === 'AbortError') {
          console.warn(`[PixabayProvider] Request timed out after ${PixabayProvider.REQUEST_TIMEOUT_MS}ms`);
        } else {
          console.warn(`[PixabayProvider] Network error on attempt ${attempt}:`, err.message);
        }

        if (attempt <= PixabayProvider.MAX_RETRIES) {
          await new Promise(r => setTimeout(r, attempt * 500));
          continue;
        }
        return [];
      }
    }

    return [];
  }

  /**
   * Normalizes a Pixabay Video Hit into RawStockItem contract
   */
  public normalizeVideoHit(hit: any): RawStockItem {
    const rawTags = (hit.tags || '').split(',').map((t: string) => t.trim().toLowerCase()).filter(Boolean);
    const v = hit.videos || {};
    // Renditions: large, medium, small, tiny
    const downloadVideo = v.large || v.medium || v.small || v.tiny || {};
    const previewVideo = v.small || v.tiny || v.medium || downloadVideo;

    const width = downloadVideo.width || 1920;
    const height = downloadVideo.height || 1080;
    const aspectRatio = height > 0 ? Number((width / height).toFixed(3)) : 1.778;

    const thumbUrl = hit.picture_id
      ? `https://i.vimeocdn.com/video/${hit.picture_id}_640x360.jpg`
      : previewVideo.thumbnail || 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=640';

    const title = rawTags.length > 0
      ? rawTags.slice(0, 3).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : `Pixabay Video #${hit.id}`;

    return {
      id: `pixabay_vid_${hit.id}`,
      provider: 'pixabay',
      providerAssetId: String(hit.id),
      mediaType: 'video',
      title,
      tags: rawTags,
      previewUrl: previewVideo.url || downloadVideo.url || '',
      thumbnailUrl: thumbUrl,
      downloadUrl: downloadVideo.url || '',
      duration: hit.duration || 10,
      width,
      height,
      aspectRatio,
      sourcePageUrl: hit.pageURL || `https://pixabay.com/videos/id-${hit.id}/`,
    };
  }

  /**
   * Normalizes a Pixabay Image Hit into RawStockItem contract
   */
  public normalizeImageHit(hit: any): RawStockItem {
    const rawTags = (hit.tags || '').split(',').map((t: string) => t.trim().toLowerCase()).filter(Boolean);
    const width = hit.imageWidth || 1920;
    const height = hit.imageHeight || 1080;
    const aspectRatio = height > 0 ? Number((width / height).toFixed(3)) : 1.778;

    const title = rawTags.length > 0
      ? rawTags.slice(0, 3).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : `Pixabay Photo #${hit.id}`;

    return {
      id: `pixabay_img_${hit.id}`,
      provider: 'pixabay',
      providerAssetId: String(hit.id),
      mediaType: 'image',
      title,
      tags: rawTags,
      previewUrl: hit.webformatURL || hit.largeImageURL || '',
      thumbnailUrl: hit.webformatURL || hit.previewURL || '',
      downloadUrl: hit.largeImageURL || hit.webformatURL || '',
      duration: undefined,
      width,
      height,
      aspectRatio,
      sourcePageUrl: hit.pageURL || `https://pixabay.com/photos/id-${hit.id}/`,
    };
  }

  /**
   * Mock fallback generator when API key is missing
   */
  private generateMockStockResults(params: StockSearchParams, type: 'video' | 'image'): RawStockItem[] {
    const q = (params.query || 'technology').toLowerCase();
    const count = params.perPage || 4;
    const isVertical = params.orientation === 'vertical';

    const results: RawStockItem[] = [];
    const mockTopics = [
      { tag: 'servers', terms: ['datacenter', 'server', 'rack', 'cloud', 'infrastructure'] },
      { tag: 'coding', terms: ['developer', 'coding', 'software', 'programming', 'terminal', 'ide'] },
      { tag: 'monitoring', terms: ['dashboard', 'metrics', 'sentry', 'analytics', 'charts', 'error'] },
      { tag: 'collaboration', terms: ['team', 'devops', 'meeting', 'office', 'planning'] },
      { tag: 'delivery', terms: ['delivery', 'release', 'launch', 'software', 'agile', 'quality', 'product'] },
      { tag: 'cicd', terms: ['cicd', 'pipeline', 'automation', 'build', 'flow', 'continuous'] }
    ];

    const matchedTopic = mockTopics.find(t => t.terms.some(term => q.includes(term))) || mockTopics[0];

    for (let i = 1; i <= count; i++) {
      const assetId = 100000 + (Math.abs(this.hashCode(q)) % 800000) + i * 17;
      const width = isVertical ? 1080 : 1920;
      const height = isVertical ? 1920 : 1080;
      const aspectRatio = isVertical ? 0.563 : 1.778;

      results.push({
        id: `pixabay_${type === 'video' ? 'vid' : 'img'}_${assetId}`,
        provider: 'pixabay',
        providerAssetId: String(assetId),
        mediaType: type,
        title: `${matchedTopic.terms[i % matchedTopic.terms.length].toUpperCase()} ${type === 'video' ? 'Footage' : 'Shot'}`,
        tags: [matchedTopic.tag, ...matchedTopic.terms],
        previewUrl: type === 'video'
          ? `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4?asset=${assetId}`
          : `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=800&fit=crop&asset=${assetId}`,
        thumbnailUrl: `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=640&fit=crop&asset=${assetId}`,
        downloadUrl: type === 'video'
          ? `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4?asset=${assetId}`
          : `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=1920&asset=${assetId}`,
        duration: type === 'video' ? (6 + (i * 2)) : undefined,
        width,
        height,
        aspectRatio,
        sourcePageUrl: `https://pixabay.com/${type}s/detail-${assetId}/`,
      });
    }

    return results;
  }

  private hashCode(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    }
    return h;
  }
}
