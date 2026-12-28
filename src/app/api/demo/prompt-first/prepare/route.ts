import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import { calculateVisionCostUsd } from '@/lib/creation-chat/cost-accounting';
import {
  computeScriptWordBudgetForLength,
  detectBriefLanguageAndTone,
  roundPromptFirstUsd,
  type PromptFirstScreenshotVisionSummary,
  type PromptFirstTargetLengthSec,
} from '@/lib/voice-led-demo/prompt-first';
import {
  buildPromptFirstScriptMessages,
  generatePromptFirstScriptWithRetry,
} from '@/server/voice-led-demo/prompt-first-script';
import { resolveProductProfile } from '@/lib/voice-led-demo/products';
import { discoverAndRankArabicVoicesForDemo } from '@/server/voice-led-demo/prompt-first-voices';
import type { DetectedRegionBounds, MediaCropRect } from '@/lib/composition/media-crop';

export const runtime = 'nodejs';
export const maxDuration = 90;

interface IncomingScreenshotInput {
  id: string;
  name: string;
  imageData?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  fallbackRegions?: DetectedRegionBounds[];
  fallbackFocusRegion?: MediaCropRect;
}

const LOGO_OR_ENDCARD_NAME_RE =
  /(^|[\s._-])(logo|brand[-_]?mark|wordmark|app[-_]?icon|favicon|end[-_]?card|outro|closing[-_]?card|شعار)([\s._-]|$)/i;

