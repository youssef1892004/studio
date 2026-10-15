/**
 * ImagePromptBuilder:
 * Prepares and enhances prompts for FLUX.2 Klein 4B image generation.
 */

export interface PromptBuildOptions {
  userPrompt?: string;
  contextText?: string;
  style?: 'cinematic' | 'photorealistic' | 'minimal' | 'illustration' | '3d_render' | 'raw';
  aspectRatio?: string;
  negativeHints?: string[];
}

export class ImagePromptBuilder {
  /**
   * Cleans text, removes punctuation clutter, HTML/markdown tags.
   */
  public static cleanText(raw: string): string {
    return (raw || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[`*#_[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Enhances a prompt with photographic, cinematic, or artistic style cues suited for FLUX.2.
   */
  public static buildPrompt(options: PromptBuildOptions): string {
    const raw = this.cleanText(options.userPrompt || options.contextText || '');
    if (!raw) return '';

    const style = options.style || 'photorealistic';

    if (style === 'raw') {
      return raw;
    }

    const enhancements: string[] = [];

    switch (style) {
      case 'cinematic':
        enhancements.push('cinematic lighting, 8k resolution, filmic color grading, depth of field, high visual fidelity');
        break;
      case 'photorealistic':
        enhancements.push('photorealistic, crisp focus, clean lighting, natural colors, high detail');
        break;
      case 'illustration':
        enhancements.push('modern digital illustration, expressive style, harmonious color palette, clean vectors');
        break;
      case '3d_render':
        enhancements.push('3D render, octane render style, smooth ambient occlusion, subtle reflections, modern studio lighting');
        break;
      case 'minimal':
        enhancements.push('minimalist composition, clean background, balanced negative space, elegant lighting');
        break;
    }

    return `${raw}, ${enhancements.join(', ')}`;
  }
}
