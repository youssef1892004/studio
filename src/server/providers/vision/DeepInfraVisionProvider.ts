import OpenAI from 'openai';
import { PreGenAssetRole } from '../../ai/director/SceneDirectorService';
import { ReferenceVideoStyleProfile, validateAndSanitizeStyleProfile } from '../../../lib/director/reference-style-types';

export const DEEPINFRA_GEMMA_VISION_MODEL = 'google/gemma-4-31B-it';
export const DEEPINFRA_BASE_URL = 'https://api.deepinfra.com/v1/openai';

export interface VisionComposition {
  readonly framing?: 'close-up' | 'medium' | 'wide' | 'overhead' | 'flat-lay' | string;
  readonly subjectPlacement?: 'center' | 'left' | 'right' | 'top' | 'bottom' | string;
}

export interface VisionAnalysisResult {
  readonly description: string;
  readonly detectedRole: PreGenAssetRole;
  readonly confidence: number;
  readonly objects: string[];
  readonly purpose: string;
  readonly visibleText?: string[];
  readonly brandName?: string;
  readonly composition: VisionComposition;
  readonly dominantColors: string[];
  readonly style?: 'photographic' | 'illustration' | 'ui' | 'graphic' | '3d_render' | string;
  readonly suggestedPlacement: 'background' | 'foreground' | 'overlay' | 'scene_specific';
  readonly suggestedStage?: string;
  readonly suggestedUsageRationale: string;
  readonly qualityIssues?: string[];
  readonly analyzedAt: string;
  readonly modelUsed: string;
}

import { downloadFromS3, parseS3Reference } from '../../../lib/s3-server';

export interface AnalyzeImageParams {
  imageUrl?: string;
  imageData?: string; // Base64 Data URI or raw base64 string
  assetName?: string;
  userRole?: PreGenAssetRole;
  scriptContext?: string;
  aspectRatio?: string;
}

export interface ValidatedImageData {
  readonly buffer: Buffer;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  readonly dataUri: string;
}

/**
 * Validates raw image buffer:
 * - Checks length and maximum file size (15MB)
 * - Explicitly rejects SVG with clear Arabic guidance
 * - Rejects HTML/XML error payloads
 * - Detects true magic bytes for JPEG, PNG, WebP, GIF
 * - Builds a clean Data URI representation
 */
export function detectAndValidateImage(buffer: Buffer, claimedMime?: string): ValidatedImageData {
  if (!buffer || buffer.length === 0) {
    throw new Error('بيانات الصورة فارغة (0 بايت). يرجى التأكد من اختيار ملف صالح.');
  }

  // 15MB maximum
  const MAX_BYTES = 15 * 1024 * 1024;
  if (buffer.length > MAX_BYTES) {
    throw new Error(`حجم الصورة (${(buffer.length / (1024 * 1024)).toFixed(1)} ميجابايت) يتجاوز الحد الأقصى المسموح به للتحليل البصري (15 ميجابايت).`);
  }

  const sampleSize = Math.min(buffer.length, 512);
  const sampleText = buffer.slice(0, sampleSize).toString('utf8').trim().toLowerCase();

  // 1. Explicit SVG rejection with clear Arabic guidance
  if (
    claimedMime === 'image/svg+xml' ||
    sampleText.startsWith('<svg') ||
    (sampleText.startsWith('<?xml') && sampleText.includes('<svg')) ||
    sampleText.includes('xmlns="http://www.w3.org/2000/svg"')
  ) {
    throw new Error(
      'صيغة SVG غير مدعومة في التحليل البصري الذكي للنموذج. يرجى استخدام صور نقطية مدعومة (JPEG, PNG, WebP) لتحليل المحتوى.'
    );
  }

  // 2. Reject HTML error responses or XML error documents
  if (
    sampleText.startsWith('<!doctype html') ||
    sampleText.startsWith('<html') ||
    sampleText.startsWith('<error>') ||
    sampleText.includes('<code accessdenied') ||
    sampleText.includes('code>accessdenied</code')
  ) {
    throw new Error('تعذر قراءة الصورة: الاستجابة المسترجعة هي صفحة خطأ وليست ملف صورة حقيقي.');
  }

  // 3. Inspect magic bytes for supported raster formats
  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return {
      buffer,
      mimeType: 'image/jpeg',
      dataUri: `data:image/jpeg;base64,${buffer.toString('base64')}`,
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4E &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0D &&
    buffer[5] === 0x0A &&
    buffer[6] === 0x1A &&
    buffer[7] === 0x0A
  ) {
    return {
      buffer,
      mimeType: 'image/png',
      dataUri: `data:image/png;base64,${buffer.toString('base64')}`,
    };
  }

  // WebP: RIFF (bytes 0-3) and WEBP (bytes 8-11)
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return {
      buffer,
      mimeType: 'image/webp',
      dataUri: `data:image/webp;base64,${buffer.toString('base64')}`,
    };
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer.length >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return {
      buffer,
      mimeType: 'image/gif',
      dataUri: `data:image/gif;base64,${buffer.toString('base64')}`,
    };
  }

  throw new Error('صيغة الصورة غير مدعومة أو تعذر قراءة الملف كصورة نقطية صالحة (JPEG, PNG, WebP, GIF).');
}

