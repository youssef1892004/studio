import OpenAI from 'openai';
import crypto from 'crypto';
import { PreGenAssetRole } from '../../ai/director/SceneDirectorService';
import { ReferenceVideoStyleProfile, validateAndSanitizeStyleProfile } from '../../../lib/director/reference-style-types';
import { AssetVisionCategory, AssetVisionDetectedRole } from '../../../lib/types';

export const DEEPINFRA_GEMMA_VISION_MODEL = 'google/gemma-4-31B-it';
export const DEEPINFRA_BASE_URL = 'https://api.deepinfra.com/v1/openai';

export const VALID_VISION_CATEGORIES: readonly AssetVisionCategory[] = [
  'company_logo',
  'brand_symbol',
  'product_image',
  'product_packaging',
  'company_identity',
  'app_screenshot',
  'website_screenshot',
  'person',
  'location',
  'architecture',
  'technology',
  'business_visual',
  'illustration',
  'icon',
  'infographic',
  'chart',
  'document',
  'background_image',
  'generic_reference',
  'other',
] as const;

export interface VisionComposition {
  readonly framing?: 'close-up' | 'medium' | 'wide' | 'overhead' | 'flat-lay' | string;
  readonly subjectPlacement?: 'center' | 'left' | 'right' | 'top' | 'bottom' | string;
  readonly orientation?: 'landscape' | 'portrait' | 'square';
  readonly backgroundType?: 'transparent' | 'solid' | 'gradient' | 'scene' | 'ui' | string;
}

export interface VisionCandidateRubricInput {
  imageUrl: string;
  coreSubjectAction: string;
  framingAngle?: string;
  synthesizableFx?: string[];
  optionalAesthetics?: string;
  brandContext?: string;
  forbiddenTerms?: string[];
}

export interface VisionCandidateRubricResult {
  approved: boolean;
  relevant: boolean;
  confidence: number;
  scores: {
    subjectRelevance: number;           // 0..10
    actionRelevance: number;            // 0..10
    framingAngleMatch: number;          // 0..10
    compositionFit: number;             // 0..10
    cleanlinessNoTextWatermark: number; // 0..10
    moodSuitability: number;            // 0..10
  };
  hasBakedInText: boolean;
  detectedText: string[];
  hardBlockers: string[];
  reason: string;
}

function clampRubricScore(raw: unknown, fallback = 0): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Number(Math.max(0, Math.min(10, num)).toFixed(2));
}

/**
 * Pure deterministic server-side rubric evaluator so approval thresholds are never
 * left to LLM boolean drift. Enforces:
 *   subjectRelevance >= 6 && actionRelevance >= 5 && framingAngleMatch >= 5 &&
 *   cleanlinessNoTextWatermark >= 7 && !hasBakedInText && hardBlockers.length === 0.
 */
export function evaluateVisionRubricDecision(
  raw: Partial<VisionCandidateRubricResult>
): VisionCandidateRubricResult {
  const rawScores = (raw?.scores || {}) as Partial<VisionCandidateRubricResult['scores']>;
  const scores = {
    subjectRelevance: clampRubricScore(rawScores.subjectRelevance, 0),
    actionRelevance: clampRubricScore(rawScores.actionRelevance, 0),
    framingAngleMatch: clampRubricScore(rawScores.framingAngleMatch, 0),
    compositionFit: clampRubricScore(rawScores.compositionFit, 5),
    cleanlinessNoTextWatermark: clampRubricScore(rawScores.cleanlinessNoTextWatermark, 0),
    moodSuitability: clampRubricScore(rawScores.moodSuitability, 5),
  };

  const hasBakedInText = Boolean(raw?.hasBakedInText);
  const detectedText = Array.isArray(raw?.detectedText)
    ? raw.detectedText.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : [];
  const hardBlockers = Array.isArray(raw?.hardBlockers)
    ? Array.from(new Set(raw.hardBlockers.map((b) => String(b).trim()).filter(Boolean)))
    : [];

  const approved =
    scores.subjectRelevance >= 6 &&
    scores.actionRelevance >= 5 &&
    scores.framingAngleMatch >= 5 &&
    scores.cleanlinessNoTextWatermark >= 7 &&
    !hasBakedInText &&
    hardBlockers.length === 0;

  const rawConf =
    typeof raw?.confidence === 'number' && Number.isFinite(raw.confidence)
      ? raw.confidence
      : (scores.subjectRelevance * 0.35 +
          scores.actionRelevance * 0.2 +
          scores.framingAngleMatch * 0.2 +
          scores.cleanlinessNoTextWatermark * 0.25) /
        10;
  const confidence = Number(Math.max(0, Math.min(1, rawConf)).toFixed(3));

  const fallbackReasons: string[] = [];
  if (!approved) {
    if (hardBlockers.length > 0) fallbackReasons.push(`hard blockers: ${hardBlockers.join(', ')}`);
    if (hasBakedInText) fallbackReasons.push('baked-in text or watermark detected');
    if (scores.subjectRelevance < 6) fallbackReasons.push(`low subjectRelevance (${scores.subjectRelevance}/10)`);
    if (scores.actionRelevance < 5) fallbackReasons.push(`low actionRelevance (${scores.actionRelevance}/10)`);
    if (scores.framingAngleMatch < 5) fallbackReasons.push(`low framingAngleMatch (${scores.framingAngleMatch}/10)`);
    if (scores.cleanlinessNoTextWatermark < 7) {
      fallbackReasons.push(`low cleanliness (${scores.cleanlinessNoTextWatermark}/10)`);
    }
  }

  const reason =
    (typeof raw?.reason === 'string' && raw.reason.trim()) ||
    (approved
      ? 'Candidate passed calibrated 6-axis visual rubric.'
      : `Candidate rejected: ${fallbackReasons.join('; ') || 'did not meet rubric thresholds'}.`);

  return {
    approved,
    relevant: approved,
    confidence,
    scores,
    hasBakedInText,
    detectedText,
    hardBlockers,
    reason,
  };
}

