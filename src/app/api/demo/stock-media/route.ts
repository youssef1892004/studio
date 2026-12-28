import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';
import type { RawStockItem } from '@/server/providers/stock/IStockMediaProvider';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { calculateVisionCostUsd } from '@/lib/creation-chat/cost-accounting';
import {
  buildStockQueriesForSentence,
  evaluateStockCandidateSafety,
  toDemoStockCandidateRef,
} from '@/lib/voice-led-demo/stock-safety';
import { getHandoffAssetStore } from '@/server/voice-led-demo/handoff-asset-store';
import {
  STOCK_VIDEO_TARGET_HEIGHT,
  STOCK_VIDEO_TARGET_WIDTH,
  StockVideoTooLargeError,
  transcodeStockVideoTo1080Vertical,
} from '@/server/voice-led-demo/stock-video-transcoder';
import type { DemoStockCandidateRef } from '@/lib/voice-led-demo/types';

export const dynamic = 'force-dynamic';
const STOCK_CACHE_PROJECT_ID = 'demo-stock-cache';

async function downloadAndIngestStockVideo1080v(url: string): Promise<{
  playableUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  let rawBuf: Buffer;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        Accept: '*/*',
      },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching Pixabay stock video`);
    }
    rawBuf = Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }

  const transcoded = await transcodeStockVideoTo1080Vertical({
    buffer: rawBuf,
    width: STOCK_VIDEO_TARGET_WIDTH,
    height: STOCK_VIDEO_TARGET_HEIGHT,
  });

  const store = getHandoffAssetStore();
  const fileName = `stock_1080v_${transcoded.sha256.slice(0, 12)}.mp4`;
  const saved = await store.putAsset({
    projectId: STOCK_CACHE_PROJECT_ID,
    fileName,
    buffer: transcoded.buffer,
    contentType: 'video/mp4',
    metadata: {
      assetRole: 'stock_video',
      width: String(transcoded.width),
      height: String(transcoded.height),
      sha256: transcoded.sha256,
    },
  });

  return {
    playableUrl: saved.playableUrl,
    sizeBytes: transcoded.sizeBytes,
    width: transcoded.width,
    height: transcoded.height,
  };
}

interface StockSegmentRequest {
  index: number;
  text: string;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
  targetDuration?: number;
}

const SAFETY_FORBIDDEN_TERMS = [
  'IDENTIFIABLE HUMAN FACE',
  'PORTRAIT CLOSEUP',
  'COMPETITOR LOGO',
  'COMPANY LOGO',
  'ADOBE',
  'CAPCUT',
  'FIGMA',
  'CANVA',
  'WATERMARK',
  'FAKE APP UI',
  'TEMPLATE',
  'MOCKUP',
];

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const rawSegments: StockSegmentRequest[] = Array.isArray(body?.segments) ? body.segments : [];
    const aspectRatio: '9:16' | '16:9' | '1:1' =
      body?.aspectRatio === '16:9' || body?.aspectRatio === '1:1' ? body.aspectRatio : '9:16';
    const verifyWithVision = body?.verifyWithVision !== false;
    const transcodeOnIngest = body?.transcodeOnIngest !== false;
    const capToOpenerAndEndCard = body?.capToOpenerAndEndCard !== false;

    if (rawSegments.length === 0) {
      return NextResponse.json(
        { success: false, error: 'segments array is required' },
        { status: 400 }
      );
    }

    const hasPixabayKey = Boolean(process.env.PIXABAY_API_KEY?.trim());
    const allowSampleMockUrls =
      !hasPixabayKey && process.env.ALLOW_DEMO_MOCK_STOCK === '1';
    if (!hasPixabayKey && !allowSampleMockUrls) {
      return NextResponse.json(
        { success: false, error: 'PIXABAY_API_KEY is not configured' },
        { status: 503 }
      );
    }

    const pixabay = new PixabayProvider();
    const vision =
      verifyWithVision && Boolean(process.env.DEEPINFRA_API_KEY?.trim())
        ? new DeepInfraVisionProvider()
        : null;

    const usedVideoIds = new Set<string>();
    const usedImageIds = new Set<string>();
    const visionVerdictCache = new Map<
      string,
      { safe: boolean; reason: string; method: 'vision_rubric' | 'tag_policy_filter' }
    >();
    const searchCache = new Map<string, RawStockItem[]>();

    const verifySafeCandidate = async (
      item: RawStockItem,
      seg: StockSegmentRequest
    ): Promise<{ safe: boolean; reason: string; method: 'vision_rubric' | 'tag_policy_filter' }> => {
      const tagCheck = evaluateStockCandidateSafety({
        provider: item.provider,
        title: item.title,
        tags: item.tags,
        sourcePageUrl: item.sourcePageUrl,
        downloadUrl: item.downloadUrl,
        allowSampleMockUrls,
      });
      if (!tagCheck.safe) {
        return { safe: false, reason: tagCheck.reason, method: 'tag_policy_filter' };
      }

      const cacheHit = visionVerdictCache.get(item.id);
      if (cacheHit) return cacheHit;

      if (!vision || !item.thumbnailUrl) {
        const res = {
          safe: true,
          reason: tagCheck.reason,
          method: 'tag_policy_filter' as const,
        };
        visionVerdictCache.set(item.id, res);
        return res;
      }

      try {
        const rubric = await vision.auditCandidateImageRelevance({
          imageUrl: item.thumbnailUrl,
          scenePurpose: `Commercial background visual (${seg.role}) matching narration "${seg.text}" — MUST have NO identifiable human faces/portraits, NO third-party company logos or competitor software UI, NO baked-in text, and NO implied fake product features.`,
          brandContext: 'Product demo backdrop (visual support only; never depicts fake product UI)',
          forbiddenTerms: SAFETY_FORBIDDEN_TERMS,
        });

        const reasonLc = `${rubric.reason || ''} ${(rubric.detectedText || []).join(' ')}`.toLowerCase();
        const mentionsFaceOrLogo =
          /\b(face|portrait|person looking|competitor|logo|watermark|trademark)\b/i.test(reasonLc);
        const safe = Boolean(rubric.relevant && !rubric.looksLikeFakeUi && !mentionsFaceOrLogo);
        const verdict = {
          safe,
          reason: rubric.reason || (safe ? 'Verified clean by Vision' : 'Rejected by Vision safety check'),
          method: 'vision_rubric' as const,
        };
        visionVerdictCache.set(item.id, verdict);
        return verdict;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const fallback = {
          safe: true,
          reason: `Tag/license safe (Vision check unavailable: ${msg.slice(0, 80)})`,
          method: 'tag_policy_filter' as const,
        };
        visionVerdictCache.set(item.id, fallback);
        return fallback;
      }
    };

    const stockBySegment: Record<
      number,
      { video?: DemoStockCandidateRef; image?: DemoStockCandidateRef }
    > = {};

    const segmentsToFetch = capToOpenerAndEndCard && rawSegments.length > 2
      ? rawSegments.filter((s) => s.role === 'opener' || s.role === 'end_card').slice(0, 2)
      : rawSegments.slice(0, 12);
    const activeSegments = segmentsToFetch.length > 0 ? segmentsToFetch : rawSegments.slice(0, 2);

    for (const seg of activeSegments) {
      const queries = buildStockQueriesForSentence({
        sentenceText: seg.text,
        role: seg.role,
      });

      const pickFirstSafe = async (
        mediaType: 'video' | 'image',
        usedSet: Set<string>
      ): Promise<DemoStockCandidateRef | undefined> => {
        const pool: RawStockItem[] = [];
        for (const q of queries) {
          const cacheKey = `${mediaType}:${q}`;
          let hits = searchCache.get(cacheKey);
          if (!hits) {
            hits =
              mediaType === 'video'
                ? await pixabay.searchVideos({ query: q, orientation: 'all', perPage: 8 })
                : await pixabay.searchImages({ query: q, orientation: 'all', perPage: 8 });
            searchCache.set(cacheKey, hits);
          }
          for (const h of hits) {
            if (!pool.some((p) => p.id === h.id)) pool.push(h);
          }
          if (pool.length >= 10) break;
        }

        // Prefer unused items and clips naturally <= 6s cleanly under the cap
        const ranked = AssetRankingEngine.rankCandidates(
          pool,
          {
            intent: `${seg.role} visual: ${seg.text}`,
            searchQueries: queries,
            targetDuration: Math.min(5.8, seg.targetDuration || 4.5),
            targetAspectRatio: aspectRatio,
            previouslyUsedAssetIds: Array.from(usedSet),
          },
          aspectRatio
        );

        const sorted = [...ranked].sort((a, b) => {
          const aUsed = usedSet.has(a.item.id) ? 1 : 0;
          const bUsed = usedSet.has(b.item.id) ? 1 : 0;
          if (aUsed !== bUsed) return aUsed - bUsed;
          if (mediaType === 'video') {
            const aShort = (a.item.duration || 99) <= 6 ? 0 : 1;
            const bShort = (b.item.duration || 99) <= 6 ? 0 : 1;
            if (aShort !== bShort) return aShort - bShort;
          }
          return b.score - a.score;
        });

        for (const cand of sorted.slice(0, 6)) {
          const safety = await verifySafeCandidate(cand.item, seg);
          if (!safety.safe) continue;

          let finalDownloadUrl = cand.item.downloadUrl;
          let finalPreviewUrl = cand.item.previewUrl;
          let finalWidth = cand.item.width;
          let finalHeight = cand.item.height;
          let finalAspect = cand.item.aspectRatio;

          // Rule 6: Transcode every stock video to 1080 vertical on ingest and reject any file > 20 MB after transcode
          if (mediaType === 'video' && transcodeOnIngest && !allowSampleMockUrls) {
            const ingestSrc = cand.item.downloadUrl || cand.item.previewUrl;
            try {
              const ingested = await downloadAndIngestStockVideo1080v(ingestSrc);
              finalDownloadUrl = ingested.playableUrl;
              finalPreviewUrl = ingested.playableUrl;
              finalWidth = ingested.width;
              finalHeight = ingested.height;
              finalAspect = ingested.width / Math.max(1, ingested.height);
            } catch (trErr: unknown) {
              const trMsg = trErr instanceof Error ? trErr.message : String(trErr);
              console.warn(
                `[/api/demo/stock-media] Rejected stock video candidate ${cand.item.id} on ingest:`,
                trErr instanceof StockVideoTooLargeError ? `TOO_LARGE (${trMsg})` : trMsg
              );
              continue;
            }
          }

          usedSet.add(cand.item.id);
          return toDemoStockCandidateRef({
            id: cand.item.id,
            mediaType,
            title: cand.item.title,
            tags: cand.item.tags,
            previewUrl: finalPreviewUrl,
            thumbnailUrl: cand.item.thumbnailUrl,
            downloadUrl: finalDownloadUrl,
            sourcePageUrl: cand.item.sourcePageUrl,
            durationSec: cand.item.duration,
            width: finalWidth,
            height: finalHeight,
            aspectRatio: finalAspect,
            safetyApproved: true,
            safetyReason: safety.reason,
            safetyMethod: safety.method,
          });
        }
        return undefined;
      };

      // Rule 2: pick video clip first, then still image matching the sentence's meaning
      const videoCand = await pickFirstSafe('video', usedVideoIds);
      const imageCand = await pickFirstSafe('image', usedImageIds);
      stockBySegment[seg.index] = {
        ...(videoCand ? { video: videoCand } : {}),
        ...(imageCand ? { image: imageCand } : {}),
      };
    }

    const stats = vision?.getUsageStats() || {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    const costUsd = calculateVisionCostUsd(stats.promptTokens, stats.completionTokens);

    return NextResponse.json({
      success: true,
      stockBySegment,
      usage: {
        provider: vision ? 'pixabay+deepinfra' : 'pixabay',
        model: vision ? 'google/gemma-4-31B-it' : 'pixabay-v1',
        visionCalls: stats.calls,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: stats.totalTokens,
        costUsd,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[/api/demo/stock-media] Error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
