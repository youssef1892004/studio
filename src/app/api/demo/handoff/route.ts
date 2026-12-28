import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/project-auth';
import { hasuraPost } from '@/server/hasura-http';
import { saveTimelineWithCasAtomic } from '@/server/project/project-blocks-persistence';
import { isVoiceLedDemoSurfaceEnabled } from '@/lib/voice-led-demo/feature-flag';
import {
  buildStudioHandoffProjectData,
  type StoredHandoffAssetMetadata,
} from '@/lib/voice-led-demo/handoff';
import {
  getHandoffAssetStore,
  resolveHandoffContentType,
} from '@/server/voice-led-demo/handoff-asset-store';
import {
  MAX_STOCK_VIDEO_BYTES,
  StockVideoTooLargeError,
  transcodeStockVideoTo1080Vertical,
} from '@/server/voice-led-demo/stock-video-transcoder';
import type { CreativeAspectRatio } from '@/lib/creative-brain/types';

export const runtime = 'nodejs';
export const maxDuration = 300;

const ALLOWED_EXTERNAL_HOST_SUFFIXES = [
  'pixabay.com',
  'cdn.pixabay.com',
  'vimeocdn.com',
  'images.unsplash.com',
  'sfxmint.com',
  'dl.sfxmint.com',
  'cdn.sfxmint.com',
];

function isAllowedStockDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_EXTERNAL_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function guessExtension(mimeOrUrl: string, fallbackExt: string = 'bin'): string {
  const lower = (mimeOrUrl || '').toLowerCase().split('?')[0];
  if (lower.includes('video/mp4') || lower.endsWith('.mp4')) return 'mp4';
  if (lower.includes('video/webm') || lower.endsWith('.webm')) return 'webm';
  if (lower.includes('video/quicktime') || lower.endsWith('.mov')) return 'mov';
  if (lower.includes('audio/mpeg') || lower.endsWith('.mp3')) return 'mp3';
  if (lower.includes('audio/wav') || lower.endsWith('.wav')) return 'wav';
  if (lower.includes('audio/mp4') || lower.endsWith('.m4a')) return 'm4a';
  if (lower.includes('audio/ogg') || lower.endsWith('.ogg')) return 'ogg';
  if (lower.includes('image/png') || lower.endsWith('.png')) return 'png';
  if (lower.includes('image/jpeg') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpg';
  if (lower.includes('image/webp') || lower.endsWith('.webp')) return 'webp';
  return fallbackExt;
}

function decodeDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/i.exec(dataUrl);
  if (!match) return null;
  const mime = match[1] || 'application/octet-stream';
  const payload = match[2] || '';
  const isBase64 = /;base64,/i.test(dataUrl);
  const buffer = isBase64
    ? Buffer.from(payload, 'base64')
    : Buffer.from(decodeURIComponent(payload), 'utf8');
  return { mime, buffer };
}

function inferAssetRoleFromProduction(
  url: string,
  payload: {
    timelineItems?: any[];
    usedStockItems?: any[];
  }
): StoredHandoffAssetMetadata['assetRole'] {
  for (const used of payload.usedStockItems || []) {
    if (used?.candidate?.downloadUrl === url || used?.candidate?.previewUrl === url) {
      return used?.candidate?.mediaType === 'image' ? 'stock_image' : 'stock_video';
    }
    if (used?.candidate?.thumbnailUrl === url) {
      return 'stock_thumbnail';
    }
  }
  for (const it of payload.timelineItems || []) {
    if (it.audioUrl === url) {
      return it.type === 'sfx' ? 'sfx' : 'voiceover';
    }
    if (it.type === 'scene' && JSON.stringify(it.motionGraphics || {}).includes(url)) {
      return 'screenshot';
    }
  }
  return 'media';
}

