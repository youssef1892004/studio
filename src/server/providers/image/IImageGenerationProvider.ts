/**
 * Interface for AI Image Generation Providers in Muejam Studio.
 */

export interface ImageDimension {
  width: number;
  height: number;
  aspectRatio: string; // e.g. '1:1', '16:9', '9:16', '4:3', '3:4', '21:9'
}

export interface ImageGenerationOptions {
  prompt: string;
  model?: string;
  aspectRatio?: string; // defaults to '16:9' or '1:1'
  width?: number;
  height?: number;
  n?: number;
  signal?: AbortSignal;
}

export interface GeneratedImageResult {
  provider: 'deepinfra';
  model: string;
  imageBuffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
  aspectRatio: string;
  costUsd: number;
  revisedPrompt?: string;
  sourceType: 'b64_json' | 'url';
}

export interface IImageGenerationProvider {
  /**
   * Name of the provider.
   */
  readonly name: string;

  /**
   * Default model identifier.
   */
  readonly defaultModel: string;

  /**
   * Generate an image using text description.
   */
  generateImage(options: ImageGenerationOptions): Promise<GeneratedImageResult>;

  /**
   * Calculate expected cost in USD using published pricing formula.
   */
  calculateCost(width: number, height: number): number;

  /**
   * Resolve width and height for a requested aspect ratio.
   */
  resolveDimensions(aspectRatio?: string, customWidth?: number, customHeight?: number): ImageDimension;
}