export class DeepInfraVisionProvider {
  public readonly model = DEEPINFRA_GEMMA_VISION_MODEL;
  private client: OpenAI | null = null;

  private getClient(): OpenAI {
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      throw new Error(
        'Configuration error: DEEPINFRA_API_KEY is not configured on the server. Configure DEEPINFRA_API_KEY in .env.local to enable Vision Intelligence.'
      );
    }

    if (!this.client) {
      this.client = new OpenAI({
        baseURL: DEEPINFRA_BASE_URL,
        apiKey: apiKey.trim(),
        timeout: 30000,
      });
    }

    return this.client;
  }

  /**
   * Securely prepares and validates the image into a Base64 Data URI:
   * 1. Direct Base64 data from client
   * 2. Trusted S3 / Wasabi storage direct retrieval via GetObjectCommand
   * 3. External HTTP/HTTPS with SSRF protection
   * 4. Magic-byte verification and SVG rejection
   */
  private async prepareValidatedImage(params: AnalyzeImageParams): Promise<ValidatedImageData> {
    const rawData = (params.imageData || '').trim();
    const rawUrl = (params.imageUrl || '').trim();

    // 1. Direct Base64 Data URI from client
    if (rawData) {
      if (rawData.startsWith('data:')) {
        const matches = rawData.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (!matches) {
          throw new Error('بيانات الصورة بتنسيق Data URI غير صالحة.');
        }
        const claimedMime = matches[1].toLowerCase();
        const base64Payload = matches[2];
        const buffer = Buffer.from(base64Payload, 'base64');
        return detectAndValidateImage(buffer, claimedMime);
      } else {
        const buffer = Buffer.from(rawData, 'base64');
        return detectAndValidateImage(buffer);
      }
    }

    if (!rawUrl) {
      throw new Error('لم يتم توفير رابط أو بيانات صورة للتحليل.');
    }

    // 2. Data URI passed as imageUrl
    if (rawUrl.startsWith('data:')) {
      const matches = rawUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (!matches) {
        throw new Error('رابط الصورة بتنسيق Data URI غير صالح.');
      }
      const claimedMime = matches[1].toLowerCase();
      const base64Payload = matches[2];
      const buffer = Buffer.from(base64Payload, 'base64');
      return detectAndValidateImage(buffer, claimedMime);
    }

    // 3. Browser blob: or file: URL rejection with clear Arabic error
    if (rawUrl.startsWith('blob:') || rawUrl.startsWith('file:')) {
      throw new Error('رابط الصورة محلي في المتصفح ولم يكتمل رفعه إلى السحابة بعد. يرجى الانتظار حتى اكتمال الرفع أو إعادة المحاولة.');
    }

    // 4. Wasabi / S3 Storage resolution
    const s3Ref = parseS3Reference(rawUrl);
    if (s3Ref) {
      try {
        console.log(`[DeepInfraVisionProvider] Retrieving image from S3 storage: bucket=${s3Ref.bucket}, key=${s3Ref.key}`);
        const s3Result = await downloadFromS3(s3Ref.key, s3Ref.bucket);
        return detectAndValidateImage(s3Result.buffer, s3Result.contentType);
      } catch (s3Err: any) {
        console.error('[DeepInfraVisionProvider] Failed to retrieve image from S3:', s3Err?.message || s3Err);
        throw new Error(`تعذر الوصول إلى ملف الصورة في التخزين السحابي (Wasabi S3): ${s3Err?.message || 'الملف غير متاح'}`);
      }
    }

    // 5. External HTTP / HTTPS image retrieval with SSRF protection
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        throw new Error('رابط الصورة غير صالح.');
      }

      const host = parsedUrl.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '0.0.0.0' ||
        host === '169.254.169.254' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
        host.endsWith('.local') ||
        host.endsWith('.internal')
      ) {
        throw new Error('غير مسموح بالوصول إلى عناوين الشبكة الداخلية (SSRF Protection).');
      }

      console.log(`[DeepInfraVisionProvider] Downloading external image: host=${host}`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      let res: Response;
      try {
        res = await fetch(rawUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'image/jpeg,image/png,image/webp,image/gif,*/*',
          },
        });
      } catch (fetchErr: any) {
        if (fetchErr?.name === 'AbortError') {
          throw new Error('انتهت مهلة تحميل الصورة من الرابط الخارجي (تجاوزت 15 ثانية).');
        }
        throw new Error(`فشل الاتصال بالرابط الخارجي لتحميل الصورة: ${fetchErr?.message || 'خطأ في الشبكة'}`);
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) {
        throw new Error(`تعذر تحميل الصورة من الرابط الخارجي (رمز الاستجابة: ${res.status} ${res.statusText}).`);
      }

      const contentType = res.headers.get('content-type') || undefined;
      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      return detectAndValidateImage(buffer, contentType);
    }

    throw new Error('صيغة رابط الصورة غير مدعومة. يرجى توفير رابط ويب صالح أو رفع الصورة.');
  }

  /**
   * Analyzes an uploaded brand asset image using google/gemma-4-31B-it
   * and returns structured, validated metadata for the AI Director.
   */
  public async analyzeImage(params: AnalyzeImageParams): Promise<VisionAnalysisResult> {
    const client = this.getClient();

    // 1. Prepare and validate the image to a guaranteed Base64 Data URI
    const validatedImage = await this.prepareValidatedImage(params);
    console.log(
      `[DeepInfraVisionProvider] Image prepared successfully: mime=${validatedImage.mimeType}, size=${(validatedImage.buffer.length / 1024).toFixed(1)}KB`
    );

    const assetNameContext = params.assetName ? `Asset filename or label: "${params.assetName}".` : '';
    const userRoleContext = params.userRole ? `User suggested role: "${params.userRole}".` : '';
    const scriptContext = params.scriptContext ? `Project Video Script / Creative Brief:\n"""\n${params.scriptContext.slice(0, 800)}\n"""` : '';

    const systemInstruction = `You are an expert video director and brand asset analyst for Muejam Studio.
Your task is to analyze the provided image with high accuracy and return ONLY a valid JSON object matching the requested schema.

Analysis Guidelines:
1. "description": 1-2 concise, clear sentences describing the subject, background, and visual essence of the image.
2. "detectedRole": Exactly one of ["logo", "product_image", "main_footage", "supporting_visual", "ui_screenshot"].
   - "logo": Brand symbols, icon emblems, vector typography on solid/transparent background.
   - "product_image": Physical product, packaging, merchandise in focus.
   - "ui_screenshot": Mobile app, website, dashboard, software UI or screen recording grab.
   - "main_footage": People, places, dynamic scenes, or primary real-world action.
   - "supporting_visual": Graphic illustrations, abstract backgrounds, decorative cards, textures.
3. "confidence": Number between 0.0 and 1.0.
4. "objects": Array of 2-5 prominent physical objects or entities visible in the scene.
5. "purpose": Why a marketer or content creator would use this asset in a video.
6. "visibleText": Array of any legible words, titles, slogans, or labels detected in the image. Empty array if none.
7. "brandName": Company or brand name if clearly detected, or null.
8. "composition": Object with:
   - "framing": "close-up" | "medium" | "wide" | "overhead" | "flat-lay"
   - "subjectPlacement": "center" | "left" | "right" | "top" | "bottom"
9. "dominantColors": Array of 2-4 dominant color names or hex strings (e.g. ["#0B132B", "emerald green", "white"]).
10. "style": "photographic" | "illustration" | "ui" | "graphic" | "3d_render"
11. "suggestedPlacement": "background" | "foreground" | "overlay" | "scene_specific"
12. "suggestedStage": One of ["hook", "setup", "core_explanation", "solution", "proof", "climax", "cta", "any"]
13. "suggestedUsageRationale": 1 clear sentence recommending which scene or moment in the video storyboard should feature this asset.
14. "qualityIssues": Array of potential legibility or visual problems (e.g. ["low resolution", "heavy compression artifacts", "cropped text"]), or [] if high quality.

Output Format:
Return ONLY the raw JSON object. Do NOT wrap in markdown or include conversational text.`;

    const userMessageText = `Please analyze this brand image for our video project storyboard.
${assetNameContext}
${userRoleContext}
${scriptContext}`.trim();

    let rawContent = '';
    try {
      const response = await client.chat.completions.create({
        model: this.model,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${systemInstruction}\n\n${userMessageText}`,
              },
              {
                type: 'image_url',
                image_url: {
                  url: validatedImage.dataUri,
                },
              },
            ],
          },
        ],
        temperature: 0.15,
        max_tokens: 1200,
      });

      rawContent = response.choices?.[0]?.message?.content || '';
    } catch (apiErr: any) {
      const msg = apiErr?.message || 'DeepInfra Vision API request failed';
      const sanitized = msg
        .replace(/(Bearer\s+)[A-Za-z0-9_-]+/gi, '$1[REDACTED]')
        .replace(/AWS_SECRET_ACCESS_KEY=[^\s&]+/gi, 'AWS_SECRET_ACCESS_KEY=[REDACTED]');
      console.error(`[DeepInfraVisionProvider] Vision API call failed (${this.model}):`, sanitized);
      throw new Error(`خطأ في خدمة الرؤية الذكية (${this.model}): ${sanitized}`);
    }

    if (!rawContent || rawContent.trim() === '') {
      throw new Error('أعاد نموذج الرؤية الذكية استجابة فارغة.');
    }

    return this.parseAndValidateResponse(rawContent, params.userRole);
  }

  /**
   * Robust JSON extractor and validator for LLM response
   */
  private parseAndValidateResponse(raw: string, fallbackRole?: PreGenAssetRole): VisionAnalysisResult {
    // Strip markdown code fences if present
    let cleaned = raw.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/i, '').replace(/\s*```$/, '');
    }

    // Extract first valid JSON object using regex
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error(`Vision model output was not valid JSON: ${cleaned.slice(0, 100)}...`);
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch (parseErr: any) {
      throw new Error(`Failed to parse vision model JSON response: ${parseErr.message}`);
    }

    const validRoles: PreGenAssetRole[] = ['logo', 'product_image', 'main_footage', 'supporting_visual', 'ui_screenshot'];
    const detectedRole: PreGenAssetRole = validRoles.includes(parsed.detectedRole)
      ? parsed.detectedRole
      : (fallbackRole && validRoles.includes(fallbackRole) ? fallbackRole : 'supporting_visual');

    const validPlacements = ['background', 'foreground', 'overlay', 'scene_specific'] as const;
    const suggestedPlacement = validPlacements.includes(parsed.suggestedPlacement)
      ? parsed.suggestedPlacement
      : (detectedRole === 'logo' ? 'overlay' : (detectedRole === 'product_image' ? 'foreground' : 'scene_specific'));

    return {
      description: typeof parsed.description === 'string' && parsed.description.trim()
        ? parsed.description.trim()
        : 'صورة مرئية للعلامة التجارية',
      detectedRole,
      confidence: typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.min(1.0, Math.max(0.1, parsed.confidence))
        : 0.85,
      objects: Array.isArray(parsed.objects)
        ? parsed.objects.map((o: any) => String(o).trim()).filter(Boolean).slice(0, 6)
        : [],
      purpose: typeof parsed.purpose === 'string' ? parsed.purpose.trim() : 'عرض محتوى مرئي داعم للمشروع',
      visibleText: Array.isArray(parsed.visibleText)
        ? parsed.visibleText.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 10)
        : undefined,
      brandName: typeof parsed.brandName === 'string' && parsed.brandName.trim() ? parsed.brandName.trim() : undefined,
      composition: {
        framing: typeof parsed.composition?.framing === 'string' ? parsed.composition.framing : 'medium',
        subjectPlacement: typeof parsed.composition?.subjectPlacement === 'string' ? parsed.composition.subjectPlacement : 'center',
      },
      dominantColors: Array.isArray(parsed.dominantColors) && parsed.dominantColors.length > 0
        ? parsed.dominantColors.map((c: any) => String(c).trim()).filter(Boolean).slice(0, 5)
        : ['#1A202C', '#E2E8F0'],
      style: typeof parsed.style === 'string' ? parsed.style : 'photographic',
      suggestedPlacement,
      suggestedStage: typeof parsed.suggestedStage === 'string' ? parsed.suggestedStage : 'core_explanation',
      suggestedUsageRationale: typeof parsed.suggestedUsageRationale === 'string' && parsed.suggestedUsageRationale.trim()
        ? parsed.suggestedUsageRationale.trim()
        : 'مناسب لتعزيز الشرح المرئي للمشهد',
      qualityIssues: Array.isArray(parsed.qualityIssues)
        ? parsed.qualityIssues.map((q: any) => String(q).trim()).filter(Boolean)
        : [],
      analyzedAt: new Date().toISOString(),
      modelUsed: this.model,
    };
  }

  /**
   * Analyzes an uploaded reference video contact sheet using google/gemma-4-31B-it
   * and extracts a structured, versioned ReferenceVideoStyleProfile.
   */
  public async analyzeReferenceVideoStyle(params: {
    contactSheetDataUri: string;
    durationSeconds?: number;
    aspectRatio?: string;
    filename?: string;
  }): Promise<ReferenceVideoStyleProfile> {
    const client = this.getClient();

    const validatedImage = await this.prepareValidatedImage({
      imageData: params.contactSheetDataUri,
    });

    const durationInfo = params.durationSeconds ? `Reference Video Duration: ${params.durationSeconds.toFixed(1)} seconds.` : '';
    const aspectInfo = params.aspectRatio ? `Reference Aspect Ratio: ${params.aspectRatio}.` : '';

    const systemInstruction = `You are an expert visual director, brand aesthetician, and motion graphics designer for Muejam Studio.
Your task is to analyze the provided chronological Contact Sheet containing representative sequential frames from a reference video.

CRITICAL BRIEF ISOLATION & STYLE-ONLY EXTRACTION:
- Extract ONLY the visual style, design language, color palette, typography hierarchy, motion character, and composition principles.
- NEVER extract or reproduce specific brand names, logos, product screenshots, or marketing copy seen in the reference frames.
- The user will generate an entirely new advertisement with their own subject, language (Arabic), narration, and product branding.

Analyze the visual language thoroughly and return a valid JSON object matching this schema:
{
  "schemaVersion": "1.0",
  "visualStyle": {
    "styleFamily": "concise style family name (e.g. minimalist-product-ad, fintech-showcase, modern-tech-explainer)",
    "palette": {
      "primary": "#HEX (dominant primary brand or accent color, e.g. #1645FF)",
      "secondary": "#HEX (dominant dark or secondary contrast color, e.g. #07152D)",
      "background": "#HEX (dominant background color, e.g. #F8FAFC or #0B132B)",
      "accent": "#HEX (high-contrast vibrant accent color, e.g. #3C78FF)"
    },
    "backgroundTreatment": "description of background style (e.g. clean-white-and-blue-gradients, deep-navy-studio, soft-matte)",
    "visualDensity": "low" | "medium" | "high",
    "whitespace": "generous" | "balanced" | "compact",
    "lighting": "description (e.g. soft-product-lighting, dynamic-studio-lighting)",
    "typography": {
      "weight": "e.g. bold-headlines, clean-sans, modern-geometric",
      "alignment": "centered" | "left" | "right" | "purposefully-aligned",
      "highlightTreatment": "description (e.g. selected-words-in-blue, pill-badge, contrasting-color-accent)"
    },
    "composition": {
      "productPresentation": "e.g. centered-floating-object, floating-card-isometric, screen-showcase",
      "cardStyle": "e.g. rounded-clean-ui-cards, glassmorphic-glow, clean-minimal-surfaces",
      "graphicAccents": "e.g. curved-blue-lines, circular-halo-glow, subtle-geometric-grid"
    },
    "motionLanguage": {
      "character": "e.g. smooth-fluid-polished, snappy-kinetic, gentle-floating",
      "supportedPrimitives": ["fade", "scale", "slide", "staggered-reveal", "floating-object", "curved-accent-motion"]
    },
    "transitions": {
      "character": "e.g. smooth-and-minimal, seamless-motion, dynamic-dissolve",
      "preferredPatterns": ["cross_dissolve", "fade", "scale-transition"]
    },
    "ending": {
      "character": "e.g. minimal-brand-card, clean-centered-outro",
      "whitespace": "generous" | "balanced"
    }
  },
  "sceneRhythm": [
    {
      "normalizedStart": 0.0,
      "normalizedEnd": 0.25,
      "role": "product-hook",
      "visualDensity": "low",
      "motionIntensity": "medium"
    }
  ],
  "confidence": 0.92
}

Return ONLY the raw JSON object. Do NOT wrap in markdown or include conversational text.`;

    const userMessageText = `Please analyze the visual style and design language of this reference video contact sheet.
${durationInfo}
${aspectInfo}`.trim();

    let rawContent = '';
    try {
      const response = await client.chat.completions.create({
        model: this.model,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${systemInstruction}\n\n${userMessageText}`,
              },
              {
                type: 'image_url',
                image_url: {
                  url: validatedImage.dataUri,
                },
              },
            ],
          },
        ],
        temperature: 0.15,
        max_tokens: 1400,
      });

      rawContent = response.choices?.[0]?.message?.content || '';
    } catch (apiErr: any) {
      const msg = apiErr?.message || 'DeepInfra Vision API request failed';
      const sanitized = msg.replace(/(Bearer\s+)[A-Za-z0-9_-]+/gi, '$1[REDACTED]');
      console.error(`[DeepInfraVisionProvider] Reference Video Style Analysis failed (${this.model}):`, sanitized);
      throw new Error(`خطأ في خدمة تحليل الأسلوب البصري (${this.model}): ${sanitized}`);
    }

    if (!rawContent || rawContent.trim() === '') {
      throw new Error('أعاد نموذج الرؤية الذكية استجابة فارغة لتحليل الفيديو المرجعي.');
    }

    // Extract JSON and sanitize
    let cleaned = rawContent.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/i, '').replace(/\s*```$/, '');
    }

    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error(`Vision model output was not valid JSON for style profile: ${cleaned.slice(0, 100)}...`);
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch (parseErr: any) {
      throw new Error(`Failed to parse style profile JSON: ${parseErr.message}`);
    }

    parsed.referenceMetadata = {
      durationSeconds: params.durationSeconds,
      aspectRatio: params.aspectRatio,
      filename: params.filename,
    };

    return validateAndSanitizeStyleProfile(parsed);
  }
}