async function createHasuraStudioProject(params: {
  userId: string;
  authHeader: string | null;
  name: string;
  description: string;
}): Promise<{ id: string }> {
  const graphqlUrl =
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    'https://graphql.muejam.com/v1/graphql';
  const adminSecret = process.env.HASURA_ADMIN_SECRET;

  const mutation = `
    mutation CreateDemoHandoffProject(
      $desc: String!
      $projectName: String!
      $createdAt: timestamptz!
      $userId: uuid!
    ) {
      insert_Voice_Studio_projects(
        objects: { description: $desc, name: $projectName, crated_at: $createdAt, user_id: $userId }
      ) {
        returning {
          id
          name
          description
          created_at: crated_at
          user_id
        }
      }
    }
  `;

  const headers: Record<string, string> = {};
  if (adminSecret) {
    headers['x-hasura-admin-secret'] = adminSecret;
  } else if (params.authHeader) {
    headers['Authorization'] = params.authHeader;
  } else {
    throw new Error('Server storage authentication is not configured.');
  }

  const res = await hasuraPost(
    graphqlUrl,
    {
      query: mutation,
      variables: {
        desc: params.description,
        projectName: params.name,
        createdAt: new Date().toISOString(),
        userId: params.userId,
      },
    },
    headers,
    { connectTimeoutsMs: [4000, 8000], requestTimeoutMs: 20000 }
  );

  if (!res.ok) {
    throw new Error(`Project creation failed (${res.status}): ${res.text.slice(0, 300)}`);
  }

  const parsed = JSON.parse(res.text);
  if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const msg = parsed.errors[0]?.message || 'GraphQL error creating project';
    if (msg.includes('PROJECT_LIMIT_REACHED')) {
      throw new Error(
        'لقد وصلت للحد الأقصى المسموح به (3 مشاريع). يرجى حذف مشروع قديم لإنشاء مشروع جديد.'
      );
    }
    throw new Error(msg);
  }

  const created = parsed.data?.insert_Voice_Studio_projects?.returning?.[0];
  if (!created?.id) {
    throw new Error('Project row could not be created.');
  }
  return { id: String(created.id) };
}

