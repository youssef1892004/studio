import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { executeGraphQL, INSERT_ASSET, GET_ASSETS } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';

export const runtime = 'nodejs';
export const maxDuration = 120;

const WASABI_ENDPOINT = 'https://s3.eu-south-1.wasabisys.com';
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;   // 25 MB
const MAX_VIDEO_SIZE = 250 * 1024 * 1024;  // 250 MB
const DOWNLOAD_TIMEOUT_MS = 90_000;

/**
 * Only allow downloading from trusted stock CDNs (prevents SSRF).
 * Mock hosts are allowed so dev mode (no PIXABAY_API_KEY) still works end-to-end.
 */
const ALLOWED_HOST_SUFFIXES = [
  'pixabay.com',
  'cdn.pixabay.com',
  'vimeocdn.com',
  'images.unsplash.com',
  'commondatastorage.googleapis.com',
];

function isAllowedSourceUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function extensionFor(contentType: string, url: string, mediaType: 'image' | 'video'): string {
  const ct = contentType.toLowerCase();
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('mp4')) return 'mp4';
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('quicktime')) return 'mov';
  const fromUrl = (new URL(url).pathname.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (fromUrl && fromUrl.length <= 5) return fromUrl;
  return mediaType === 'image' ? 'jpg' : 'mp4';
}

/**
 * POST /api/ai/editing/import-stock-asset
 *
 * Persists a selected stock candidate (Pixabay) into project storage:
 *   Pixabay CDN -> Server download -> Wasabi S3 -> Voice_Studio_Asset row
 *
 * Returns a stable Wasabi URL that the timeline can safely reference
 * (Pixabay CDN links must not be hotlinked long-term).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { projectId, candidate } = body || {};
    const item = candidate?.item;

    if (!projectId || !item) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId or candidate.' },
        { status: 400 }
      );
    }

    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json(
        { success: false, error: ownership.error },
        { status: ownership.status }
      );
    }

    const mediaType: 'image' | 'video' = item.mediaType === 'image' ? 'image' : 'video';
    const sourceUrl: string = item.downloadUrl || item.previewUrl || '';
    if (!sourceUrl || !isAllowedSourceUrl(sourceUrl)) {
      return NextResponse.json(
        { success: false, error: 'Candidate media URL is missing or not from an allowed stock provider.' },
        { status: 400 }
      );
    }

    const bucket = process.env.AWS_S3_BUCKET_NAME;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
    if (!bucket || !accessKeyId || !secretAccessKey) {
      return NextResponse.json(
        { success: false, error: 'Server configuration error: storage keys missing.' },
        { status: 500 }
      );
    }

    // Deterministic key per project + provider asset -> natural dedupe
    const safeProject = String(projectId).replace(/[^a-zA-Z0-9_-]/g, '');
    const provider = String(item.provider || 'stock').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'stock';
    const providerAssetId = String(item.providerAssetId || item.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');

    // 1. Dedupe: if this stock asset was already imported into this project, reuse it
    const keyPrefix = `studio-uploads/${safeProject}/stock/${provider}-${mediaType}-${providerAssetId}.`;
    try {
      const existing = await executeGraphQL<any>({ query: GET_ASSETS, variables: { project_id: projectId } });
      const rows: any[] = existing.data?.Voice_Studio_Asset || [];
      for (const row of rows) {
        const urls: string[] = [
          ...(Array.isArray(row.image_url) ? row.image_url : []),
          ...(Array.isArray(row.video_url) ? row.video_url : []),
        ];
        const hit = urls.find((u) => typeof u === 'string' && u.includes(keyPrefix));
        if (hit) {
          return NextResponse.json({
            success: true,
            reused: true,
            assetId: row.id,
            url: hit,
            mediaType,
          });
        }
      }
    } catch (e) {
      console.warn('[import-stock-asset] Dedupe lookup failed, continuing with fresh import', e);
    }

    // 2. Download from stock CDN (server-side, bounded)
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(sourceUrl, { signal: controller.signal, redirect: 'follow' });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `Failed to download stock media (HTTP ${res.status}).` },
        { status: 502 }
      );
    }

    const contentType = res.headers.get('content-type') || (mediaType === 'image' ? 'image/jpeg' : 'video/mp4');
    if (!contentType.startsWith('image/') && !contentType.startsWith('video/') && !contentType.startsWith('application/octet-stream')) {
      return NextResponse.json(
        { success: false, error: `Unexpected content type from stock provider: ${contentType}` },
        { status: 415 }
      );
    }

    const maxAllowed = mediaType === 'image' ? MAX_IMAGE_SIZE : MAX_VIDEO_SIZE;
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared && declared > maxAllowed) {
      return NextResponse.json(
        { success: false, error: `Stock media exceeds ${maxAllowed / (1024 * 1024)}MB limit.` },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > maxAllowed) {
      return NextResponse.json(
        { success: false, error: 'Downloaded stock media is empty or too large.' },
        { status: 413 }
      );
    }

    // 3. Upload to Wasabi
    const ext = extensionFor(contentType, sourceUrl, mediaType);
    const objectKey = `${keyPrefix}${ext}`;
    const finalContentType = contentType.startsWith('application/octet-stream')
      ? (mediaType === 'image' ? 'image/jpeg' : 'video/mp4')
      : contentType;

    const s3 = new S3Client({
      region: process.env.AWS_REGION,
      endpoint: WASABI_ENDPOINT,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: finalContentType,
        ACL: 'public-read' as any,
        Metadata: {
          source: provider,
          'source-asset-id': providerAssetId,
          'source-page': String(item.sourcePageUrl || '').slice(0, 512),
        },
      })
    );

    const wasabiUrl = `${WASABI_ENDPOINT}/${bucket}/${objectKey}`;

    // 4. Register in project assets (shows up under Media > Assets)
    let assetId: string | null = null;
    const dbRes = await executeGraphQL<any>({
      query: INSERT_ASSET,
      variables: {
        project_id: projectId,
        image_url: mediaType === 'image' ? [wasabiUrl] : [],
        video_url: mediaType === 'video' ? [wasabiUrl] : [],
        voice_url: [],
      },
    });

    if (dbRes.errors) {
      console.error('[import-stock-asset] DB insert error:', JSON.stringify(dbRes.errors));
      return NextResponse.json(
        { success: false, error: 'Media saved to storage but failed to register in project assets.', url: wasabiUrl },
        { status: 500 }
      );
    }
    assetId = dbRes.data?.insert_Voice_Studio_Asset?.returning?.[0]?.id || null;

    return NextResponse.json({
      success: true,
      reused: false,
      assetId,
      url: wasabiUrl,
      key: objectKey,
      mediaType,
      size: buffer.byteLength,
      contentType: finalContentType,
    });
  } catch (err: any) {
    console.error('[import-stock-asset] Error:', err);
    const aborted = err?.name === 'AbortError';
    return NextResponse.json(
      { success: false, error: aborted ? 'Stock media download timed out.' : (err?.message || 'Failed to import stock asset') },
      { status: aborted ? 504 : 500 }
    );
  }
}
