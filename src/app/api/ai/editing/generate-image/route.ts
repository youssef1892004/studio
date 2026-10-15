import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import { executeGraphQL, INSERT_ASSET } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { DeepInfraImageProvider, ASPECT_RATIO_PRESETS } from '@/server/providers/image/DeepInfraImageProvider';
import { ImagePromptBuilder } from '@/server/ai/editing/prompt/ImagePromptBuilder';

export const runtime = 'nodejs';
export const maxDuration = 120;

const WASABI_ENDPOINT = process.env.AWS_S3_ENDPOINT || 'https://s3.eu-south-1.wasabisys.com';
const MAX_IMAGE_SIZE = 25 * 1024 * 1024; // 25 MB

/**
 * GET /api/ai/editing/generate-image
 * Returns available aspect ratios, resolution presets, and real-time cost calculation.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const provider = new DeepInfraImageProvider();

    const aspectRatio = searchParams.get('aspectRatio') || '16:9';
    const customWidth = searchParams.get('width') ? Number(searchParams.get('width')) : undefined;
    const customHeight = searchParams.get('height') ? Number(searchParams.get('height')) : undefined;

    const dims = provider.resolveDimensions(aspectRatio, customWidth, customHeight);
    const cost = provider.calculateCost(dims.width, dims.height);

    return NextResponse.json({
      success: true,
      provider: provider.name,
      model: provider.defaultModel,
      aspectRatioPresets: ASPECT_RATIO_PRESETS,
      resolved: {
        width: dims.width,
        height: dims.height,
        aspectRatio: dims.aspectRatio,
        expectedCostUsd: cost,
      },
      pricingFormula: '$0.014 * (width / 1024) * (height / 1024)',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to get image config' }, { status: 500 });
  }
}

/**
 * POST /api/ai/editing/generate-image
 *
 * Full pipeline:
 * Prompt Builder -> DeepInfra FLUX.2 Klein 4B -> Decode/Validate -> Wasabi S3 -> Hasura Voice_Studio_Asset
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      projectId,
      prompt,
      aspectRatio = '16:9',
      style = 'photorealistic',
      width,
      height,
    } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return NextResponse.json(
        { success: false, error: 'Missing or empty image generation prompt.' },
        { status: 400 }
      );
    }

    // 1. Verify Project Authorization
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json(
        { success: false, error: ownership.error },
        { status: ownership.status }
      );
    }

    // 2. Storage Credentials Gate
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
    if (!bucket || !accessKeyId || !secretAccessKey) {
      return NextResponse.json(
        { success: false, error: 'Server configuration error: storage keys missing.' },
        { status: 500 }
      );
    }

    // 3. Prompt Builder
    const enhancedPrompt = ImagePromptBuilder.buildPrompt({
      userPrompt: prompt,
      style,
      aspectRatio,
    });

    // 4. Generate Image via DeepInfra Provider
    const imageProvider = new DeepInfraImageProvider();
    const generationResult = await imageProvider.generateImage({
      prompt: enhancedPrompt,
      aspectRatio,
      width,
      height,
    });

    // 5. Validate Image Buffer
    if (!generationResult.imageBuffer || generationResult.imageBuffer.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Provider returned empty image buffer.' },
        { status: 502 }
      );
    }

    if (generationResult.imageBuffer.length > MAX_IMAGE_SIZE) {
      return NextResponse.json(
        { success: false, error: `Generated image exceeds size limit of ${MAX_IMAGE_SIZE / (1024 * 1024)}MB.` },
        { status: 413 }
      );
    }

    // 6. Upload to Wasabi S3
    const safeProject = String(projectId).replace(/[^a-zA-Z0-9_-]/g, '');
    const ext = generationResult.mimeType === 'image/jpeg' ? 'jpg' : generationResult.mimeType === 'image/webp' ? 'webp' : 'png';
    const objectKey = `studio-uploads/${safeProject}/generated/flux2-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

    const s3 = new S3Client({
      region: process.env.AWS_REGION || 'eu-south-1',
      endpoint: WASABI_ENDPOINT,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: generationResult.imageBuffer,
        ContentType: generationResult.mimeType,
        ACL: 'public-read' as any,
        Metadata: {
          provider: generationResult.provider,
          model: generationResult.model,
          prompt: encodeURIComponent(prompt.slice(0, 300)),
          aspectRatio: generationResult.aspectRatio,
          costUsd: String(generationResult.costUsd),
        },
      })
    );

    const wasabiUrl = `${WASABI_ENDPOINT}/${bucket}/${objectKey}`;

    // 7. Register in Project Assets (Hasura Voice_Studio_Asset)
    let assetId: string | null = null;
    const dbRes = await executeGraphQL<any>({
      query: INSERT_ASSET,
      variables: {
        project_id: projectId,
        image_url: [wasabiUrl],
        video_url: [],
        voice_url: [],
      },
    });

    if (dbRes.errors) {
      console.error('[generate-image] DB asset insertion error:', JSON.stringify(dbRes.errors));
      return NextResponse.json(
        {
          success: false,
          error: 'Image uploaded to storage successfully but failed to register in project assets.',
          url: wasabiUrl,
        },
        { status: 500 }
      );
    }

    assetId = dbRes.data?.insert_Voice_Studio_Asset?.returning?.[0]?.id || null;

    return NextResponse.json({
      success: true,
      assetId,
      url: wasabiUrl,
      proxyUrl: `/api/asset-proxy?url=${encodeURIComponent(wasabiUrl)}`,
      key: objectKey,
      provider: generationResult.provider,
      model: generationResult.model,
      width: generationResult.width,
      height: generationResult.height,
      aspectRatio: generationResult.aspectRatio,
      mimeType: generationResult.mimeType,
      sizeBytes: generationResult.imageBuffer.length,
      costUsd: generationResult.costUsd,
      prompt: prompt,
      enhancedPrompt,
    });
  } catch (err: any) {
    console.error('[generate-image] Error:', err?.message || err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate image',
      },
      { status: 500 }
    );
  }
}