export interface VisionDetectedRegion {
  readonly label: string;
  readonly kind: 'ui_panel' | 'chart' | 'headline' | 'button' | 'subject' | 'logo' | 'product' | 'code_editor' | 'other' | string;
  readonly x: number;      // 0..100 (% from left)
  readonly y: number;      // 0..100 (% from top)
  readonly width: number;  // 1..100 (% width)
  readonly height: number; // 1..100 (% height)
  readonly text?: string;
  readonly priority?: 'primary' | 'secondary' | 'detail';
}

export interface VisionFocusBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface VisionAnalysisResult {
  readonly description: string;
  readonly detectedRole: PreGenAssetRole;
  readonly canonicalRole: AssetVisionDetectedRole;
  readonly categories: AssetVisionCategory[];
  readonly semanticTags: string[];
  readonly confidence: number;
  readonly objects: string[];
  readonly purpose: string;
  readonly visibleText?: string[];
  readonly extractedText?: string;
  readonly textLanguage?: string;
  readonly brandName?: string;
  readonly isLogoCandidate?: boolean;
  readonly composition: VisionComposition;
  readonly regions?: VisionDetectedRegion[];
  readonly primaryRegion?: VisionFocusBox;
  readonly readability?: 'crisp' | 'medium' | 'dense_small';
  readonly suggestedFocusRegion?: VisionFocusBox;
  readonly dominantColors: string[];
  readonly style?: 'photographic' | 'illustration' | 'ui' | 'graphic' | '3d_render' | string;
  readonly suggestedPlacement: 'background' | 'foreground' | 'overlay' | 'scene_specific';
  readonly suggestedStage?: string;
  readonly suggestedUsageRationale: string;
  readonly qualityIssues?: string[];
  readonly contentHash: string;
  readonly imageWidth?: number;
  readonly imageHeight?: number;
  readonly aspectRatio?: string;
  readonly hasTransparency?: boolean;
  readonly analyzedAt: string;
  readonly modelUsed: string;
  readonly modelVersion: string;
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

export interface BinaryImageMetadata {
  readonly contentHash: string;
  readonly width?: number;
  readonly height?: number;
  readonly aspectRatio?: string;
  readonly orientation?: 'landscape' | 'portrait' | 'square';
  readonly hasTransparency: boolean;
}

/**
 * Deterministically inspects binary headers of PNG, JPEG, WebP, and GIF buffers
 * to extract SHA-256 contentHash, dimensions, aspect ratio, orientation, and alpha transparency.
 */
export function inspectImageBinaryMetadata(
  buffer: Buffer,
  mimeType: ValidatedImageData['mimeType']
): BinaryImageMetadata {
  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
  let width: number | undefined;
  let height: number | undefined;
  let hasTransparency = false;

  try {
    if (mimeType === 'image/png' && buffer.length >= 29) {
      width = buffer.readUInt32BE(16);
      height = buffer.readUInt32BE(20);
      const colorType = buffer[25];
      // Color type 4 (grayscale + alpha) or 6 (RGBA) has alpha channel
      if (colorType === 4 || colorType === 6) {
        hasTransparency = true;
      } else {
        // Also check for tRNS chunk in indexed/RGB PNGs
        const asciiSample = buffer.slice(0, Math.min(buffer.length, 4096)).toString('ascii');
        if (asciiSample.includes('tRNS')) {
          hasTransparency = true;
        }
      }
    } else if (mimeType === 'image/gif' && buffer.length >= 10) {
      width = buffer.readUInt16LE(6);
      height = buffer.readUInt16LE(8);
    } else if (mimeType === 'image/webp' && buffer.length >= 30) {
      const chunkHeader = buffer.slice(12, 16).toString('ascii');
      if (chunkHeader === 'VP8X' && buffer.length >= 30) {
        const flags = buffer[20];
        hasTransparency = (flags & 0x10) !== 0;
        width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
        height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
      } else if (chunkHeader === 'VP8L' && buffer.length >= 25) {
        const b0 = buffer[21];
        const b1 = buffer[22];
        const b2 = buffer[23];
        const b3 = buffer[24];
        width = 1 + (((b1 & 0x3F) << 8) | b0);
        height = 1 + (((b3 & 0x0F) << 10) | (b2 << 2) | ((b1 & 0xC0) >> 6));
        hasTransparency = (b3 & 0x10) !== 0;
      } else if (chunkHeader === 'VP8 ' && buffer.length >= 30) {
        width = buffer.readUInt16LE(26) & 0x3FFF;
        height = buffer.readUInt16LE(28) & 0x3FFF;
      }
    } else if (mimeType === 'image/jpeg' && buffer.length > 4) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xFF) {
          offset++;
          continue;
        }
        const marker = buffer[offset + 1];
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        if (
          (marker >= 0xC0 && marker <= 0xC3) ||
          (marker >= 0xC5 && marker <= 0xC7) ||
          (marker >= 0xC9 && marker <= 0xCB) ||
          (marker >= 0xCD && marker <= 0xCF)
        ) {
          height = buffer.readUInt16BE(offset + 5);
          width = buffer.readUInt16BE(offset + 7);
          break;
        }
        if (marker === 0xD9 || marker === 0xDA) break;
        const segLen = buffer.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // Non-fatal header parse fallback
  }

