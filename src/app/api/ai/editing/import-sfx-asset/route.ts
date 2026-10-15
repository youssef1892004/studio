import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { executeGraphQL, INSERT_ASSET, GET_ASSETS } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { SfxCandidate } from '@/server/providers/sfx/ISfxProvider';

export const runtime = 'nodejs';
export const maxDuration = 120;

const WASABI_ENDPOINT = 'https://s3.eu-south-1.wasabisys.com';
const MAX_AUDIO_SIZE = 25 * 1024 * 1024; // 25 MB
const DOWNLOAD_TIMEOUT_MS = 45_000;

/**
 * Whitelisted SFX domains to prevent SSRF
 */
const ALLOWED_SFX_HOST_SUFFIXES = [
  'sfxmint.com',
  'dl.sfxmint.com',
  'cdn.sfxmint.com',
];

function isAllowedSfxUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_SFX_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function resolveAudioExtension(contentType: string, url: string, fallbackFormat: string = 'mp3'): string {
  const ct = contentType.toLowerCase();
  if (ct.includes('wav') || ct.includes('wave') || ct.includes('x-wav')) return 'wav';
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3';
  if (ct.includes('ogg') || ct.includes('vorbis') || ct.includes('opus')) return 'ogg';
  try {
    const fromPath = (new URL(url).pathname.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (fromPath === 'wav' || fromPath === 'mp3' || fromPath === 'ogg') return fromPath;
  } catch {}
  return fallbackFormat || 'mp3';
}

function resolveAudioContentType(ext: string): string {
  switch (ext) {
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'mp3':
    default:
      return 'audio/mpeg';
  }
}

/**
 * POST /api/ai/editing/import-sfx-asset
 * 
 * Flow:
 * SFXMint URL -> Server download & validation -> Wasabi S3 -> Voice_Studio_Asset row (voice_url)
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { projectId, candidate } = body || {};
    const cand = candidate as SfxCandidate;

    if (!projectId || !cand) {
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

    const sourceUrl = cand.downloadUrl || cand.previewUrl || '';
    if (!sourceUrl || !isAllowedSfxUrl(sourceUrl)) {
      return NextResponse.json(
        { success: false, error: 'Sound URL is missing or not from an allowed audio provider.' },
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

    const safeProject = String(projectId).replace(/[^a-zA-Z0-9_-]/g, '');
    const provider = String(cand.provider || 'sfxmint').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const providerAssetId = String(cand.providerAssetId || cand.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');

    // 1. Natural Dedupe: Check if already stored for this project
    const keyPrefix = `studio-uploads/${safeProject}/sfx/${provider}-${providerAssetId}.`;
    try {
      const existing = await executeGraphQL<any>({ query: GET_ASSETS, variables: { project_id: projectId } });
      const rows: any[] = existing.data?.Voice_Studio_Asset || [];
      for (const row of rows) {
        const urls: string[] = [
          ...(Array.isArray(row.voice_url) ? row.voice_url : []),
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
            mediaType: 'audio',
            duration: cand.duration,
          });
        }
      }
    } catch (e) {
      console.warn('[import-sfx-asset] Dedupe lookup warning, continuing download', e);
    }

    // 2. Download from SFXMint with timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(sourceUrl, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Muejam-Studio-SFX-Downloader/1.0',
        },
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `Failed to download audio file (HTTP ${res.status}).` },
        { status: 502 }
      );
    }

    const headerContentType = res.headers.get('content-type') || 'audio/mpeg';
    const isAudioType = headerContentType.startsWith('audio/') ||
      headerContentType.includes('application/octet-stream') ||
      headerContentType.includes('binary/octet-stream');

    if (!isAudioType) {
      return NextResponse.json(
        { success: false, error: `Unexpected content type from audio provider: ${headerContentType}` },
        { status: 415 }
      );
    }

    const declaredSize = Number(res.headers.get('content-length') || 0);
    if (declaredSize && declaredSize > MAX_AUDIO_SIZE) {
      return NextResponse.json(
        { success: false, error: `Audio file exceeds ${MAX_AUDIO_SIZE / (1024 * 1024)}MB limit.` },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_AUDIO_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Downloaded audio file is empty or exceeds size limit.' },
        { status: 413 }
      );
    }

    // 3. Upload to Wasabi S3
    const ext = resolveAudioExtension(headerContentType, sourceUrl, cand.format);
    const objectKey = `${keyPrefix}${ext}`;
    const finalContentType = resolveAudioContentType(ext);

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
        Body: buffer,
        ContentType: finalContentType,
        ACL: 'public-read' as any,
        Metadata: {
          source: provider,
          'source-asset-id': providerAssetId,
          'source-page': String(cand.sourcePageUrl || '').slice(0, 512),
          license: 'CC0-1.0',
          duration: String(cand.duration || 0),
        },
      })
    );

    const wasabiUrl = `${WASABI_ENDPOINT}/${bucket}/${objectKey}`;

    // 4. Register in project assets (Voice_Studio_Asset with voice_url)
    let assetId: string | null = null;
    const dbRes = await executeGraphQL<any>({
      query: INSERT_ASSET,
      variables: {
        project_id: projectId,
        voice_url: [wasabiUrl],
        image_url: [],
        video_url: [],
      },
    });

    if (dbRes.errors) {
      console.error('[import-sfx-asset] DB insert error:', JSON.stringify(dbRes.errors));
      return NextResponse.json(
        { success: false, error: 'Audio saved to storage but failed to register in project assets.', url: wasabiUrl },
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
      mediaType: 'audio',
      size: buffer.byteLength,
      contentType: finalContentType,
      duration: cand.duration,
      license: 'CC0-1.0',
      title: cand.title,
    });
  } catch (err: any) {
    console.error('[import-sfx-asset] Error:', err);
    const aborted = err?.name === 'AbortError';
    return NextResponse.json(
      { success: false, error: aborted ? 'Audio download timed out.' : (err?.message || 'Failed to import SFX asset') },
      { status: aborted ? 504 : 500 }
    );
  }
}
