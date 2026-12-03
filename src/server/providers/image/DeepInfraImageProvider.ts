import OpenAI from 'openai';
import {
  IImageGenerationProvider,
  ImageDimension,
  ImageGenerationOptions,
  GeneratedImageResult,
} from './IImageGenerationProvider';

export const DEEPINFRA_FLUX_MODEL = 'black-forest-labs/FLUX-2-klein-4b';
export const DEEPINFRA_BASE_URL = 'https://api.deepinfra.com/v1/openai';

// Standard aspect ratio dimensions optimized for FLUX.2 Klein 4B (~1MP baseline, multiples of 32/64)
export const ASPECT_RATIO_PRESETS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768, height: 1344 },
  '4:3': { width: 1152, height: 864 },
  '3:4': { width: 864, height: 1152 },
  '21:9': { width: 1536, height: 640 },
};

/**
 * Fast buffer inspector for PNG/JPEG dimensions and MIME types without heavy native deps.
 */
function inspectImageBuffer(buffer: Buffer): { width: number; height: number; mimeType: string } | null {
  if (!buffer || buffer.length < 24) return null;

  // PNG
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return { width, height, mimeType: 'image/png' };
  }

  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let offset = 2;
    while (offset < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      // Baseline / Progressive SOF markers (SOF0, SOF1, SOF2)
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 8 < buffer.length) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return { width, height, mimeType: 'image/jpeg' };
        }
      }
      const length = buffer.readUInt16BE(offset + 2);
      offset += 2 + length;
    }
    return { width: 1024, height: 1024, mimeType: 'image/jpeg' };
  }

  // WebP
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { width: 1024, height: 1024, mimeType: 'image/webp' };
  }

  return null;
}

export class DeepInfraImageProvider implements IImageGenerationProvider {
  public readonly name = 'deepinfra';
  public readonly defaultModel = DEEPINFRA_FLUX_MODEL;

  private client: OpenAI | null = null;

  constructor() {
    // Lazy or explicit client creation
  }

  private getClient(): OpenAI {
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      throw new Error(
        'Configuration error: DEEPINFRA_API_KEY is not configured in server environment. Configure DEEPINFRA_API_KEY in .env.local to enable FLUX.2 Klein 4B image generation.'
      );
    }

    if (!this.client) {
      this.client = new OpenAI({
        baseURL: DEEPINFRA_BASE_URL,
        apiKey: apiKey.trim(),
        timeout: 90_000,
        maxRetries: 2,
      });
    }

    return this.client;
  }

  /**
   * Published formula: $0.014 * (width / 1024) * (height / 1024)
   */
  public calculateCost(width: number, height: number): number {
    const cost = 0.014 * (width / 1024) * (height / 1024);
    // Round to 5 decimal places for clean display
    return Math.round(cost * 100000) / 100000;
  }

  /**
   * Resolve width and height based on requested ratio or custom dimensions.
   */
  public resolveDimensions(aspectRatio?: string, customWidth?: number, customHeight?: number): ImageDimension {
    if (customWidth && customHeight && customWidth > 0 && customHeight > 0) {
      // Round to nearest multiple of 16 or 32 for model safety
      const width = Math.round(customWidth / 32) * 32;
      const height = Math.round(customHeight / 32) * 32;
      return {
        width,
        height,
        aspectRatio: `${width}:${height}`,
      };
    }

    const key = (aspectRatio || '16:9').trim();
    const preset = ASPECT_RATIO_PRESETS[key] || ASPECT_RATIO_PRESETS['16:9'];
    return {
      width: preset.width,
      height: preset.height,
      aspectRatio: key in ASPECT_RATIO_PRESETS ? key : '16:9',
    };
  }

  /**
   * Generate image via DeepInfra OpenAI-compatible Images API.
   */
  public async generateImage(options: ImageGenerationOptions): Promise<GeneratedImageResult> {
    if (options.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const client = this.getClient();

    const prompt = (options.prompt || '').trim();
    if (!prompt) {
      throw new Error('Image generation prompt cannot be empty.');
    }

    const dims = this.resolveDimensions(options.aspectRatio, options.width, options.height);
    const model = options.model || this.defaultModel;
    const sizeString = `${dims.width}x${dims.height}`;

    let response: any;
    try {
      response = await client.images.generate(
        {
          model: model,
          prompt: prompt,
          n: 1,
          size: sizeString as any,
        },
        options.signal ? { signal: options.signal } : undefined
      );
    } catch (err: any) {
      if (
        options.signal?.aborted ||
        err?.name === 'AbortError' ||
        err?.name === 'APIUserAbortError' ||
        err?.message === 'JOB_CANCELLED'
      ) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      // Sanitize any accidental error messages containing keys
      const msg = err?.message || 'DeepInfra API request failed';
      const sanitized = msg.replace(/(Bearer\s+)[A-Za-z0-9_-]+/gi, '$1[REDACTED]');
      throw new Error(`DeepInfra Image Generation Error: ${sanitized}`);
    }

    if (options.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    if (!response?.data || !response.data[0]) {
      throw new Error('DeepInfra returned an empty or invalid response payload.');
    }

    const item = response.data[0];
    let imageBuffer: Buffer;
    let sourceType: 'b64_json' | 'url' = 'b64_json';

    if (item.b64_json) {
      imageBuffer = Buffer.from(item.b64_json, 'base64');
      sourceType = 'b64_json';
    } else if (item.url) {
      sourceType = 'url';
      const fetchRes = await fetch(item.url, options.signal ? { signal: options.signal } : undefined);
      if (!fetchRes.ok) {
        throw new Error(`Failed to fetch generated image from provider URL (HTTP ${fetchRes.status})`);
      }
      imageBuffer = Buffer.from(await fetchRes.arrayBuffer());
    } else {
      throw new Error('DeepInfra response did not contain either b64_json or url.');
    }

    if (!imageBuffer || imageBuffer.length === 0) {
      throw new Error('Decoded image buffer is empty.');
    }

    // Inspect buffer to extract real dimensions and MIME type
    const inspected = inspectImageBuffer(imageBuffer);
    const actualWidth = inspected?.width || dims.width;
    const actualHeight = inspected?.height || dims.height;
    const mimeType = inspected?.mimeType || 'image/png';
    const costUsd = this.calculateCost(actualWidth, actualHeight);

    return {
      provider: 'deepinfra',
      model,
      imageBuffer,
      mimeType,
      width: actualWidth,
      height: actualHeight,
      aspectRatio: dims.aspectRatio,
      costUsd,
      revisedPrompt: item.revised_prompt || undefined,
      sourceType,
    };
  }
}