  let aspectRatio: string | undefined;
  let orientation: 'landscape' | 'portrait' | 'square' | undefined;
  if (width && height && width > 0 && height > 0) {
    const ratio = width / height;
    if (Math.abs(ratio - 1) <= 0.08) {
      orientation = 'square';
      aspectRatio = '1:1';
    } else if (ratio > 1) {
      orientation = 'landscape';
      aspectRatio = Math.abs(ratio - 16 / 9) < 0.15 ? '16:9' : Math.abs(ratio - 4 / 3) < 0.12 ? '4:3' : `${width}:${height}`;
    } else {
      orientation = 'portrait';
      aspectRatio = Math.abs(ratio - 9 / 16) < 0.15 ? '9:16' : Math.abs(ratio - 4 / 5) < 0.12 ? '4:5' : `${width}:${height}`;
    }
  }

  return {
    contentHash,
    width,
    height,
    aspectRatio,
    orientation,
    hasTransparency,
  };
}

export class DeepInfraVisionProvider {
  public readonly model = DEEPINFRA_GEMMA_VISION_MODEL;
  private client: OpenAI | null = null;
  private usageStats = {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };

  public getUsageStats(): {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } {
    return { ...this.usageStats };
  }

  public resetUsageStats(): void {
    this.usageStats = { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }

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
        timeout: 65000,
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
    const binaryMeta = inspectImageBinaryMetadata(validatedImage.buffer, validatedImage.mimeType);
    console.log(
      `[DeepInfraVisionProvider] Image prepared successfully: mime=${validatedImage.mimeType}, size=${(validatedImage.buffer.length / 1024).toFixed(1)}KB, dims=${binaryMeta.width || '?'}x${binaryMeta.height || '?'}, alpha=${binaryMeta.hasTransparency}`
    );

    const assetNameContext = params.assetName ? `Asset filename or label: "${params.assetName}".` : '';
    const userRoleContext = params.userRole ? `User suggested role: "${params.userRole}".` : '';
    const binaryContext = `Image technical metadata: format=${validatedImage.mimeType}, dimensions=${binaryMeta.width ? `${binaryMeta.width}x${binaryMeta.height}` : 'unknown'}, orientation=${binaryMeta.orientation || 'unknown'}, hasAlphaTransparency=${binaryMeta.hasTransparency}.`;
    const scriptContext = params.scriptContext ? `Project Video Script / Creative Brief:\n"""\n${params.scriptContext.slice(0, 800)}\n"""` : '';

    const systemInstruction = `You are an expert video director, OCR analyst, and brand asset intelligence engine for Muejam Studio.
Your task is to analyze the provided image with high accuracy and return ONLY a valid JSON object matching the requested schema.

Analysis Guidelines:
1. "description": 1-2 concise, accurate sentences (in Arabic or bilingual if brand names are English) describing the main subject, visible objects, visual style, background type, and composition.
2. "categories": Array of 1-4 applicable classification tags from ONLY this exact list:
   ["company_logo", "brand_symbol", "product_image", "product_packaging", "company_identity", "app_screenshot", "website_screenshot", "person", "location", "architecture", "technology", "business_visual", "illustration", "icon", "infographic", "chart", "document", "background_image", "generic_reference", "other"]
3. "canonicalRole": Exactly one primary role from ["logo", "brand", "product", "screenshot", "person", "background", "broll", "illustration", "icon", "other"].
4. "detectedRole": Exactly one legacy-compatible role from ["logo", "product_image", "main_footage", "supporting_visual", "ui_screenshot"]:
   - "logo": ONLY an isolated company logo, brand mark, emblem, or standalone wordmark file (typically centered on a transparent or solid clean backdrop with no application interface, no browser chrome, no multi-panel UI, and no dashboard controls). CRITICAL RULE: If an image is a software screenshot, website page, studio interface, timeline editor, or dashboard that happens to display a company logo in its header/corner/hero, you MUST classify it as "ui_screenshot" (canonicalRole: "screenshot"), NEVER as "logo".
   - "product_image": Physical or digital product hero visual, marketing feature card, device mockup, packaging, or hardware/software product showcase in focus.
   - "ui_screenshot": Mobile app screen, website interface, video editor studio workspace, software dashboard, or UI capture.
   - "main_footage": People, locations, architecture, real-world photography, or primary scene visuals.
   - "supporting_visual": Illustrations, icons, charts, infographics, abstract backgrounds, or decorative graphics.
5. "semanticTags": Array of 3-8 specific semantic keywords describing what is in the image (in both Arabic and English when helpful, e.g. ["شعار شركة", "cloud computing", "لوحة تحكم"]).
6. "confidence": Number between 0.0 and 1.0 representing your certainty in the role and classification.
7. "objects": Array of 2-5 prominent visible objects or entities.
8. "purpose": Why a video director would use this asset in a scene.
9. "visibleText": Array of exact legible words, titles, brand names, or labels read from the image (OCR). Empty array [] if no readable text exists. NEVER invent text that is not visibly present.
10. "extractedText": A single string joining all readable visible text in reading order, or "" if none.
11. "textLanguage": Detected language of the visible text ("ar" | "en" | "mixed" | "none").
12. "brandName": Specific company, organization, or product brand name if visibly identifiable from the wordmark, logo, or UI (e.g. "Acme Cloud", "Figma"), or null if none is identifiable. NEVER guess or assume a brand name that is not visibly written in the image.
13. "isLogoCandidate": Boolean (true ONLY if this image is genuinely a company logo, brand mark, or official wordmark; false for ordinary icons, screenshots, or photos).
14. "composition": Object with:
    - "framing": "close-up" | "medium" | "wide" | "overhead" | "flat-lay"
    - "subjectPlacement": "center" | "left" | "right" | "top" | "bottom"
    - "backgroundType": "transparent" | "solid" | "gradient" | "scene" | "ui"
15. "regions": Array of up to 5 bounding boxes of key visible regions (percentages 0..100 relative to full image):
    [{"label": "...", "kind": "ui_panel|chart|headline|button|subject|logo|product|other", "x": 10, "y": 15, "width": 55, "height": 40, "text": "visible text if any", "priority": "primary|secondary|detail"}].
16. "primaryRegion": Bounding box {"x": 0..95, "y": 0..95, "width": 5..100, "height": 5..100} enclosing the single highest-value subject or UI region.
17. "readability": "crisp" | "medium" | "dense_small" (use "dense_small" if UI labels are small/busy and need zooming/cropping for vertical or mobile viewing).
18. "suggestedFocusRegion": Bounding box {"x": ..., "y": ..., "width": ..., "height": ...} recommended for tight cropping so the key UI panel or subject fills at least half the frame cleanly.
19. "dominantColors": Array of 2-4 dominant hex color codes or color names (e.g. ["#0B132B", "#00B4D8", "#FFFFFF"]).
20. "style": "photographic" | "illustration" | "ui" | "graphic" | "3d_render"
21. "suggestedPlacement": "background" | "foreground" | "overlay" | "scene_specific"
22. "suggestedStage": One of ["hook", "setup", "core_explanation", "solution", "proof", "climax", "cta", "any"]
23. "suggestedUsageRationale": 1 clear sentence in Arabic recommending which scene or moment in the video should use this asset.
24. "qualityIssues": Array of any legibility or quality problems, or [] if clean.

Output Format:
Return ONLY the raw JSON object. Do NOT wrap in markdown or include conversational text.`;

    const userMessageText = `Please analyze this project image asset accurately.
${assetNameContext}
${userRoleContext}
${binaryContext}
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
        max_tokens: 1400,
      });

      const usage = response.usage;
      this.usageStats.calls += 1;
      if (usage) {
        const pTok = Number(usage.prompt_tokens) || 0;
        const cTok = Number(usage.completion_tokens) || 0;
        const tTok = Number(usage.total_tokens) || pTok + cTok;
        this.usageStats.promptTokens += pTok;
        this.usageStats.completionTokens += cTok;
        this.usageStats.totalTokens += tTok;
      }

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

    return this.parseAndValidateResponse(rawContent, binaryMeta, params.userRole);
  }

  /**
   * Robust JSON extractor and validator for LLM response
   */
  private parseAndValidateResponse(
    raw: string,
    binaryMeta: BinaryImageMetadata,
    fallbackRole?: PreGenAssetRole
  ): VisionAnalysisResult {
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
    let detectedRole: PreGenAssetRole = validRoles.includes(parsed.detectedRole)
      ? parsed.detectedRole
      : (fallbackRole && validRoles.includes(fallbackRole) ? fallbackRole : 'supporting_visual');

    const rawCategories: AssetVisionCategory[] = Array.isArray(parsed.categories)
      ? parsed.categories
          .map((c: any) => String(c).trim().toLowerCase() as AssetVisionCategory)
          .filter((c: AssetVisionCategory) => VALID_VISION_CATEGORIES.includes(c))
      : [];

    // Guard against false logo classification when model says isLogoCandidate === false or when image is actually a UI screenshot / product image containing a logo
    const textEvidence = [
      typeof parsed.description === 'string' ? parsed.description : '',
      typeof parsed.purpose === 'string' ? parsed.purpose : '',
      ...(Array.isArray(parsed.semanticTags) ? parsed.semanticTags : []),
      ...(Array.isArray(parsed.objects) ? parsed.objects : []),
    ]
      .join(' ')
      .toLowerCase();

    const screenshotIndicators = [
      'واجهة',
      'لقطة شاشة',
      'لوحة تحكم',
      'تايم لاين',
      'شاشة',
      'نافذة',
      'متصفح',
      'محرر',
      'قائمة',
      'أزرار',
      'تطبيق',
      'موقع',
      'صفحة',
      'screenshot',
      'interface',
      'dashboard',
      'timeline',
      'workspace',
      'browser',
      'sidebar',
      'toolbar',
      'editor',
      'panel',
      'window',
      'ui ',
      'app screen',
    ];
    const isolatedLogoIndicators = [
      'شعار معزول',
      'خلفية شفافة',
      'شعار فقط',
      'isolated logo',
      'wordmark only',
      'brand mark on',
    ];

    const hasScreenshotEvidence =
      rawCategories.includes('app_screenshot') ||
      rawCategories.includes('website_screenshot') ||
      parsed.style === 'ui' ||
      parsed.composition?.backgroundType === 'ui' ||
      screenshotIndicators.some((kw) => textEvidence.includes(kw));

    const isWideOpaque =
      !binaryMeta.hasTransparency &&
      Boolean(binaryMeta.width && binaryMeta.height && binaryMeta.width >= 900 && binaryMeta.width / binaryMeta.height >= 1.35);

    const hasIsolatedLogoEvidence =
      binaryMeta.hasTransparency ||
      isolatedLogoIndicators.some((kw) => textEvidence.includes(kw)) ||
      (binaryMeta.orientation === 'square' && !hasScreenshotEvidence);

    let isLogoCandidate =
      typeof parsed.isLogoCandidate === 'boolean'
        ? parsed.isLogoCandidate
        : detectedRole === 'logo' || rawCategories.includes('company_logo') || rawCategories.includes('brand_symbol');

    if (detectedRole === 'logo' && (hasScreenshotEvidence || (isWideOpaque && !hasIsolatedLogoEvidence))) {
      detectedRole = 'ui_screenshot';
      isLogoCandidate = false;
    } else if (
      detectedRole === 'logo' &&
      !isLogoCandidate &&
      (rawCategories.includes('icon') || rawCategories.includes('app_screenshot') || rawCategories.includes('website_screenshot'))
    ) {
      detectedRole = rawCategories.includes('icon') ? 'supporting_visual' : 'ui_screenshot';
    } else if (
      detectedRole === 'supporting_visual' &&
      (rawCategories.includes('product_image') || rawCategories.includes('product_packaging'))
    ) {
      detectedRole = 'product_image';
    } else if (
      detectedRole === 'supporting_visual' &&
      hasScreenshotEvidence
    ) {
      detectedRole = 'ui_screenshot';
    }

    const validCanonicalRoles: AssetVisionDetectedRole[] = [
      'logo',
      'brand',
      'product',
      'screenshot',
      'person',
      'background',
      'broll',
      'illustration',
      'icon',
      'other',
    ];
    let canonicalRole: AssetVisionDetectedRole = validCanonicalRoles.includes(parsed.canonicalRole)
      ? parsed.canonicalRole
      : detectedRole === 'logo'
        ? 'logo'
        : detectedRole === 'product_image'
          ? 'product'
          : detectedRole === 'ui_screenshot'
            ? 'screenshot'
            : detectedRole === 'main_footage'
              ? 'broll'
              : 'other';

    if (detectedRole === 'logo') {
      canonicalRole = 'logo';
    }

    const categories: AssetVisionCategory[] =
      rawCategories.length > 0
        ? Array.from(new Set(rawCategories)).slice(0, 6)
        : [
            detectedRole === 'logo'
              ? 'company_logo'
              : detectedRole === 'product_image'
                ? 'product_image'
                : detectedRole === 'ui_screenshot'
                  ? 'app_screenshot'
                  : detectedRole === 'main_footage'
                    ? 'business_visual'
                    : 'generic_reference',
          ];

    const visibleText = Array.isArray(parsed.visibleText)
      ? parsed.visibleText.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 12)
      : undefined;

    const extractedTextRaw =
      typeof parsed.extractedText === 'string' && parsed.extractedText.trim()
        ? parsed.extractedText.trim()
        : visibleText && visibleText.length > 0
          ? visibleText.join(' | ')
          : undefined;

    const objects = Array.isArray(parsed.objects)
      ? parsed.objects.map((o: any) => String(o).trim()).filter(Boolean).slice(0, 6)
      : [];

    const rawTags = Array.isArray(parsed.semanticTags)
      ? parsed.semanticTags.map((t: any) => String(t).trim()).filter(Boolean)
      : [];
    const semanticTags = Array.from(new Set([...rawTags, ...objects, ...categories])).slice(0, 10);

    const validPlacements = ['background', 'foreground', 'overlay', 'scene_specific'] as const;
    const suggestedPlacement = validPlacements.includes(parsed.suggestedPlacement)
      ? parsed.suggestedPlacement
      : (detectedRole === 'logo' ? 'overlay' : (detectedRole === 'product_image' ? 'foreground' : 'scene_specific'));

    const analyzedAt = new Date().toISOString();

    const sanitizeBox = (rawBox: any): VisionFocusBox | undefined => {
      if (!rawBox || typeof rawBox !== 'object') return undefined;
      let xNum = Number(rawBox.x);
      let yNum = Number(rawBox.y);
      let wNum = Number(rawBox.width);
      let hNum = Number(rawBox.height);
      if (![xNum, yNum, wNum, hNum].every(Number.isFinite)) return undefined;
      const maxRaw = Math.max(xNum, yNum, wNum, hNum);
      if (maxRaw > 100 && maxRaw <= 1005) {
        xNum /= 10;
        yNum /= 10;
        wNum /= 10;
        hNum /= 10;
      }
      const x = Math.max(0, Math.min(95, xNum));
      const y = Math.max(0, Math.min(95, yNum));
      const width = Math.max(5, Math.min(100 - x, wNum));
      const height = Math.max(5, Math.min(100 - y, hNum));
      return {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        width: Number(width.toFixed(2)),
        height: Number(height.toFixed(2)),
      };
    };

    const parsedRegions: VisionDetectedRegion[] | undefined = Array.isArray(parsed.regions)
      ? parsed.regions
          .map((reg: any): VisionDetectedRegion | null => {
            const box = sanitizeBox(reg);
            if (!box) return null;
            return {
              label: typeof reg.label === 'string' && reg.label.trim() ? reg.label.trim() : 'region',
              kind: typeof reg.kind === 'string' && reg.kind.trim() ? reg.kind.trim() : 'other',
              ...box,
              ...(typeof reg.text === 'string' && reg.text.trim() ? { text: reg.text.trim() } : {}),
              ...(reg.priority === 'primary' || reg.priority === 'secondary' || reg.priority === 'detail'
                ? { priority: reg.priority }
                : {}),
            };
          })
          .filter((r: VisionDetectedRegion | null): r is VisionDetectedRegion => r !== null)
          .slice(0, 6)
      : undefined;

    const primaryRegion = sanitizeBox(parsed.primaryRegion) || (parsedRegions && parsedRegions[0]
      ? {
          x: parsedRegions[0].x,
          y: parsedRegions[0].y,
          width: parsedRegions[0].width,
          height: parsedRegions[0].height,
        }
      : undefined);

    const suggestedFocusRegion = sanitizeBox(parsed.suggestedFocusRegion) || primaryRegion;
    const readability =
      parsed.readability === 'crisp' || parsed.readability === 'medium' || parsed.readability === 'dense_small'
        ? parsed.readability
        : undefined;

    return {
      description: typeof parsed.description === 'string' && parsed.description.trim()
        ? parsed.description.trim()
        : 'صورة مرئية مرفوعة في مكتبة المشروع',
      detectedRole,
      canonicalRole,
      categories,
      semanticTags,
      confidence: typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.min(1.0, Math.max(0.1, parsed.confidence))
        : 0.85,
      objects,
      purpose: typeof parsed.purpose === 'string' ? parsed.purpose.trim() : 'عرض محتوى مرئي داعم للمشروع',
      visibleText,
      extractedText: extractedTextRaw,
      textLanguage: typeof parsed.textLanguage === 'string' ? parsed.textLanguage.trim() : undefined,
      brandName: typeof parsed.brandName === 'string' && parsed.brandName.trim() && parsed.brandName.trim().toLowerCase() !== 'null'
        ? parsed.brandName.trim()
        : undefined,
      isLogoCandidate,
      composition: {
        framing: typeof parsed.composition?.framing === 'string' ? parsed.composition.framing : 'medium',
        subjectPlacement: typeof parsed.composition?.subjectPlacement === 'string' ? parsed.composition.subjectPlacement : 'center',
        orientation: binaryMeta.orientation || (typeof parsed.composition?.orientation === 'string' ? parsed.composition.orientation : undefined),
        backgroundType: binaryMeta.hasTransparency
          ? 'transparent'
          : (typeof parsed.composition?.backgroundType === 'string' ? parsed.composition.backgroundType : undefined),
      },
      ...(parsedRegions && parsedRegions.length > 0 ? { regions: parsedRegions } : {}),
      ...(primaryRegion ? { primaryRegion } : {}),
      ...(readability ? { readability } : {}),
      ...(suggestedFocusRegion ? { suggestedFocusRegion } : {}),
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
      contentHash: binaryMeta.contentHash,
      imageWidth: binaryMeta.width,
      imageHeight: binaryMeta.height,
      aspectRatio: binaryMeta.aspectRatio,
      hasTransparency: binaryMeta.hasTransparency,
      analyzedAt,
      modelUsed: this.model,
      modelVersion: `${this.model}@v2.1`,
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

      const usage = response.usage;
      this.usageStats.calls += 1;
      if (usage) {
        const pTok = Number(usage.prompt_tokens) || 0;
        const cTok = Number(usage.completion_tokens) || 0;
        const tTok = Number(usage.total_tokens) || pTok + cTok;
        this.usageStats.promptTokens += pTok;
        this.usageStats.completionTokens += cTok;
        this.usageStats.totalTokens += tTok;
      }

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

  /**
   * Shared structured JSON Vision call over one or more validated Data URIs.
   */
  public async runStructuredVisionJson<T>(params: {
    imageDataUris: string[];
    prompt: string;
    maxTokens?: number;
    temperature?: number;
  }): Promise<T> {
    const client = this.getClient();
    const contentBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    > = [{ type: 'text', text: params.prompt }];

    for (const uri of params.imageDataUris) {
      if (!uri) continue;
      contentBlocks.push({
        type: 'image_url',
        image_url: { url: uri },
      });
    }

    let rawContent = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await client.chat.completions.create({
          model: this.model,
          messages: [{ role: 'user', content: contentBlocks }],
          temperature: params.temperature ?? 0.15,
          max_tokens: params.maxTokens ?? 1400,
        });
        const usage = response.usage;
        this.usageStats.calls += 1;
        if (usage) {
          const pTok = Number(usage.prompt_tokens) || 0;
          const cTok = Number(usage.completion_tokens) || 0;
          const tTok = Number(usage.total_tokens) || pTok + cTok;
          this.usageStats.promptTokens += pTok;
          this.usageStats.completionTokens += cTok;
          this.usageStats.totalTokens += tTok;
        }
        rawContent = response.choices?.[0]?.message?.content || '';
        break;
      } catch (apiErr: any) {
        const msg = apiErr?.message || 'DeepInfra Vision API request failed';
        const isTransient = /timed?\s*out|timeout|429|502|503|504|ECONNRESET|ETIMEDOUT/i.test(msg);
        if (attempt === 1 && isTransient) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        const sanitized = msg.replace(/(Bearer\s+)[A-Za-z0-9_-]+/gi, '$1[REDACTED]');
        throw new Error(`DeepInfra Vision error (${this.model}): ${sanitized}`);
      }
    }

    const cleaned = rawContent
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '');
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error(`Vision response was not valid JSON: ${cleaned.slice(0, 120)}`);
    }
    return JSON.parse(jsonMatch[0]) as T;
  }

  /**
   * Inspects a candidate stock/visual image using a calibrated 6-axis rubric with
   * explicit separation between core photographic subject/action and renderer-synthesizable FX.
   */
  public async auditCandidateVisualRubric(
    params: VisionCandidateRubricInput
  ): Promise<VisionCandidateRubricResult> {
    const validated = await this.prepareValidatedImage({ imageUrl: params.imageUrl });
    const forbidden = (params.forbiddenTerms || ['VIDEO MARKETING', 'SUBSCRIBE', 'TEMPLATE', 'MOCKUP', 'SAMPLE'])
      .slice(0, 10)
      .join(', ');
    const fxList = (params.synthesizableFx || []).filter(Boolean).join(', ') || 'None specified';

    const prompt = `You are a calibrated Visual Quality Rubric Evaluator for a commercial video production engine.
Inspect this candidate raw stock image/video thumbnail against ONLY the core photographic requirements below:
- Core Subject & Action (PRIMARY): ${params.coreSubjectAction}
- Framing & Camera Angle: ${params.framingAngle || 'Clean usable commercial framing'}
- Brand/Domain Context: ${params.brandContext || 'General commercial production'}
- Optional Aesthetics (soft mood score ONLY — NEVER fail a candidate solely for mood): ${params.optionalAesthetics || 'Adaptable lighting/color'}
- Compositor-Synthesizable FX (ADDED LATER BY RENDERER): ${fxList}
- Forbidden baked-in promo labels/watermarks: ${forbidden}

CRITICAL NON-REJECTION RULE FOR COMPOSITOR FX:
Do NOT reject or penalize valid photographic footage simply because compositor-synthesizable FX (${fxList} — e.g., golden ripples, glows, glowing seeds, light ribbons, particles, neon streaks, lens flares, light leaks) or onscreen typography/brand logos are NOT yet present in the raw photo/video! The video compositor adds those effects and typography on top.

HARD BLOCKERS (include exact codes in "hardBlockers" when observed):
- "watermark" (stock watermark or logo stamp)
- "baked_promo_text" (baked-in headline, promo banner, gibberish AI text, or forbidden label)
- "wrong_angle_back_of_device" (e.g., requested phone interaction / screen-facing shot but image only shows the back of a phone or wrong angle)
- "unrelated_subject" (completely different subject, e.g. clouds/ruins instead of requested person/object)
- "fake_hallucinated_ui" (garbled or illegible synthetic UI widgets)
- "empty_dark_void" (mostly blank black/dark void or empty gradient lacking any meaningful subject, texture, or scene environment)

Return ONLY compact JSON:
{
  "scores": {
    "subjectRelevance": number (0..10),
    "actionRelevance": number (0..10),
    "framingAngleMatch": number (0..10),
    "compositionFit": number (0..10),
    "cleanlinessNoTextWatermark": number (0..10),
    "moodSuitability": number (0..10)
  },
  "confidence": number (0.0..1.0),
  "hasBakedInText": boolean,
  "isEmptyVoid": boolean (true if the image is merely an empty dark/black void or uniform blank surface with no visual subject),
  "looksLikeFakeUi": boolean (true if it depicts garbled/hallucinated UI widgets instead of real scenery or photography),
  "detectedText": ["up to 5 visible words/phrases"],
  "hardBlockers": ["blocker_code_if_any"],
  "reason": "1 concise evidence-based sentence"
}`;

    const raw = await this.runStructuredVisionJson<
      Partial<VisionCandidateRubricResult> & { isEmptyVoid?: boolean; looksLikeFakeUi?: boolean }
    >({
      imageDataUris: [validated.dataUri],
      prompt,
      maxTokens: 600,
      temperature: 0.1,
    });
    const extraBlockers = [...(Array.isArray(raw.hardBlockers) ? raw.hardBlockers : [])];
    if (raw.isEmptyVoid && !extraBlockers.includes('empty_dark_void')) {
      extraBlockers.push('empty_dark_void');
    }
    if (raw.looksLikeFakeUi && !extraBlockers.includes('fake_hallucinated_ui')) {
      extraBlockers.push('fake_hallucinated_ui');
    }
    return evaluateVisionRubricDecision({ ...raw, hardBlockers: extraBlockers });
  }

  /**
   * Inspects a candidate stock/visual image to reject baked-in marketing text,
   * watermarks, empty dark voids, or visually irrelevant subjects before binding to a scene.
   */
  public async auditCandidateImageRelevance(params: {
    imageUrl: string;
    scenePurpose: string;
    brandContext?: string;
    forbiddenTerms?: string[];
  }): Promise<{
    relevant: boolean;
    confidence: number;
    hasBakedInText: boolean;
    isEmptyVoid?: boolean;
    looksLikeFakeUi?: boolean;
    detectedText: string[];
    reason: string;
  }> {
    const validated = await this.prepareValidatedImage({ imageUrl: params.imageUrl });
    const forbidden = (params.forbiddenTerms || ['VIDEO MARKETING', 'SUBSCRIBE', 'TEMPLATE', 'MOCKUP', 'SAMPLE'])
      .slice(0, 10)
      .join(', ');

    const prompt = `You are a strict Visual Quality Gate for a commercial video production engine.
Inspect this candidate visual for the following scene:
- Scene Purpose: ${params.scenePurpose}
- Brand/Product Context: ${params.brandContext || 'General commercial production'}
- Forbidden baked-in promo/off-topic labels: ${forbidden}

IMPORTANT BACKDROP PLATE RULE: If the Scene Purpose states this is a background/backdrop plate where brand logos, headlines, or taglines are composited separately on top by the video renderer, do NOT expect or require any logo, brand mark, or text inside the image itself — evaluate ONLY the physical environment, lighting, composition cleanliness, and absence of fake/hallucinated text or fake emblems.
EMPTY-VOID RULE: Reject any image that is just an empty black/obsidian void, blank flat wall, or sterile dark vignette with no concrete environment, architectural depth, or photographic subject.

Reject ANY image containing baked-in hallucinated gibberish, blurred/illegible placeholder text blocks, fake terminal/CLI commands, fake painted logos or typography on a text-free plate, fake UI widget overlays, empty dark voids, watermarks, or off-topic promotional banners.

Evaluate carefully and return ONLY compact JSON:
{
  "relevant": boolean (true ONLY if the image cleanly fits the scene purpose with concrete visual substance, zero watermarks, zero empty dark voids, zero blurred/hallucinated placeholder text, and zero intrusive baked-in text/fake-logo/UI overlays),
  "confidence": number (0.0 to 1.0),
  "hasBakedInText": boolean (true if ANY baked-in text, gibberish letters, blurred text blocks, fake painted brand text/emblem, CLI/terminal text, promo headlines, or watermarks appear inside the frame),
  "isEmptyVoid": boolean (true if the frame is an empty black/dark void or blank sterile surface with no meaningful photographic environment),
  "looksLikeFakeUi": boolean (true if the frame shows garbled/hallucinated AI UI widgets, buttons, or dashboard boxes),
  "detectedText": ["up to 5 visible words/phrases"],
  "reason": "1 concise sentence"
}`;

    const parsed = await this.runStructuredVisionJson<{
      relevant: boolean;
      confidence: number;
      hasBakedInText: boolean;
      isEmptyVoid?: boolean;
      looksLikeFakeUi?: boolean;
      detectedText: string[];
      reason: string;
    }>({
      imageDataUris: [validated.dataUri],
      prompt,
      maxTokens: 500,
      temperature: 0.1,
    });
    const isEmptyVoid = Boolean(parsed.isEmptyVoid);
    const looksLikeFakeUi = Boolean(parsed.looksLikeFakeUi);
    return {
      ...parsed,
      isEmptyVoid,
      looksLikeFakeUi,
      relevant: Boolean(parsed.relevant && !parsed.hasBakedInText && !isEmptyVoid && !looksLikeFakeUi),
    };
  }

  /**
   * Post-render visual storytelling audit over a labeled chronological contact sheet
   * extracted from the actual rendered MP4 frames using google/gemma-4-31B-it.
   */
  public async reviewRenderedStoryboardFrames(params: {
    contactSheetDataUri: string;
    scenesSpec: Array<{
      sceneNumber: number;
      sceneId: string;
      visualConcept: string;
      headlineText?: string;
      spokenScript?: string;
      hasBrandLogo?: boolean;
      timestampSec?: number;
      mustReadElement?: string;
    }>;
    brandName?: string;
    targetDurationSec?: number;
  }): Promise<{
    overallPassed: boolean;
    openingHookStrength: 'weak' | 'adequate' | 'strong';
    closingRevealStrength: 'weak' | 'adequate' | 'strong';
    overallVisualContinuity: string;
    summary: string;
    sceneReviews: Array<{
      sceneNumber: number;
      sceneId: string;
      passed: boolean;
      visualQualityScore: number;
      blackOrEmptyFrame: boolean;
      clippedOrOverlappingText: boolean;
      logoIssue: 'none' | 'cropped' | 'distorted' | 'duplicated' | 'missing';
      irrelevantOrPollutedVisual: boolean;
      repetitiveMotifWithPreviousScene: boolean;
      narrativeMismatch: boolean;
      legibility?: {
        mustReadElement?: string;
        legible: boolean;
        subjectPercentOfHeight: number;
      };
      reframe?: {
        focusRegion: { x: number; y: number; width: number; height: number };
        suggestedMove?: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
      };
      defectSummary: string;
      recommendedAction:
        | 'none'
        | 'adjust_layout_typography'
        | 'fix_logo_integration'
        | 'reframe_shot'
        | 'regenerate_scene_visual'
        | 'revise_scene_plan';
    }>;
  }> {
    const validated = await this.prepareValidatedImage({ imageData: params.contactSheetDataUri });
    const sceneTable = params.scenesSpec
      .map(
        (s) =>
          `Scene ${s.sceneNumber} (${s.sceneId}) at ${s.timestampSec === undefined ? 'unknown' : `${s.timestampSec.toFixed(2)}s`}: concept="${s.visualConcept}" | headline="${s.headlineText || ''}" | mustReadElement="${s.mustReadElement || ''}" | VO="${(s.spokenScript || '').slice(0, 120)}" | expectsBrandLogo=${Boolean(s.hasBrandLogo)}`
      )
      .join('\n');

    const prompt = `You are an uncompromising Post-Render Executive Creative Director inspecting the ACTUAL rendered video contact sheet (ordered left-to-right, top-to-bottom across ${params.scenesSpec.length} scenes, target duration ${params.targetDurationSec ?? 30}s, brand "${params.brandName || 'Brand'}").

EXPECTED SCENES:
${sceneTable}

Audit EVERY frame thoroughly against the rendered image evidence:
- Fail any scene showing cropped/cut-off words at the frame edge, overlapping elements, distorted/cropped/duplicated logo, missing expected brand logo on the closing reveal, black/empty frames, irrelevant stock/promo screenshots, blurred placeholder boxes or AI hallucinated gibberish text inside the background visual, repetitive dark wireframe grids/cubes across scenes, or generic dark boilerplate cards dominating the visual.
- LEGIBILITY & REFRAME TEST: For product/UI screenshots or key focal elements ("mustReadElement"), estimate "subjectPercentOfHeight" (0..100). If a UI panel or focal element is tiny, distant, uncropped, or illegible at phone size ("legible": false or "subjectPercentOfHeight" < 40), fail the scene, set "recommendedAction": "reframe_shot", and provide a tight "reframe": { "focusRegion": { "x": 0..90, "y": 0..90, "width": 10..100, "height": 10..100 }, "suggestedMove": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold" }.
- IMPORTANT ACTION RULE: Whenever a scene has baked-in gibberish/placeholder text, blurred AI-generated UI/text artifacts, black/empty frames, or irrelevant background visuals, you MUST set "irrelevantOrPollutedVisual": true and "recommendedAction": "regenerate_scene_visual" (NEVER "adjust_layout_typography", because overlays cannot fix a defective background image).
- Return ONLY valid JSON:
{
  "overallPassed": boolean,
  "openingHookStrength": "weak" | "adequate" | "strong",
  "closingRevealStrength": "weak" | "adequate" | "strong",
  "overallVisualContinuity": "1-2 sentences",
  "summary": "2-3 sentences factual assessment of strengths and concrete frame defects",
  "sceneReviews": [
    {
      "sceneNumber": number,
      "sceneId": "string",
      "passed": boolean,
      "visualQualityScore": number (1-10 integer),
      "blackOrEmptyFrame": boolean,
      "clippedOrOverlappingText": boolean,
      "logoIssue": "none" | "cropped" | "distorted" | "duplicated" | "missing",
      "irrelevantOrPollutedVisual": boolean,
      "repetitiveMotifWithPreviousScene": boolean,
      "narrativeMismatch": boolean,
      "legibility": {
        "mustReadElement": "string",
        "legible": boolean,
        "subjectPercentOfHeight": number (0..100)
      },
      "reframe": {
        "focusRegion": { "x": number, "y": number, "width": number, "height": number },
        "suggestedMove": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold"
      },
      "defectSummary": "concise evidence-based observation",
      "recommendedAction": "none" | "adjust_layout_typography" | "fix_logo_integration" | "reframe_shot" | "regenerate_scene_visual" | "revise_scene_plan"
    }
  ]
}`;

    return this.runStructuredVisionJson({
      imageDataUris: [validated.dataUri],
      prompt,
      maxTokens: 2000,
      temperature: 0.1,
    });
  }
}

