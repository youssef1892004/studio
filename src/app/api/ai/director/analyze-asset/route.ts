import { NextRequest, NextResponse } from 'next/server';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import {
  mergeProjectAiMetadataAtomic,
  readProjectBlocksRawSql,
} from '@/server/creation-chat/creation-jobs-db';
import {
  CURRENT_ASSET_ANALYSIS_VERSION,
  buildAnalysisDedupKey,
  findMatchingAnalysis,
} from '@/lib/creation-chat/asset-dedup';
import { calculateVisionCostUsd } from '@/lib/creation-chat/cost-accounting';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';
import type { AssetVisionAnalysis } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const inFlightAssetAnalyses = new Map<string, Promise<Record<string, any>>>();

/**
 * POST /api/ai/director/analyze-asset
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    // 1. Parse request payload
    const body = await req.json();
    const {
      projectId,
      assetId,
      assetUrl,
      imageData,
      assetName,
      userRole,
      scriptContext,
      aspectRatio,
      contentHash: rawContentHash,
      analysisVersion: rawAnalysisVersion,
      forceReanalyze,
    } = body || {};

    const cleanProjectId = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    // 2. Authenticate & verify project ownership in ALL environments BEFORE cache read or provider
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: cleanProjectId,
    });
    if (!auth.ok) {
      return auth.response;
    }
    const userId = auth.userId;

    // 3. Validate DEEPINFRA_API_KEY & required image input before reserving credits
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPINFRA_API_KEY is not configured on the server. Please add DEEPINFRA_API_KEY to .env.local to enable Vision Intelligence.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const hasUrl = typeof assetUrl === 'string' && assetUrl.trim() !== '';
    const hasData = typeof imageData === 'string' && imageData.trim() !== '';

    if (!hasUrl && !hasData) {
      return NextResponse.json(
        { success: false, error: 'يجب توفير رابط الصورة (assetUrl) أو بيانات الصورة المباشرة (imageData).' },
        { status: 400 }
      );
    }

    const targetVersion =
      typeof rawAnalysisVersion === 'string' && rawAnalysisVersion.trim()
        ? rawAnalysisVersion.trim()
        : CURRENT_ASSET_ANALYSIS_VERSION;
    const requestedHash =
      typeof rawContentHash === 'string' && rawContentHash.trim()
        ? rawContentHash.trim().toLowerCase()
        : undefined;
    const shouldForceReanalyze = Boolean(forceReanalyze);

    // 4. Persistent Project-Level Analysis Reuse Check (ZERO duplicate credit charge)
    if (cleanProjectId && !shouldForceReanalyze) {
      try {
        const blocks = await readProjectBlocksRawSql(cleanProjectId);
        const existingAnalyses = blocks?.aiMetadata?.assetAnalyses as
          | Record<string, AssetVisionAnalysis>
          | undefined;
        const matched = findMatchingAnalysis({
          analyses: existingAnalyses,
          assetId: typeof assetId === 'string' ? assetId.trim() : undefined,
          assetUrl: hasUrl ? assetUrl.trim() : undefined,
          contentHash: requestedHash,
          analysisVersion: targetVersion,
        });
        if (matched) {
          return NextResponse.json({
            success: true,
            cached: true,
            deduplicated: true,
            analysis: matched,
            assetVisionAnalysis: matched,
          });
        }
      } catch (cacheErr) {
        console.warn('[API /api/ai/director/analyze-asset] Cache read warning:', cacheErr);
      }
    }

    // 5. In-flight deduplication check (coalesced follower incurs ZERO duplicate credit charge)
    const dedupKey = buildAnalysisDedupKey({
      projectId: cleanProjectId || userId,
      assetId: typeof assetId === 'string' ? assetId.trim() : undefined,
      contentHash: requestedHash,
      analysisVersion: targetVersion,
    });

    const existingInFlight = !shouldForceReanalyze ? inFlightAssetAnalyses.get(dedupKey) : undefined;
    if (existingInFlight) {
      const coalescedPayload = await existingInFlight;
      return NextResponse.json({ ...coalescedPayload, deduplicated: true });
    }

    // 6. Reserve credits BEFORE invoking DeepInfra Gemma-4 Vision
    const requiredCredits = calculateOperationCredits('analyze_asset');
    const guardRes = await acquireSynchronousCreditGuard({
      userId,
      operation: 'analyze_asset',
      requiredCredits,
      referenceId: cleanProjectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;
    const activeGuard = creditGuard;

    const executeAnalysis = async (): Promise<Record<string, any>> => {
      const provider = new DeepInfraVisionProvider();
      const analysis = await provider.analyzeImage({
        imageUrl: hasUrl ? assetUrl.trim() : undefined,
        imageData: hasData ? imageData.trim() : undefined,
        assetName: typeof assetName === 'string' ? assetName.trim() : undefined,
        userRole,
        scriptContext: typeof scriptContext === 'string' ? scriptContext.trim() : undefined,
        aspectRatio,
      });

      const stats = provider.getUsageStats();
      await activeGuard.settleVerifiedOnce(requiredCredits, {
        billingBasis: 'fixed_operation_credits',
        model: analysis.modelUsed || 'google/gemma-4-31B-it',
        visionCalls: stats.calls,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: stats.totalTokens,
        observedCostUsd: calculateVisionCostUsd(stats.promptTokens, stats.completionTokens),
      });

      const resolvedHash = requestedHash || analysis.contentHash;
      const canonicalAssetId =
        typeof assetId === 'string' && assetId.trim()
          ? assetId.trim()
          : `asset_${resolvedHash.slice(0, 16)}`;

      const modelVer = analysis.modelVersion?.includes('@')
        ? analysis.modelVersion
        : `${analysis.modelVersion || 'google/gemma-4-31B-it'}@${targetVersion}`;

      const assetVisionAnalysis: AssetVisionAnalysis = {
        assetId: canonicalAssetId,
        assetUrl: hasUrl ? assetUrl.trim() : undefined,
        assetName: typeof assetName === 'string' ? assetName.trim() : undefined,
        status: 'completed',
        analyzedAt: analysis.analyzedAt,
        modelVersion: modelVer,
        contentHash: resolvedHash,
        description: analysis.description,
        categories: analysis.categories,
        semanticTags: analysis.semanticTags,
        detectedRole: analysis.canonicalRole,
        legacyRole:
          analysis.detectedRole === 'background_music'
            ? 'supporting_visual'
            : analysis.detectedRole,
        extractedText: analysis.extractedText,
        textLanguage: analysis.textLanguage,
        brandName: analysis.brandName,
        dominantColors: analysis.dominantColors,
        aspectRatio: analysis.aspectRatio,
        imageWidth: analysis.imageWidth,
        imageHeight: analysis.imageHeight,
        hasTransparency: analysis.hasTransparency,
        composition: analysis.composition,
        regions: analysis.regions,
        primaryRegion: analysis.primaryRegion,
        suggestedFocusRegion: analysis.suggestedFocusRegion,
        readability: analysis.readability,
        confidence: analysis.confidence,
      };

      const usageTelemetry = {
        provider: 'deepinfra' as const,
        model: analysis.modelUsed || 'google/gemma-4-31B-it',
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: stats.totalTokens,
        costUsd: calculateVisionCostUsd(stats.promptTokens, stats.completionTokens),
      };

      if (cleanProjectId) {
        await mergeProjectAiMetadataAtomic(cleanProjectId, {
          assetAnalyses: {
            [canonicalAssetId]: assetVisionAnalysis,
          },
        }).catch((err) => {
          console.warn('[API /api/ai/director/analyze-asset] Persist warning:', err);
        });
      }

      return {
        success: true,
        cached: false,
        analysis,
        assetVisionAnalysis,
        usage: usageTelemetry,
      };
    };

    const pendingPromise = executeAnalysis().finally(() => {
      inFlightAssetAnalyses.delete(dedupKey);
    });
    if (!shouldForceReanalyze) {
      inFlightAssetAnalyses.set(dedupKey, pendingPromise);
    }

    const resultPayload = await pendingPromise;
    return NextResponse.json(resultPayload);
  } catch (error: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'analyze_asset_failed'
      );
    }
    const errorMsg = error?.message || 'فشل تحليل الصورة بالذكاء الاصطناعي.';
    console.error('[API /api/ai/director/analyze-asset] Error:', errorMsg);

    let status = 500;
    if (
      errorMsg.includes('SVG') ||
      errorMsg.includes('غير مدعومة') ||
      errorMsg.includes('حجم الصورة') ||
      errorMsg.includes('فارغة') ||
      errorMsg.includes('غير صالحة')
    ) {
      status = 400;
    } else if (errorMsg.includes('غير موجود') || errorMsg.includes('تعذر العثور')) {
      status = 404;
    } else if (errorMsg.includes('انتهت مهلة') || errorMsg.includes('timed out')) {
      status = 504;
    }

    return NextResponse.json(
      {
        success: false,
        error: errorMsg,
      },
      { status }
    );
  }
}
