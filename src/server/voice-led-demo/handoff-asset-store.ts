import fs from 'node:fs';
import path from 'node:path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import {
  deleteS3Object,
  getDefaultS3BucketName,
  headS3Object,
  isS3StorageConfigured,
  s3Client,
  uploadDeterministicToS3,
  WASABI_ENDPOINT,
} from '@/lib/s3-server';

export type HandoffStorageBackend = 'object_storage' | 'local_disk_fallback';

export interface StoredHandoffAssetRef {
  fileName: string;
  objectKey: string;
  playableUrl: string;
  s3Url?: string;
  sizeBytes: number;
  contentType: string;
  backend: HandoffStorageBackend;
}

export interface HandoffAssetStat {
  exists: boolean;
  contentLength?: number;
  contentType?: string;
  etag?: string;
}

export interface HandoffAssetStreamResult {
  status: 200 | 206;
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength?: number;
  contentRange?: string;
  etag?: string;
}

export interface HandoffAssetStore {
  readonly backendName: HandoffStorageBackend;
  putAsset(params: {
    projectId: string;
    fileName: string;
    buffer: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<StoredHandoffAssetRef>;
  statAsset(params: {
    projectId: string;
    fileName: string;
  }): Promise<HandoffAssetStat>;
  openAssetStream(params: {
    projectId: string;
    fileName: string;
    rangeHeader?: string | null;
  }): Promise<HandoffAssetStreamResult | null>;
  deleteProjectAssets(params: {
    projectId: string;
    objectKeys?: string[];
  }): Promise<void>;
}

const LOCAL_ASSETS_ROOT = path.resolve(process.cwd(), '.studio-local-assets');
const SAFE_PROJECT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const SAFE_FILE_NAME_RE = /^[a-zA-Z0-9._-]{1,140}$/;
const RANGE_CHUNK_BYTES = 2.5 * 1024 * 1024; // 2.5 MB bounded range slice matching /api/asset-proxy

let fallbackWarningLogged = false;

export function buildDemoHandoffObjectKey(projectId: string, fileName: string): string {
  const safeProj = String(projectId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = String(fileName || '').replace(/[^a-zA-Z0-9._-]/g, '');
  return `studio-uploads/${safeProj}/demo-handoff/${safeFile}`;
}

export function buildDemoHandoffPlayableUrl(projectId: string, fileName: string): string {
  return `/api/demo/local-asset/${encodeURIComponent(projectId)}/${encodeURIComponent(fileName)}`;
}

export function resolveHandoffContentType(fileName: string, explicit?: string): string {
  if (explicit && explicit.trim() && explicit !== 'application/octet-stream') {
    return explicit;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

export function validateHandoffPathSegment(projectId: string, fileName: string): boolean {
  if (!SAFE_PROJECT_ID_RE.test(projectId) || !SAFE_FILE_NAME_RE.test(fileName)) {
    return false;
  }
  if (fileName.includes('..') || fileName.startsWith('.')) {
    return false;
  }
  return true;
}

function clampByteRange(rangeHeader: string | null | undefined): string | undefined {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return undefined;
  const spec = rangeHeader.replace('bytes=', '').trim();
  const [startStr, endStr] = spec.split('-');
  const start = parseInt(startStr, 10);
  const end = endStr ? parseInt(endStr, 10) : NaN;
  if (!Number.isFinite(start) || start < 0) return rangeHeader;
  if (!Number.isFinite(end) || end - start + 1 > RANGE_CHUNK_BYTES) {
    return `bytes=${start}-${start + RANGE_CHUNK_BYTES - 1}`;
  }
  return `bytes=${start}-${end}`;
}

class S3HandoffAssetStore implements HandoffAssetStore {
  public readonly backendName: HandoffStorageBackend = 'object_storage';

  public async putAsset(params: {
    projectId: string;
    fileName: string;
    buffer: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<StoredHandoffAssetRef> {
    const objectKey = buildDemoHandoffObjectKey(params.projectId, params.fileName);
    const contentType = resolveHandoffContentType(params.fileName, params.contentType);
    const uploaded = await uploadDeterministicToS3({
      key: objectKey,
      buffer: params.buffer,
      contentType,
      metadata: params.metadata,
    });
    return {
      fileName: params.fileName,
      objectKey: uploaded.key,
      playableUrl: buildDemoHandoffPlayableUrl(params.projectId, params.fileName),
      s3Url: uploaded.url || `${WASABI_ENDPOINT}/${getDefaultS3BucketName()}/${uploaded.key}`,
      sizeBytes: params.buffer.byteLength,
      contentType,
      backend: 'object_storage',
    };
  }

  public async statAsset(params: {
    projectId: string;
    fileName: string;
  }): Promise<HandoffAssetStat> {
    if (!validateHandoffPathSegment(params.projectId, params.fileName)) {
      return { exists: false };
    }
    const key = buildDemoHandoffObjectKey(params.projectId, params.fileName);
    const head = await headS3Object(key);
    return {
      exists: head.exists,
      contentLength: head.contentLength,
      contentType: resolveHandoffContentType(params.fileName, head.contentType),
      etag: head.etag,
    };
  }

  public async openAssetStream(params: {
    projectId: string;
    fileName: string;
    rangeHeader?: string | null;
  }): Promise<HandoffAssetStreamResult | null> {
    if (!validateHandoffPathSegment(params.projectId, params.fileName)) {
      return null;
    }
    const bucket = getDefaultS3BucketName();
    if (!bucket) {
      throw new Error('AWS_S3_BUCKET_NAME is required for object storage streaming.');
    }

    const key = buildDemoHandoffObjectKey(params.projectId, params.fileName);
    const boundedRange = clampByteRange(params.rangeHeader);

    let res: any;
    try {
      res = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          Range: boundedRange,
        })
      );
    } catch (err: any) {
      const code = String(err?.Code || err?.name || '');
      if (code === 'NoSuchKey' || code === 'NotFound') {
        return null;
      }
      if ((code === 'InvalidRange' || code === 'InvalidRangeRequest') && boundedRange !== params.rangeHeader) {
        res = await s3Client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: key,
            Range: params.rangeHeader || undefined,
          })
        );
      } else {
        throw err;
      }
    }

    if (!res?.Body) {
      return null;
    }

    const nodeStream = res.Body as AsyncIterable<Uint8Array> & { destroy?: () => void };
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const chunk of nodeStream) {
            controller.enqueue(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
          }
          controller.close();
        } catch (err: any) {
          if (err?.code === 'ERR_INVALID_STATE') return;
          controller.error(err);
        }
      },
      cancel() {
        nodeStream.destroy?.();
      },
    });

    return {
      status: res.ContentRange ? 206 : 200,
      stream,
      contentType: resolveHandoffContentType(params.fileName, res.ContentType),
      contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : undefined,
      contentRange: res.ContentRange,
      etag: res.ETag,
    };
  }

  public async deleteProjectAssets(params: {
    projectId: string;
    objectKeys?: string[];
  }): Promise<void> {
    const keys = params.objectKeys || [];
    await Promise.all(keys.map((k) => deleteS3Object(k).catch(() => undefined)));
  }
}