async function downloadExternalAssetBuffer(url: string): Promise<{ buffer: Buffer; mime: string }> {
  if (!isAllowedStockDownloadUrl(url)) {
    throw new Error(`Blocked external stock URL outside allowlist: ${url}`);
  }
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: '*/*',
        },
        signal: controller.signal,
        redirect: 'follow',
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading stock asset`);
      }
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.byteLength < 64) {
        throw new Error(`Downloaded asset is unexpectedly tiny (${buf.byteLength} bytes)`);
      }
      return {
        buffer: buf,
        mime: res.headers.get('content-type') || '',
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency: number
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await tasks[idx]();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, tasks.length)) }, worker)
  );
  return results;
}

export async function POST(request: NextRequest) {
  if (!isVoiceLedDemoSurfaceEnabled()) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 });
  }

  const userId = getUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: 'Authentication required to save project into Studio.' },
      { status: 401 }
    );
  }

  const assetStore = getHandoffAssetStore();
  let createdProjectId: string | null = null;
  const uploadedKeysForRollback: string[] = [];

  try {
    const formData = await request.formData();
    const rawPayload = formData.get('payload');
    if (typeof rawPayload !== 'string' || !rawPayload.trim()) {
      return NextResponse.json({ error: 'Missing handoff payload JSON.' }, { status: 400 });
    }

    const payload = JSON.parse(rawPayload) as {
      locale?: string;
      title?: string;
      aspectRatio?: CreativeAspectRatio;
      timelineItems?: any[];
      scenes?: any[];
      assetSlots?: Record<string, any>;
      usedStockItems?: any[];
      sfxCues?: any[];
      sfxLevel?: number;
      sfxMuted?: boolean;
      segments?: any[];
      shotMetrics?: any[];
      narrationScript?: string;
      audioDurationSec?: number;
      blobFieldMap?: Record<string, string>;
      externalUrls?: string[];
    };

    const aspectRatio: CreativeAspectRatio =
      payload.aspectRatio === '16:9' || payload.aspectRatio === '1:1'
        ? payload.aspectRatio
        : '9:16';
    const title = (payload.title || 'استوديو الفيديو — مشروع جديد').trim().slice(0, 140);
    const description = payload.narrationScript
      ? String(payload.narrationScript).slice(0, 300)
      : 'Video Studio production handed off to Studio Timeline';

    const createdProject = await createHasuraStudioProject({
      userId,
      authHeader: request.headers.get('authorization'),
      name: title,
      description,
    });
    const projectId = createdProject.id;
    createdProjectId = projectId;

    const urlMap: Record<string, string> = {};
    const storedAssets: StoredHandoffAssetMetadata[] = [];

    const persistBufferAsset = async (params: {
      originalUrl: string;
      buffer: Buffer;
      mimeHint: string;
      prefix: string;
      fallbackExt: string;
      alreadyTranscoded1080v?: boolean;
    }) => {
      const assetRole = inferAssetRoleFromProduction(params.originalUrl, payload);
      let finalBuffer = params.buffer;
      let finalMime = params.mimeHint;
      let ext = guessExtension(params.mimeHint, params.fallbackExt);

      // Rule 6: Transcode every stock video to 1080 vertical on ingest and reject any file > 20 MB after transcode
      if (assetRole === 'stock_video') {
        if (params.alreadyTranscoded1080v) {
          if (finalBuffer.byteLength > MAX_STOCK_VIDEO_BYTES) {
            throw new StockVideoTooLargeError(finalBuffer.byteLength, MAX_STOCK_VIDEO_BYTES);
          }
          finalMime = 'video/mp4';
          ext = 'mp4';
        } else {
          const transcoded = await transcodeStockVideoTo1080Vertical({
            buffer: finalBuffer,
          });
          finalBuffer = transcoded.buffer;
          finalMime = transcoded.mimeType;
          ext = 'mp4';
        }
      }

      const hash = crypto.createHash('sha256').update(finalBuffer).digest('hex');
      const fileName = `${params.prefix}_${hash.slice(0, 12)}.${ext}`;
      const contentType = resolveHandoffContentType(fileName, finalMime);

      const stored = await assetStore.putAsset({
        projectId,
        fileName,
        buffer: finalBuffer,
        contentType,
        metadata: {
          projectId,
          assetRole,
          sha256: hash,
        },
      });
      uploadedKeysForRollback.push(stored.objectKey);
      urlMap[params.originalUrl] = stored.playableUrl;
      storedAssets.push({
        originalUrl: params.originalUrl,
        assetRole,
        fileName: stored.fileName,
        objectKey: stored.objectKey,
        playableUrl: stored.playableUrl,
        s3Url: stored.s3Url,
        sizeBytes: stored.sizeBytes,
        contentType: stored.contentType,
        contentHash: hash,
        backend: stored.backend,
      });
    };

    const uploadTasks: Array<() => Promise<void>> = [];

    // 1. Upload client-supplied binary assets (narration audio, screenshots, inline SFX data URIs)
    const blobFieldMap = payload.blobFieldMap || {};
    for (const [originalUrl, fieldName] of Object.entries(blobFieldMap)) {
      const entry = formData.get(fieldName);
      if (entry && typeof (entry as any).arrayBuffer === 'function') {
        const fileObj = entry as File;
        uploadTasks.push(async () => {
          const buf = Buffer.from(await fileObj.arrayBuffer());
          await persistBufferAsset({
            originalUrl,
            buffer: buf,
            mimeHint: fileObj.type || fileObj.name || originalUrl,
            prefix: 'asset',
            fallbackExt: 'bin',
          });
        });
      } else if (originalUrl.startsWith('data:')) {
        const decoded = decodeDataUrl(originalUrl);
        if (decoded) {
          uploadTasks.push(async () => {
            await persistBufferAsset({
              originalUrl,
              buffer: decoded.buffer,
              mimeHint: decoded.mime,
              prefix: 'inline',
              fallbackExt: 'wav',
            });
          });
        }
      }
    }

    // 2. Download external stock assets (Pixabay videos/images/thumbs, SFXMint) and upload straight to object storage
    const externalUrls = Array.from(new Set(payload.externalUrls || []));
    for (const extUrl of externalUrls) {
      if (blobFieldMap[extUrl]) continue;
      if (extUrl.startsWith('data:')) {
        const decoded = decodeDataUrl(extUrl);
        if (decoded) {
          uploadTasks.push(async () => {
            await persistBufferAsset({
              originalUrl: extUrl,
              buffer: decoded.buffer,
              mimeHint: decoded.mime,
              prefix: 'inline',
              fallbackExt: 'wav',
            });
          });
        }
        continue;
      }
      uploadTasks.push(async () => {
        // Reuse pre-transcoded 1080 vertical stock clip already ingested by /api/demo/stock-media
        const cacheMatch = /^\/api\/demo\/local-asset\/(demo-stock-cache)\/([^/?#]+)$/.exec(extUrl);
        if (cacheMatch) {
          const streamRes = await assetStore.openAssetStream({
            projectId: cacheMatch[1],
            fileName: decodeURIComponent(cacheMatch[2]),
          });
          if (!streamRes) {
            throw new Error(`Cached transcoded stock asset not found: ${extUrl}`);
          }
          const reader = streamRes.stream.getReader();
          const chunks: Uint8Array[] = [];
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) chunks.push(value);
          }
          const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
          await persistBufferAsset({
            originalUrl: extUrl,
            buffer: buf,
            mimeHint: streamRes.contentType || 'video/mp4',
            prefix: 'stock',
            fallbackExt: 'mp4',
            alreadyTranscoded1080v: true,
          });
          return;
        }

        let fetchTarget = extUrl;
        if (extUrl.includes('/api/asset-proxy')) {
          try {
            const parsedProxy = new URL(extUrl, 'http://localhost');
            const proxied = parsedProxy.searchParams.get('url');
            if (proxied) fetchTarget = proxied;
          } catch {}
        }
        const downloaded = await downloadExternalAssetBuffer(fetchTarget);
        await persistBufferAsset({
          originalUrl: extUrl,
          buffer: downloaded.buffer,
          mimeHint: downloaded.mime || fetchTarget,
          prefix: 'stock',
          fallbackExt: 'mp4',
        });
      });
    }

    await runWithConcurrency(uploadTasks, 3);

    // 3. Build complete ProjectDataV2 + canonical composition with rewritten URLs & object keys stored in project row
    const builtHandoff = buildStudioHandoffProjectData({
      projectId,
      title,
      aspectRatio,
      timelineItems: payload.timelineItems || [],
      scenes: payload.scenes || [],
      assetSlots: payload.assetSlots || {},
      usedStockItems: payload.usedStockItems || [],
      sfxCues: payload.sfxCues || [],
      sfxLevel: payload.sfxLevel,
      sfxMuted: payload.sfxMuted,
      segments: payload.segments || [],
      shotMetrics: payload.shotMetrics || [],
      narrationScript: payload.narrationScript || '',
      audioDurationSec: payload.audioDurationSec,
      urlMap,
      storageBackend: assetStore.backendName,
      storedAssets,
    });

    if (builtHandoff.remainingForbiddenUrls.length > 0) {
      throw new Error(
        `Handoff aborted: unrewritten external/blob asset URLs remained (${builtHandoff.remainingForbiddenUrls.join(', ')})`
      );
    }

    // 4. Atomically save blocks_json into Voice_Studio.projects with all object keys & timeline items
    const casSave = await saveTimelineWithCasAtomic({
      projectId,
      expectedRevision: 0,
      timelineBlocks: builtHandoff.projectDataV2,
      aiMetadataDelta: builtHandoff.aiMetadataDelta,
      omitBlocksOnSave: true,
    });

    if (casSave.status !== 'saved') {
      throw new Error(`Failed to persist Studio project timeline (${casSave.status})`);
    }

    const safeLocale = payload.locale === 'en' ? 'en' : 'ar';
    return NextResponse.json({
      ok: true,
      projectId,
      revision: casSave.revision,
      redirectUrl: `/${safeLocale}/studio/${projectId}`,
      storageBackend: assetStore.backendName,
      savedAssetsCount: storedAssets.length,
      storedObjectKeys: storedAssets.map((a) => ({
        assetRole: a.assetRole,
        fileName: a.fileName,
        objectKey: a.objectKey,
        playableUrl: a.playableUrl,
        sizeBytes: a.sizeBytes,
      })),
    });
  } catch (err: any) {
    if (createdProjectId && uploadedKeysForRollback.length > 0) {
      await assetStore
        .deleteProjectAssets({
          projectId: createdProjectId,
          objectKeys: uploadedKeysForRollback,
        })
        .catch(() => undefined);
    }
    const message = err?.message || 'Handoff to Studio failed';
    const status = message.includes('الحد الأقصى')
      ? 409
      : err instanceof StockVideoTooLargeError || message.includes('20 MB limit')
        ? 422
        : 500;
    console.error('[POST /api/demo/handoff] Error:', message);
    return NextResponse.json({ error: message }, { status });
  }
}
