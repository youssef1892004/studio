import OpenAI from 'openai';
import { PreGenAssetRole } from '../../ai/director/SceneDirectorService';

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

export interface AnalyzeImageParams {
  imageUrl: string;
  assetName?: string;
  userRole?: PreGenAssetRole;
  scriptContext?: string;
  aspectRatio?: string;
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
   * Prepares the image URL for the vision model:
   * Downloads remote HTTP images on server and converts them to base64 data URLs
   * so DeepInfra does not need to perform outbound network requests against internal or S3 buckets.
   */
  private async prepareImageUrl(url: string): Promise<string> {
    const trimmed = (url || '').trim();
    if (!trimmed) throw new Error('Image URL is empty.');

    // Already a data URI
    if (trimmed.startsWith('data:image/')) {
      return trimmed;
    }

    // Attempt to download on server and convert to base64 Data URL for zero network dependency
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        const res = await fetch(trimmed, { signal: controller.signal });
        clearTimeout(timeout);

        if (res.ok) {
          const contentType = res.headers.get('content-type') || 'image/jpeg';
          const buffer = Buffer.from(await res.arrayBuffer());
          // Limit base64 inline size to ~10MB
          if (buffer.length <= 10 * 1024 * 1024) {
            const base64 = buffer.toString('base64');
            return `data:${contentType};base64,${base64}`;
          }
        }
      } catch (fetchErr) {
        console.warn('[DeepInfraVisionProvider] Server download failed, passing original URL directly:', fetchErr);
      }
    }

    return trimmed;
  }

  /**
   * Analyzes an uploaded brand asset image using google/gemma-4-31B-it
   * and returns structured, validated metadata for the AI Director.
   */
  public async analyzeImage(params: AnalyzeImageParams): Promise<VisionAnalysisResult> {
    const client = this.getClient();
    const effectiveImageUrl = await this.prepareImageUrl(params.imageUrl);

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
                  url: effectiveImageUrl,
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
      const sanitized = msg.replace(/(Bearer\s+)[A-Za-z0-9_-]+/gi, '$1[REDACTED]');
      throw new Error(`DeepInfra Gemma Vision Error (${this.model}): ${sanitized}`);
    }

    if (!rawContent || rawContent.trim() === '') {
      throw new Error('DeepInfra Gemma Vision returned an empty analysis payload.');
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
}