class LocalDiskFallbackAssetStore implements HandoffAssetStore {
  public readonly backendName: HandoffStorageBackend = 'local_disk_fallback';

  private resolveValidatedPath(projectId: string, fileName: string): string | null {
    if (!validateHandoffPathSegment(projectId, fileName)) {
      return null;
    }
    const projectDir = path.resolve(LOCAL_ASSETS_ROOT, projectId);
    const fullPath = path.resolve(projectDir, fileName);
    if (!fullPath.startsWith(projectDir + path.sep)) {
      return null;
    }
    return fullPath;
  }

  public async putAsset(params: {
    projectId: string;
    fileName: string;
    buffer: Buffer;
    contentType: string;
  }): Promise<StoredHandoffAssetRef> {
    const outPath = this.resolveValidatedPath(params.projectId, params.fileName);
    if (!outPath) {
      throw new Error(`Invalid local asset path: ${params.projectId}/${params.fileName}`);
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    if (!fs.existsSync(outPath)) {
      fs.writeFileSync(outPath, params.buffer);
    }
    return {
      fileName: params.fileName,
      objectKey: buildDemoHandoffObjectKey(params.projectId, params.fileName),
      playableUrl: buildDemoHandoffPlayableUrl(params.projectId, params.fileName),
      sizeBytes: params.buffer.byteLength,
      contentType: resolveHandoffContentType(params.fileName, params.contentType),
      backend: 'local_disk_fallback',
    };
  }

  public async statAsset(params: {
    projectId: string;
    fileName: string;
  }): Promise<HandoffAssetStat> {
    const filePath = this.resolveValidatedPath(params.projectId, params.fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      return { exists: false };
    }
    const stat = fs.statSync(filePath);
    return {
      exists: true,
      contentLength: stat.size,
      contentType: resolveHandoffContentType(params.fileName),
    };
  }

  public async openAssetStream(params: {
    projectId: string;
    fileName: string;
    rangeHeader?: string | null;
  }): Promise<HandoffAssetStreamResult | null> {
    const filePath = this.resolveValidatedPath(params.projectId, params.fileName);
    if (!filePath || !fs.existsSync(filePath)) {
      return null;
    }
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const contentType = resolveHandoffContentType(params.fileName);

    if (params.rangeHeader && params.rangeHeader.startsWith('bytes=')) {
      const spec = params.rangeHeader.replace('bytes=', '').trim();
      const [startStr, endStr] = spec.split('-');
      const start = parseInt(startStr, 10);
      const parsedEnd = endStr ? parseInt(endStr, 10) : totalSize - 1;
      if (
        !Number.isFinite(start) ||
        start < 0 ||
        start >= totalSize ||
        (endStr && (!Number.isFinite(parsedEnd) || parsedEnd < start))
      ) {
        throw new RangeError(`Requested range not satisfiable (${params.rangeHeader})`);
      }
      const maxEnd = Math.min(totalSize - 1, start + RANGE_CHUNK_BYTES - 1);
      const end = Math.min(maxEnd, Number.isFinite(parsedEnd) ? parsedEnd : totalSize - 1);
      const chunkSize = end - start + 1;
      const nodeStream = fs.createReadStream(filePath, { start, end });
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          nodeStream.on('data', (chunk) => {
            const bytes =
              chunk instanceof Uint8Array
                ? chunk
                : typeof chunk === 'string'
                  ? Buffer.from(chunk)
                  : new Uint8Array(chunk);
            controller.enqueue(bytes);
          });
          nodeStream.on('end', () => controller.close());
          nodeStream.on('error', (err) => controller.error(err));
        },
        cancel() {
          nodeStream.destroy();
        },
      });
      return {
        status: 206,
        stream,
        contentType,
        contentLength: chunkSize,
        contentRange: `bytes ${start}-${end}/${totalSize}`,
      };
    }

    const nodeStream = fs.createReadStream(filePath);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        nodeStream.on('data', (chunk) => {
          const bytes =
            chunk instanceof Uint8Array
              ? chunk
              : typeof chunk === 'string'
                ? Buffer.from(chunk)
                : new Uint8Array(chunk);
          controller.enqueue(bytes);
        });
        nodeStream.on('end', () => controller.close());
        nodeStream.on('error', (err) => controller.error(err));
      },
      cancel() {
        nodeStream.destroy();
      },
    });
    return {
      status: 200,
      stream,
      contentType,
      contentLength: totalSize,
    };
  }

  public async deleteProjectAssets(params: { projectId: string }): Promise<void> {
    if (!SAFE_PROJECT_ID_RE.test(params.projectId)) return;
    const projectDir = path.resolve(LOCAL_ASSETS_ROOT, params.projectId);
    if (fs.existsSync(projectDir)) {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  }
}

