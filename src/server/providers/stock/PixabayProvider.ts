import { 
  IStockMediaProvider, 
  StockSearchParams, 
  RawStockItem 
} from './IStockMediaProvider';

export type { RawStockItem, StockSearchParams, IStockMediaProvider };

/**
 * Pixabay Stock Media Provider Adapter (Phase 2A)
 * Implements IStockMediaProvider without knowledge of Timeline, Intent, or UI.
 */
export class PixabayProvider implements IStockMediaProvider {
  public readonly name = 'pixabay' as const;
  private apiKey: string;
  private readonly baseUrl = 'https://pixabay.com/api/';
  private readonly videosUrl = 'https://pixabay.com/api/videos/';

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.PIXABAY_API_KEY || '';
  }

  /**
   * Search Videos on Pixabay
   */
  public async searchVideos(params: StockSearchParams): Promise<RawStockItem[]> {
    const query = (params.query || '').trim();
    if (!query) return [];

    if (!this.apiKey) {
      // Graceful local/mock fallback when API key is not configured in environment
      return this.generateMockStockResults(params, 'video');
    }

    try {
      const url = new URL(this.videosUrl);
      url.searchParams.set('key', this.apiKey);
      url.searchParams.set('q', query);
      url.searchParams.set('per_page', String(Math.min(params.perPage || 8, 20)));
      url.searchParams.set('page', String(params.page || 1));

      if (params.orientation && params.orientation !== 'all') {
        url.searchParams.set('orientation', params.orientation);
      }

      const res = await fetch(url.toString(), {
        headers: { 'Accept': 'application/json' },
      });

      if (!res.ok) {
        console.warn(`[PixabayProvider] Video search failed (${res.status} ${res.statusText}), using fallback.`);
        return this.generateMockStockResults(params, 'video');
      }

      const data = await res.json();
      if (!Array.isArray(data.hits)) {
        return [];
      }

      return data.hits.map((hit: any) => this.normalizeVideoHit(hit));
    } catch (err) {
      console.warn('[PixabayProvider] Network request error in searchVideos:', err);
      return this.generateMockStockResults(params, 'video');
    }
  }

  /**
   * Search Images on Pixabay
   */
  public async searchImages(params: StockSearchParams): Promise<RawStockItem[]> {
    const query = (params.query || '').trim();
    if (!query) return [];

    if (!this.apiKey) {
      return this.generateMockStockResults(params, 'image');
    }

    try {
      const url = new URL(this.baseUrl);
      url.searchParams.set('key', this.apiKey);
      url.searchParams.set('q', query);
      url.searchParams.set('image_type', 'photo');
      url.searchParams.set('per_page', String(Math.min(params.perPage || 8, 20)));
      url.searchParams.set('page', String(params.page || 1));

      if (params.orientation && params.orientation !== 'all') {
        url.searchParams.set('orientation', params.orientation);
      }

      const res = await fetch(url.toString(), {
        headers: { 'Accept': 'application/json' },
      });

      if (!res.ok) {
        console.warn(`[PixabayProvider] Image search failed (${res.status} ${res.statusText}), using fallback.`);
        return this.generateMockStockResults(params, 'image');
      }

      const data = await res.json();
      if (!Array.isArray(data.hits)) {
        return [];
      }

      return data.hits.map((hit: any) => this.normalizeImageHit(hit));
    } catch (err) {
      console.warn('[PixabayProvider] Network request error in searchImages:', err);
      return this.generateMockStockResults(params, 'image');
    }
  }

  /**
   * Normalizes a Pixabay Video Hit into RawStockItem contract
   */
  public normalizeVideoHit(hit: any): RawStockItem {
    const rawTags = (hit.tags || '').split(',').map((t: string) => t.trim().toLowerCase()).filter(Boolean);
    const v = hit.videos || {};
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
      : `Pixabay Image #${hit.id}`;

    return {
      id: `pixabay_img_${hit.id}`,
      provider: 'pixabay',
      providerAssetId: String(hit.id),
      mediaType: 'image',
      title,
      tags: rawTags,
      previewUrl: hit.webformatURL || hit.previewURL || '',
      thumbnailUrl: hit.previewURL || hit.webformatURL || '',
      downloadUrl: hit.largeImageURL || hit.webformatURL || '',
      width,
      height,
      aspectRatio,
      sourcePageUrl: hit.pageURL || `https://pixabay.com/photos/id-${hit.id}/`,
    };
  }

  /**
   * Deterministic Realistic Mock Generator for Testing & Development
   */
  private generateMockStockResults(params: StockSearchParams, mediaType: 'video' | 'image'): RawStockItem[] {
    const q = params.query.toLowerCase();
    const count = Math.min(params.perPage || 4, 8);
    const isVertical = params.orientation === 'vertical';

    const width = isVertical ? 1080 : 1920;
    const height = isVertical ? 1920 : 1080;
    const aspectRatio = Number((width / height).toFixed(3));

    const keywords = q.split(/\s+/).filter(w => w.length > 2);
    const items: RawStockItem[] = [];

    for (let i = 1; i <= count; i++) {
      const idNum = Math.abs(this.hashCode(`${q}_${i}_${mediaType}`)) % 1000000;
      const duration = mediaType === 'video' ? 4 + (i * 2.5) : undefined;
      const tags = [...keywords, mediaType, isVertical ? 'portrait' : 'landscape', 'hd'];

      items.push({
        id: `pixabay_${mediaType === 'video' ? 'vid' : 'img'}_${idNum}`,
        provider: 'pixabay',
        providerAssetId: String(idNum),
        mediaType,
        title: `${q} ${mediaType === 'video' ? 'footage' : 'visual'} #${i}`,
        tags,
        previewUrl: mediaType === 'video' 
          ? `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4`
          : `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=800&auto=format&fit=crop`,
        thumbnailUrl: `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=400&auto=format&fit=crop`,
        downloadUrl: mediaType === 'video'
          ? `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4`
          : `https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=1920&auto=format&fit=crop`,
        duration,
        width,
        height,
        aspectRatio,
        sourcePageUrl: `https://pixabay.com/${mediaType}s/id-${idNum}/`,
      });
    }

    return items;
  }

  private hashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return hash;
  }
}
