import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getUserId } from '@/lib/server-auth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { ReferenceVideoStyleProfile } from '@/lib/director/reference-style-types';

export const runtime = 'nodejs';
export const maxDuration = 60;

// In-memory cache for reference video analyses to avoid repeated paid calls for the same unchanged video
const styleAnalysisCache = new Map<string, { profile: ReferenceVideoStyleProfile; timestamp: number }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * POST /api/ai/director/analyze-reference-video
 *
 * Vision Intelligence endpoint powered by DeepInfra model `google/gemma-4-31B-it`.
 * Analyzes an uploaded reference video contact sheet to produce a structured, validated
 * ReferenceVideoStyleProfile for guiding the AI Director scene planner and Motion Graphics engine.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Authentication check
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }

    // 2. Validate DEEPINFRA_API_KEY server configuration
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

    // 3. Parse request payload
    const body = await req.json();
    const {
      contactSheetDataUri,
      durationSeconds,
      videoDuration,
      aspectRatio,
      videoAspectRatio,
      filename,
    } = body || {};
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

    // 4. Cache lookup based on content hash
    const contentHash = crypto.createHash('sha256').update(contactSheetDataUri).digest('hex');
    const cachedEntry = styleAnalysisCache.get(contentHash);
    if (cachedEntry && Date.now() - cachedEntry.timestamp < CACHE_TTL_MS) {
      console.log(`[API /api/ai/director/analyze-reference-video] Serving cached style profile for hash: ${contentHash.slice(0, 10)}`);
      return NextResponse.json({
        success: true,
        profile: cachedEntry.profile,
        cached: true,
      });
    }

    // 5. Run Vision Analysis using Gemma 4 31B
    const provider = new DeepInfraVisionProvider();
    const profile = await provider.analyzeReferenceVideoStyle({
      contactSheetDataUri,
      durationSeconds: resolvedDuration,
      aspectRatio: resolvedAspectRatio,
      filename: typeof filename === 'string' ? filename : undefined,
    });

    // Save to cache
    styleAnalysisCache.set(contentHash, {
      profile,
      timestamp: Date.now(),
    });

    return NextResponse.json({
      success: true,
      profile,
      cached: false,
    });
  } catch (error: any) {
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