function normalizeTargetLength(raw: unknown): PromptFirstTargetLengthSec {
  const n = Number(raw);
  if (n <= 18) return 15;
  if (n <= 37) return 30;
  if (n <= 52) return 45;
  return 60;
}

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const brief = typeof body?.brief === 'string' ? body.brief.trim() : '';
    const targetDurationSec = normalizeTargetLength(body?.targetDurationSec);
    const aspectRatio =
      body?.aspectRatio === '16:9' || body?.aspectRatio === '1:1' ? body.aspectRatio : '9:16';
    const rawScreenshots: IncomingScreenshotInput[] = Array.isArray(body?.screenshots)
      ? body.screenshots.slice(0, 12)
      : [];

    const withImageDataCount = rawScreenshots.filter(
      (s) => typeof s?.imageData === 'string' && s.imageData.trim().length > 0
    ).length;
    console.log('[prompt-first/prepare] Received attachments:', {
      total: rawScreenshots.length,
      withImageData: withImageDataCount,
      withoutImageData: rawScreenshots.length - withImageDataCount,
      targetDurationSec,
      aspectRatio,
      shots: rawScreenshots.map((s) => ({
        id: s.id,
        name: s.name,
        hasImageData: Boolean(s.imageData?.trim()),
        imageDataLen: s.imageData?.length || 0,
        naturalWidth: s.naturalWidth,
        naturalHeight: s.naturalHeight,
      })),
    });

    if (!brief) {
      return NextResponse.json(
        { success: false, error: 'Creative brief text is required.' },
        { status: 400 }
      );
    }

    const heuristic = detectBriefLanguageAndTone(brief);

    // 1. Inspect every uploaded screenshot with DeepInfra Vision (OCR + UI regions + objects)
    const hasVisionKey = Boolean(process.env.DEEPINFRA_API_KEY?.trim());
    const vision = hasVisionKey ? new DeepInfraVisionProvider() : null;
    const analyses: PromptFirstScreenshotVisionSummary[] = [];

    // Process up to 2 screenshots concurrently
    for (let i = 0; i < rawScreenshots.length; i += 2) {
      const batch = rawScreenshots.slice(i, i + 2);
      const batchResults = await Promise.all(
        batch.map(async (shot): Promise<PromptFirstScreenshotVisionSummary> => {
          if (!vision || !shot.imageData) {
            const isFilenameLogo = LOGO_OR_ENDCARD_NAME_RE.test(shot.name || '');
            return {
              shotId: shot.id,
              assetName: shot.name,
              regionSource: 'deterministic',
              visionReason: hasVisionKey
                ? 'No image payload sent; deterministic region detector active'
                : 'DEEPINFRA_API_KEY not configured; deterministic detector active',
              description: `Uploaded screenshot "${shot.name}" (${shot.naturalWidth || '?'}x${shot.naturalHeight || '?'})`,
              extractedText: '',
              visibleText: [],
              objects: [],
              detectedRegions: shot.fallbackRegions || [],
              suggestedFocusRegion: shot.fallbackFocusRegion,
              ...(isFilenameLogo
                ? {
                    detectedRole: 'logo',
                    canonicalRole: 'logo',
                    isLogoCandidate: true,
                    isEndCardAsset: true,
                  }
                : {}),
            };
          }

          try {
            const res = await vision.analyzeImage({
              imageData: shot.imageData,
              assetName: shot.name,
              userRole: 'ui_screenshot',
              scriptContext: brief,
              aspectRatio,
            });
            const regions: DetectedRegionBounds[] = Array.isArray(res.regions)
              ? res.regions.map((r) => ({
                  label: String(r.label || 'UI Region'),
                  kind: String(r.kind || 'ui_panel'),
                  x: Number(r.x) || 0,
                  y: Number(r.y) || 0,
                  width: Number(r.width) || 50,
                  height: Number(r.height) || 50,
                  ...(typeof r.text === 'string' ? { text: r.text } : {}),
                }))
              : shot.fallbackRegions || [];

            const isLogo =
              res.canonicalRole === 'logo' ||
              res.detectedRole === 'logo' ||
              Boolean(res.isLogoCandidate) ||
              (Array.isArray(res.categories) &&
                (res.categories.includes('company_logo') || res.categories.includes('brand_symbol')) &&
                res.detectedRole !== 'ui_screenshot');
            const isEndCardAsset =
              isLogo ||
              LOGO_OR_ENDCARD_NAME_RE.test(shot.name || '') && res.detectedRole !== 'ui_screenshot';

            return {
              shotId: shot.id,
              assetName: shot.name,
              regionSource: regions.length > 0 || res.suggestedFocusRegion ? 'vision' : 'deterministic',
              visionModel: res.modelUsed || 'google/gemma-4-31B-it',
              visionReason: `DeepInfra Vision (${res.modelUsed || 'google/gemma-4-31B-it'})`,
              description: res.description || '',
              extractedText: res.extractedText || (res.visibleText || []).join(' '),
              visibleText: res.visibleText || [],
              objects: res.objects || [],
              detectedRegions: regions,
              suggestedFocusRegion:
                res.suggestedFocusRegion ||
                res.primaryRegion ||
                shot.fallbackFocusRegion,
              detectedRole: res.detectedRole,
              canonicalRole: res.canonicalRole,
              isLogoCandidate: isLogo,
              isEndCardAsset,
            };
          } catch (vErr: unknown) {
            const msg = vErr instanceof Error ? vErr.message : String(vErr);
            const isFilenameLogo = LOGO_OR_ENDCARD_NAME_RE.test(shot.name || '');
            return {
              shotId: shot.id,
              assetName: shot.name,
              regionSource: 'deterministic',
              visionReason: `Vision unavailable (${msg.slice(0, 90)}); deterministic detector active`,
              description: `Uploaded screenshot "${shot.name}"`,
              extractedText: '',
              visibleText: [],
              objects: [],
              detectedRegions: shot.fallbackRegions || [],
              suggestedFocusRegion: shot.fallbackFocusRegion,
              ...(isFilenameLogo
                ? {
                    detectedRole: 'logo',
                    canonicalRole: 'logo',
                    isLogoCandidate: true,
                    isEndCardAsset: true,
                  }
                : {}),
            };
          }
        })
      );
      analyses.push(...batchResults);
    }

    const visionStats = vision
      ? vision.getUsageStats()
      : { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const visionCostUsd = calculateVisionCostUsd(
      visionStats.promptTokens,
      visionStats.completionTokens
    );

    // 1b. Resolve ProductProfile strictly: brief -> screenshots -> registry -> none (stop!)
    const productProfile = resolveProductProfile({
      brief,
      screenshotSummaries: analyses,
      preferredLocale: heuristic.language,
    });
    console.log(
      `[prompt-first/prepare] Resolved productProfile: name="${productProfile.name || 'none'}" source=${productProfile.source} plans=${productProfile.plans.length} features=${productProfile.features.length}`
    );
    if (productProfile.source === 'none') {
      const explicitProductDemand =
        /(?:سعر|أسعار|اسعار|باقة|باقات|اشتراك|تسعير|لوحة تحكم|pricing|price|plans?|subscription|checkout|saas|api docs|dashboard|product demo)/i.test(
          brief
        );
      if (explicitProductDemand) {
        return NextResponse.json(
          {
            success: false,
            code: 'NO_PRODUCT_FACTS',
            error:
              'no product facts found — state explicit product details in the brief, upload readable product screenshots, or register a product profile.',
            productProfile,
          },
          { status: 422 }
        );
      }
      console.log(
        '[prompt-first/prepare] productProfile=none — continuing in general_topic mode grounded in brief + uploaded images.'
      );
    }

    // 2. Write grounded narration script via DeepSeek using ONLY resolved product facts + what Vision saw + user brief
    const budget = computeScriptWordBudgetForLength(targetDurationSec, heuristic.language);
    const hasDeepSeekKey = Boolean(
      process.env.DEEPSEEK_API_KEY?.trim() &&
        process.env.DEEPSEEK_API_KEY !== 'dummy' &&
        process.env.DEEPSEEK_API_KEY.startsWith('sk-')
    );
    if (!hasDeepSeekKey) {
      return NextResponse.json(
        {
          success: false,
          code: 'PROVIDER_NOT_CONFIGURED',
          error: 'DEEPSEEK_API_KEY is not configured on the server.',
        },
        { status: 503 }
      );
    }

    const screenshotEvidenceText =
      analyses.length === 0
        ? '(No screenshots uploaded — all scenes will be generated as editable animated motion-graphics scenes.)'
        : analyses
            .map((a, idx) => {
              const regionsText = a.detectedRegions
                .slice(0, 6)
                .map((r) => `- ${r.label}${r.text ? `: "${r.text}"` : ''}`)
                .join('\n  ');
              return [
                `Screenshot #${idx + 1} (${a.assetName}):`,
                `- Visual description: ${a.description || 'N/A'}`,
                `- Objects visible: ${a.objects.join(', ') || 'N/A'}`,
                `- OCR extracted text: ${a.extractedText || a.visibleText.join(' | ') || '(no readable OCR extracted)'}`,
                regionsText ? `- Detected UI regions:\n  ${regionsText}` : '',
              ]
                .filter(Boolean)
                .join('\n');
            })
            .join('\n\n');

    const messages = buildPromptFirstScriptMessages({
      brief,
      targetDurationSec,
      aspectRatio,
      language: heuristic.language,
      minWords: budget.minWords,
      maxWords: budget.maxWords,
      targetSentences: budget.targetSentences,
      screenshotCount: analyses.length,
      screenshotEvidenceText,
      productProfile,
    });

    const llm = LLMProviderFactory.getProvider();
    const generated = await generatePromptFirstScriptWithRetry({
      llm,
      messages,
      brief,
      heuristicLanguage: heuristic.language,
      heuristicTone: heuristic.tone,
    });

    const {
      scriptText,
      detectedLanguage,
      detectedTone,
      unsupportedNotice,
      suggestedTitle,
      sentenceCount,
      parseWarning,
      degraded,
    } = generated.parsed;

    const deepseekCostUsd = generated.usage.costUsd;
    const totalCostUsd = roundPromptFirstUsd(visionCostUsd + deepseekCostUsd);

    // 3. Rank available ElevenLabs Arabic voices to fit the brief + detected tone
    const { suggestedVoices, allArabicVoices } = await discoverAndRankArabicVoicesForDemo({
      brief,
      tone: detectedTone,
      language: detectedLanguage,
    });

    return NextResponse.json({
      success: true,
      scriptText,
      detectedLanguage,
      detectedTone,
      suggestedTitle,
      unsupportedNotice,
      sentenceCount,
      parsePath: generated.parsePath,
      productProfile,
      ...(parseWarning ? { parseWarning } : {}),
      ...(degraded ? { degraded: true } : {}),
      screenshotAnalyses: analyses,
      suggestedVoices,
      allArabicVoices,
      usage: {
        vision: {
          calls: visionStats.calls,
          promptTokens: visionStats.promptTokens,
          completionTokens: visionStats.completionTokens,
          costUsd: visionCostUsd,
          model: analyses.find((a) => a.visionModel)?.visionModel || 'google/gemma-4-31B-it',
        },
        deepseek: generated.usage,
        totalCostUsd,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[API /api/demo/prompt-first/prepare POST] Error:', msg);
    return NextResponse.json(
      { success: false, error: msg || 'Failed to analyze brief & screenshots' },
      { status: 500 }
    );
  }
}