let s3StoreInstance: S3HandoffAssetStore | null = null;
let localFallbackInstance: LocalDiskFallbackAssetStore | null = null;
let testOverrideStore: HandoffAssetStore | null = null;

export function setHandoffAssetStoreForTests(store: HandoffAssetStore | null): void {
  testOverrideStore = store;
}

/**
 * Resolves the authoritative handoff asset storage backend:
 * - Object storage (S3/Wasabi) whenever configured
 * - Local disk behind the exact same interface ONLY when object storage is not configured
 */
export function getHandoffAssetStore(): HandoffAssetStore {
  if (testOverrideStore) {
    return testOverrideStore;
  }
  if (isS3StorageConfigured() && process.env.DEMO_HANDOFF_FORCE_LOCAL_FALLBACK !== '1') {
    if (!s3StoreInstance) {
      s3StoreInstance = new S3HandoffAssetStore();
    }
    return s3StoreInstance;
  }

  if (!fallbackWarningLogged) {
    fallbackWarningLogged = true;
    console.warn(
      '[VideoStudioHandoff] WARNING: Project object storage (AWS_S3_BUCKET_NAME / AWS_REGION / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY) is not configured in this environment. Falling back to local disk (.studio-local-assets) behind the HandoffAssetStore interface.'
    );
  }
  if (!localFallbackInstance) {
    localFallbackInstance = new LocalDiskFallbackAssetStore();
  }
  return localFallbackInstance;
}
