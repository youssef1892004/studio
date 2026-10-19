export type ClassificationSource = 
  | 'explicit_type'
  | 'asset_metadata'
  | 'pack_manifest'
  | 'mime_type'
  | 'extension'
  | 'path_heuristic'
  | 'unknown';

export interface ClassificationResult {
  type: 'image' | 'video' | 'audio' | 'text' | 'unknown';
  mime: string;
  extension: string;
  confidence: number;
  source: ClassificationSource;
  reason: string;
}

export class MediaClassifier {
  private static cache = new Map<string, ClassificationResult>();

  private static IMAGE_EXTENSIONS = new Set(['svg', 'png', 'webp', 'jpg', 'jpeg', 'gif', 'avif', 'bmp']);
  private static VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv', 'avi']);
  private static AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'aac', 'ogg', 'flac', 'm4a', 'opus']);

  /**
   * Clears classification cache.
   */
  public static clearCache(): void {
    this.cache.clear();
  }

  /**
   * Computes a cache key based on project ID, pack version, and item/URL.
   */
  private static createCacheKey(input: any, projectId?: string, packVersion?: string): string {
    const rawKey = typeof input === 'string' 
      ? input 
      : `${input?.id || ''}:${input?.url || ''}:${input?.assetId || ''}:${input?.type || ''}`;
    return `${projectId || 'global'}:${packVersion || 'v1'}:${rawKey}`;
  }

  /**
   * Main classification method utilizing a 7-stage priority evaluation hierarchy.
   */
  public static classify(input: any, projectId?: string, packVersion?: string): ClassificationResult {
    if (!input) {
      return {
        type: 'unknown',
        mime: '',
        extension: '',
        confidence: 0,
        source: 'unknown',
        reason: 'Input is null or undefined'
      };
    }

    const cacheKey = this.createCacheKey(input, projectId, packVersion);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const result = this.classifyInternal(input);
    this.cache.set(cacheKey, result);
    return result;
  }

  private static classifyInternal(input: any): ClassificationResult {
    const isString = typeof input === 'string';
    const item = isString ? { url: input } : input;
    const url = (item.url || item.assetId || item.source || item.audioUrl || (isString ? input : '')).split('?')[0];

    // Stage 1: Explicit Runtime Type (if item.type is explicit and valid)
    if (item.type && ['image', 'video', 'scene', 'audio', 'text', 'music', 'voice', 'sfx'].includes(item.type)) {
      let mappedType: 'image' | 'video' | 'audio' | 'text' = 'image';
      if (item.type === 'video' || item.type === 'scene') mappedType = 'video';
      else if (item.type === 'audio' || item.type === 'music' || item.type === 'voice' || item.type === 'sfx') mappedType = 'audio';
      else if (item.type === 'text') mappedType = 'text';

      // Verify explicit type does not conflict with SVG path or extension
      const ext = this.getExtension(url).toLowerCase();
      if (this.IMAGE_EXTENSIONS.has(ext) && mappedType === 'video') {
        // Drift detected -> fallback to lower priority stages
      } else {
        return {
          type: mappedType,
          mime: this.getMimeType(url),
          extension: ext,
          confidence: 1.0,
          source: 'explicit_type',
          reason: `Explicit type '${item.type}' provided on item`
        };
      }
    }

    // Stage 2: Asset Metadata
    const metaType = (item.metadata?.type || item.assetType || '').toLowerCase();
    if (metaType) {
      if (['stickers', 'emoji', 'shapes', 'image', 'photo', 'svg'].includes(metaType)) {
        return {
          type: 'image',
          mime: this.getMimeType(url),
          extension: this.getExtension(url),
          confidence: 0.95,
          source: 'asset_metadata',
          reason: `Asset metadata type '${metaType}' classified as image`
        };
      }
      if (['video', 'clip', 'footage'].includes(metaType)) {
        return {
          type: 'video',
          mime: this.getMimeType(url),
          extension: this.getExtension(url),
          confidence: 0.95,
          source: 'asset_metadata',
          reason: `Asset metadata type '${metaType}' classified as video`
        };
      }
      if (['audio', 'music', 'voice', 'sound', 'sfx'].includes(metaType)) {
        return {
          type: 'audio',
          mime: this.getMimeType(url),
          extension: this.getExtension(url),
          confidence: 0.95,
          source: 'asset_metadata',
          reason: `Asset metadata type '${metaType}' classified as audio`
        };
      }
    }

    // Stage 3: Pack Manifest
    const packType = (item.packType || item.packManifest?.type || '').toLowerCase();
    if (packType) {
      if (['motion_graphic', 'vector', 'sticker', 'image'].includes(packType)) {
        return {
          type: 'image',
          mime: this.getMimeType(url),
          extension: this.getExtension(url),
          confidence: 0.90,
          source: 'pack_manifest',
          reason: `Pack manifest type '${packType}' classified as image`
        };
      }
    }

    // Stage 4: Mime Type (if item.mimeType is provided)
    const mime = (item.mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) {
      return {
        type: 'image',
        mime,
        extension: this.getExtension(url),
        confidence: 0.85,
        source: 'mime_type',
        reason: `Mime type '${mime}' classified as image`
      };
    }
    if (mime.startsWith('video/')) {
      return {
        type: 'video',
        mime,
        extension: this.getExtension(url),
        confidence: 0.85,
        source: 'mime_type',
        reason: `Mime type '${mime}' classified as video`
      };
    }
    if (mime.startsWith('audio/')) {
      return {
        type: 'audio',
        mime,
        extension: this.getExtension(url),
        confidence: 0.85,
        source: 'mime_type',
        reason: `Mime type '${mime}' classified as audio`
      };
    }

    // Stage 5: Extension
    const ext = this.getExtension(url).toLowerCase();
    if (this.IMAGE_EXTENSIONS.has(ext)) {
      return {
        type: 'image',
        mime: this.getMimeType(url),
        extension: ext,
        confidence: 0.80,
        source: 'extension',
        reason: `File extension '.${ext}' classified as image`
      };
    }
    if (this.VIDEO_EXTENSIONS.has(ext)) {
      return {
        type: 'video',
        mime: this.getMimeType(url),
        extension: ext,
        confidence: 0.80,
        source: 'extension',
        reason: `File extension '.${ext}' classified as video`
      };
    }
    if (this.AUDIO_EXTENSIONS.has(ext)) {
      return {
        type: 'audio',
        mime: this.getMimeType(url),
        extension: ext,
        confidence: 0.80,
        source: 'extension',
        reason: `File extension '.${ext}' classified as audio`
      };
    }

    // Stage 6: Path Heuristics
    if (url.includes('/assets/motion/') || url.includes('/assets/stickers/') || url.includes('/assets/icons/')) {
      return {
        type: 'image',
        mime: 'image/svg+xml',
        extension: ext || 'svg',
        confidence: 0.75,
        source: 'path_heuristic',
        reason: `Path heuristic matching asset path '${url}' classified as image`
      };
    }

    // Stage 7: Unknown (default fallback)
    return {
      type: 'unknown',
      mime: '',
      extension: ext,
      confidence: 0,
      source: 'unknown',
      reason: 'No classification criteria matched'
    };
  }

  public static isImage(input: any, projectId?: string, packVersion?: string): boolean {
    const res = this.classify(input, projectId, packVersion);
    return res.type === 'image';
  }

  public static isVideo(input: any, projectId?: string, packVersion?: string): boolean {
    const res = this.classify(input, projectId, packVersion);
    return res.type === 'video';
  }

  public static isAudio(input: any, projectId?: string, packVersion?: string): boolean {
    const res = this.classify(input, projectId, packVersion);
    return res.type === 'audio';
  }

  public static getMediaType(input: any, projectId?: string, packVersion?: string): 'image' | 'video' | 'audio' | 'text' | 'unknown' {
    return this.classify(input, projectId, packVersion).type;
  }

  public static getExtension(path: string): string {
    if (!path) return '';
    const cleanPath = path.split('?')[0].split('#')[0];
    const parts = cleanPath.split('.');
    return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
  }

  public static getMimeType(path: string): string {
    const ext = this.getExtension(path);
    switch (ext) {
      case 'svg': return 'image/svg+xml';
      case 'png': return 'image/png';
      case 'webp': return 'image/webp';
      case 'jpg':
      case 'jpeg': return 'image/jpeg';
      case 'gif': return 'image/gif';
      case 'mp4': return 'video/mp4';
      case 'webm': return 'video/webm';
      case 'mov': return 'video/quicktime';
      case 'mp3': return 'audio/mpeg';
      case 'wav': return 'audio/wav';
      case 'aac': return 'audio/aac';
      case 'ogg': return 'audio/ogg';
      default: return '';
    }
  }
}
