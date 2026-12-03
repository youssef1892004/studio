import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { ReferenceVideoStyleProfile } from '@/lib/director/reference-style-types';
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

// In-memory cache & in-flight coalescing for reference video analyses
const styleAnalysisCache = new Map<string, { profile: ReferenceVideoStyleProfile; assetVisionAnalysis?: AssetVisionAnalysis; timestamp: number }>();
const inFlightVideoAnalyses = new Map<string, Promise<{ profile: ReferenceVideoStyleProfile; assetVisionAnalysis: AssetVisionAnalysis }>>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * POST /api/ai/director/analyze-reference-video
 *
 * Vision Intelligence endpoint powered by DeepInfra model `google/gemma-4-31B-it`.
 * Analyzes an uploaded reference video contact sheet to produce a structured, validated
 * ReferenceVideoStyleProfile for guiding the AI Director scene planner and Motion Graphics engine.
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
      contentHash: clientContentHash,
      analysisVersion: rawAnalysisVersion,
      forceReanalyze,
      contactSheetDataUri,
      durationSeconds,
      videoDuration,
      aspectRatio,
      videoAspectRatio,
      filename,
    } = body || {};

    const cleanProjectId = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    // 2. Authenticate & verify project ownership in ALL environments BEFORE cache lookup or provider
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: cleanProjectId,
    });
    if (!auth.ok) {
      return auth.response;
    }
    const userId = auth.userId;

    // 3. Validate DEEPINFRA_API_KEY & input payload BEFORE reserving credits
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPINFRA_API_KEY is not configured on the server. Please add DEEPINFRA_API_KEY to .env.local to enable Reference Video Style Analysis.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const resolvedDuration =
      typeof durationSeconds === 'number'
        ? durationSeconds
        : typeof videoDuration === 'number'
          ? videoDuration
          : undefined;
    const resolvedAspectRatio =
      typeof aspectRatio === 'string' && aspectRatio.trim()
        ? aspectRatio.trim()
        : typeof videoAspectRatio === 'string' && videoAspectRatio.trim()
          ? videoAspectRatio.trim()
          : '16:9';

    if (!contactSheetDataUri || typeof contactSheetDataUri !== 'string') {
      return NextResponse.json(
        { success: false, error: 'بيانات لوحة إطارات الفيديو المرجعي (contactSheetDataUri) مطلوبة.' },
        { status: 400 }
      );
    }

    const targetVersion =
      typeof rawAnalysisVersion === 'string' && rawAnalysisVersion.trim()
        ? rawAnalysisVersion.trim()
        : CURRENT_ASSET_ANALYSIS_VERSION;
    const resolvedHash =
      typeof clientContentHash === 'string' && clientContentHash.trim()
        ? clientContentHash.trim().toLowerCase()
        : crypto.createHash('sha256').update(contactSheetDataUri).digest('hex');
    const shouldForceReanalyze = Boolean(forceReanalyze);

    // 4. Persistent project-level cache lookup first (ZERO duplicate credit charge)
    if (cleanProjectId && !shouldForceReanalyze) {
      try {
        const blocks = await readProjectBlocksRawSql(cleanProjectId);
        const matched = findMatchingAnalysis({
          analyses: blocks?.aiMetadata?.assetAnalyses,
          assetId: typeof assetId === 'string' ? assetId.trim() : undefined,
          assetUrl: typeof assetUrl === 'string' ? assetUrl.trim() : undefined,
          contentHash: resolvedHash,
          analysisVersion: targetVersion,
        });
        if (matched?.videoStyleProfile) {
          return NextResponse.json({
            success: true,
            profile: matched.videoStyleProfile,
            assetVisionAnalysis: matched,
            cached: true,
            deduplicated: true,
          });
        }
      } catch (cacheErr) {
        console.warn('[API /api/ai/director/analyze-reference-video] Project cache lookup warning:', cacheErr);
      }
    }

    // 5. Fallback memory cache lookup based on content hash (ZERO duplicate credit charge)
    if (!shouldForceReanalyze) {
      const cachedEntry = styleAnalysisCache.get(resolvedHash);
      if (cachedEntry && Date.now() - cachedEntry.timestamp < CACHE_TTL_MS) {
        return NextResponse.json({
          success: true,
          profile: cachedEntry.profile,
          assetVisionAnalysis: cachedEntry.assetVisionAnalysis,
          cached: true,
          deduplicated: true,
        });
      }
    }

    // 6. In-flight deduplication check (coalesced follower incurs ZERO duplicate credit charge)
    const dedupKey = buildAnalysisDedupKey({
      projectId: cleanProjectId || userId,
      assetId: typeof assetId === 'string' ? assetId.trim() : undefined,
      contentHash: resolvedHash,
      analysisVersion: targetVersion,
    });

    const existingInFlight = !shouldForceReanalyze ? inFlightVideoAnalyses.get(dedupKey) : undefined;
    if (existingInFlight) {
      const { profile, assetVisionAnalysis } = await existingInFlight;
      return NextResponse.json({
        success: true,
        profile,
        assetVisionAnalysis,
        cached: false,
        deduplicated: true,
      });
    }

    // 7. Reserve credits BEFORE invoking DeepInfra Gemma-4 Vision
    const requiredCredits = calculateOperationCredits('analyze_reference_video');
    const guardRes = await acquireSynchronousCreditGuard({
      userId,
      operation: 'analyze_reference_video',
      requiredCredits,
      referenceId: cleanProjectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;
    const activeGuard = creditGuard;

    const executeVideoAnalysis = async () => {
      const provider = new DeepInfraVisionProvider();
      const profile = await provider.analyzeReferenceVideoStyle({
        contactSheetDataUri,
        durationSeconds: resolvedDuration,
        aspectRatio: resolvedAspectRatio,
        filename: typeof filename === 'string' ? filename : undefined,
      });

      const stats = provider.getUsageStats();
      await activeGuard.settleVerifiedOnce(requiredCredits, {
        billingBasis: 'fixed_operation_credits',
        model: 'google/gemma-4-31B-it',
        visionCalls: stats.calls,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: stats.totalTokens,
        observedCostUsd: calculateVisionCostUsd(stats.promptTokens, stats.completionTokens),
      });

      const canonicalAssetId =
        typeof assetId === 'string' && assetId.trim()
          ? assetId.trim()
          : `video_${resolvedHash.slice(0, 16)}`;

      const assetVisionAnalysis: AssetVisionAnalysis = {
        assetId: canonicalAssetId,
        assetUrl: typeof assetUrl === 'string' ? assetUrl.trim() : undefined,
        assetName: typeof filename === 'string' ? filename : undefined,
        status: 'completed',
        analyzedAt: new Date().toISOString(),
        modelVersion: `google/gemma-4-31B-it-video@${targetVersion}`,
        contentHash: resolvedHash,
        description:
          (profile as { editorialSummary?: string }).editorialSummary ||
          `Video style: ${profile.visualStyle?.styleFamily || 'commercial'} (${profile.visualStyle?.backgroundTreatment || 'polished'})`,
        categories: ['generic_reference'],
        semanticTags: [
          profile.visualStyle?.styleFamily || 'video',
          profile.visualStyle?.motionLanguage?.character || 'motion',
        ].filter(Boolean),
        detectedRole: 'broll',
        legacyRole: 'main_footage',
        aspectRatio: resolvedAspectRatio,
        videoStyleProfile: profile as Record<string, any>,
        confidence: 0.9,
      };

      styleAnalysisCache.set(resolvedHash, {
        profile,
        assetVisionAnalysis,
        timestamp: Date.now(),
      });

      if (cleanProjectId) {
        await mergeProjectAiMetadataAtomic(cleanProjectId, {
          assetAnalyses: {
            [canonicalAssetId]: assetVisionAnalysis,
          },
        }).catch((err) => {
          console.warn('[API /api/ai/director/analyze-reference-video] Persist warning:', err);
        });
      }

      return { profile, assetVisionAnalysis };
    };

    const pendingPromise = executeVideoAnalysis().finally(() => {
      inFlightVideoAnalyses.delete(dedupKey);
    });
    if (!shouldForceReanalyze) {
      inFlightVideoAnalyses.set(dedupKey, pendingPromise);
    }

    const { profile, assetVisionAnalysis } = await pendingPromise;

    return NextResponse.json({
      success: true,
      profile,
      assetVisionAnalysis,
      cached: false,
    });
  } catch (error: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'analyze_reference_video_failed'
      );
    }
    const errorMsg = error?.message || 'فشل تحليل أسلوب الفيديو المرجعي بالذكاء الاصطناعي.';
    console.error('[API /api/ai/director/analyze-reference-video] Error:', errorMsg);

    let status = 500;
    if (
      errorMsg.includes('بيانات') ||
      errorMsg.includes('غير صالحة') ||
      errorMsg.includes('صيغة') ||
      errorMsg.includes('حجم')
    ) {
      status = 400;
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
