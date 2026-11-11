import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/director/analyze-asset
 *
 * Vision Intelligence endpoint powered by DeepInfra model `google/gemma-4-31B-it`.
 * Analyzes uploaded brand images to produce validated structured visual intelligence
 * for the AI Director scene planner.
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
          error: 'DEEPINFRA_API_KEY is not configured on the server. Please add DEEPINFRA_API_KEY to .env.local to enable Vision Intelligence.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 3. Parse request payload
    const body = await req.json();
    const { assetId, assetUrl, imageData, assetName, userRole, scriptContext, aspectRatio } = body || {};

    const hasUrl = typeof assetUrl === 'string' && assetUrl.trim() !== '';
    const hasData = typeof imageData === 'string' && imageData.trim() !== '';

    if (!hasUrl && !hasData) {
      return NextResponse.json(
        { success: false, error: 'يجب توفير رابط الصورة (assetUrl) أو بيانات الصورة المباشرة (imageData).' },
        { status: 400 }
      );
    }

    // 4. Run Vision Analysis
    const provider = new DeepInfraVisionProvider();
    const analysis = await provider.analyzeImage({
      imageUrl: hasUrl ? assetUrl.trim() : undefined,
      imageData: hasData ? imageData.trim() : undefined,
      assetName: typeof assetName === 'string' ? assetName.trim() : undefined,
      userRole,
      scriptContext: typeof scriptContext === 'string' ? scriptContext.trim() : undefined,
      aspectRatio,
    });

    const canonicalAssetId =
      typeof assetId === 'string' && assetId.trim()
        ? assetId.trim()
        : `asset_${analysis.contentHash.slice(0, 16)}`;

    const assetVisionAnalysis = {
      assetId: canonicalAssetId,
      assetUrl: hasUrl ? assetUrl.trim() : undefined,
      assetName: typeof assetName === 'string' ? assetName.trim() : undefined,
      status: 'completed' as const,
      analyzedAt: analysis.analyzedAt,
      modelVersion: analysis.modelVersion,
      contentHash: analysis.contentHash,
      description: analysis.description,
      categories: analysis.categories,
      semanticTags: analysis.semanticTags,
      detectedRole: analysis.canonicalRole,
      legacyRole: analysis.detectedRole,
      extractedText: analysis.extractedText,
      textLanguage: analysis.textLanguage,
      brandName: analysis.brandName,
      dominantColors: analysis.dominantColors,
      aspectRatio: analysis.aspectRatio,
      imageWidth: analysis.imageWidth,
      imageHeight: analysis.imageHeight,
      hasTransparency: analysis.hasTransparency,
      composition: analysis.composition,
      confidence: analysis.confidence,
    };

    return NextResponse.json({
      success: true,
      analysis,
      assetVisionAnalysis,
    });
  } catch (error: any) {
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
