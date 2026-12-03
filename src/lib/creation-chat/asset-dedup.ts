/**
 * Muejam Studio — Deterministic Content-Hash Deduplication & Analysis Reuse Helpers
 *
 * Shared between Creation Chat client handlers, upload routes, analysis routes,
 * and project hydration to ensure identical files never upload or trigger paid
 * AI analysis twice inside the same project.
 */

import type {
  AssetVisionAnalysis,
  CreationChatAttachment,
} from '@/lib/types';

export const CURRENT_ASSET_ANALYSIS_VERSION = 'v2.1';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function pureSha256Hex(bytes: Uint8Array): string {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hVal] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hVal + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hVal = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hVal) >>> 0;
  }
  return Array.from(h, (n) => n.toString(16).padStart(8, '0')).join('');
}

/**
 * Computes exact lowercase hex SHA-256 for any File or Blob.
 * Falls back to pure-JS SHA-256 in insecure HTTP contexts where `crypto.subtle` is absent,
 * guaranteeing exact parity with Node's `crypto.createHash('sha256')`.
 */
export async function computeFileContentHash(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return pureSha256Hex(new Uint8Array(buf));
}

export function normalizeMediaUrlForIdentity(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return '';
  if (trimmed.includes('/api/asset-proxy') || trimmed.includes('/api/audio')) {
    try {
      const parsed = new URL(trimmed, 'http://localhost');
      const inner = parsed.searchParams.get('url') || parsed.searchParams.get('file');
      if (inner) return normalizeMediaUrlForIdentity(inner);
      const key = parsed.searchParams.get('key');
      if (key) return key.replace(/^\/+/, '');
    } catch {
      // fall through
    }
  }
  return trimmed.split('#')[0];
}

export function buildAttachmentIdentity(
  att: Pick<CreationChatAttachment, 'id' | 'assetId' | 'contentHash' | 'url'>
): string {
  const hash = att.contentHash?.trim().toLowerCase();
  if (hash) return `hash:${hash}`;
  const assetId = att.assetId?.trim();
  if (assetId) return `asset:${assetId}`;
  const normUrl = normalizeMediaUrlForIdentity(att.url);
  if (normUrl) return `url:${normUrl}`;
  return `id:${att.id}`;
}

export function getAttachmentAllIdentityTokens(
  att: Pick<CreationChatAttachment, 'id' | 'assetId' | 'contentHash' | 'url'>
): string[] {
  const tokens: string[] = [];
  const hash = att.contentHash?.trim().toLowerCase();
  if (hash) tokens.push(`hash:${hash}`);
  if (att.assetId?.trim()) tokens.push(`asset:${att.assetId.trim()}`);
  const normUrl = normalizeMediaUrlForIdentity(att.url);
  if (normUrl) tokens.push(`url:${normUrl}`);
  if (att.id?.trim()) tokens.push(`id:${att.id.trim()}`);
  return tokens;
}

export function attachmentsMatchIdentity(
  a: Pick<CreationChatAttachment, 'id' | 'assetId' | 'contentHash' | 'url'>,
  b: Pick<CreationChatAttachment, 'id' | 'assetId' | 'contentHash' | 'url'>
): boolean {
  const ha = a.contentHash?.trim().toLowerCase();
  const hb = b.contentHash?.trim().toLowerCase();
  if (ha && hb) {
    // Primary identity: strict SHA-256 content comparison (distinct hashes remain distinct even if names match)
    return ha === hb;
  }
  const tokensA = new Set(getAttachmentAllIdentityTokens(a));
  return getAttachmentAllIdentityTokens(b).some((t) => tokensA.has(t));
}

export function buildAnalysisDedupKey(params: {
  projectId: string;
  assetId?: string;
  contentHash?: string;
  analysisVersion?: string;
}): string {
  const primary =
    params.contentHash?.trim().toLowerCase() ||
    params.assetId?.trim() ||
    'unknown';
  const ver = (params.analysisVersion || CURRENT_ASSET_ANALYSIS_VERSION).trim();
  return `${params.projectId}|${primary}|${ver}`;
}

function isAnalysisVersionCompatible(
  storedModelVersion?: string,
  requiredVersion: string = CURRENT_ASSET_ANALYSIS_VERSION
): boolean {
  if (!requiredVersion) return true;
  if (!storedModelVersion) return false;
  if (storedModelVersion === requiredVersion) return true;
  return storedModelVersion.endsWith(`@${requiredVersion}`) || storedModelVersion.includes(requiredVersion);
}

export function findMatchingAnalysis(params: {
  analyses?: Record<string, AssetVisionAnalysis> | null;
  assetId?: string;
  assetUrl?: string;
  contentHash?: string;
  analysisVersion?: string;
}): AssetVisionAnalysis | null {
  const map = params.analyses || {};
  const values = Object.values(map);
  if (values.length === 0) return null;

  const targetHash = params.contentHash?.trim().toLowerCase();
  const targetUrl = normalizeMediaUrlForIdentity(params.assetUrl);
  const reqVer = params.analysisVersion || CURRENT_ASSET_ANALYSIS_VERSION;

  if (params.assetId && map[params.assetId]?.status === 'completed') {
    const direct = map[params.assetId];
    if (
      isAnalysisVersionCompatible(direct.modelVersion, reqVer) &&
      (!targetHash || !direct.contentHash || direct.contentHash.toLowerCase() === targetHash)
    ) {
      return direct;
    }
  }

  for (const item of values) {
    if (!item || item.status !== 'completed') continue;
    if (!isAnalysisVersionCompatible(item.modelVersion, reqVer)) continue;
    if (targetHash && item.contentHash?.trim().toLowerCase() === targetHash) {
      return item;
    }
  }

  for (const item of values) {
    if (!item || item.status !== 'completed') continue;
    if (!isAnalysisVersionCompatible(item.modelVersion, reqVer)) continue;
    if (params.assetId && item.assetId === params.assetId) {
      if (!targetHash || !item.contentHash || item.contentHash.toLowerCase() === targetHash) {
        return item;
      }
    }
    const itemUrl = normalizeMediaUrlForIdentity(item.assetUrl);
    if (targetUrl && itemUrl && itemUrl === targetUrl) {
      if (!targetHash || !item.contentHash || item.contentHash.toLowerCase() === targetHash) {
        return item;
      }
    }
  }

  return null;
}

function attachmentRichnessScore(att: CreationChatAttachment): number {
  let score = 0;
  if (att.status === 'ready') score += 40;
  else if (att.status === 'analyzing') score += 25;
  else if (att.status === 'uploading') score += 15;
  if (att.analysis?.status === 'completed') score += 30;
  if (att.contentHash) score += 20;
  if (att.assetId) score += 10;
  if (att.url && !att.url.startsWith('blob:')) score += 10;
  if (att.sourceOrigin === 'new_upload') score += 2;
  return score;
}

export function mergeDuplicateAttachments(
  existing: CreationChatAttachment,
  incoming: CreationChatAttachment
): CreationChatAttachment {
  const preferIncoming = attachmentRichnessScore(incoming) >= attachmentRichnessScore(existing);
  const base = preferIncoming ? incoming : existing;
  const secondary = preferIncoming ? existing : incoming;
  return {
    ...secondary,
    ...base,
    assetId: base.assetId || secondary.assetId,
    contentHash: base.contentHash || secondary.contentHash,
    analysisVersion: base.analysisVersion || secondary.analysisVersion,
    sourceOrigin: base.sourceOrigin || secondary.sourceOrigin,
    url: base.url && !base.url.startsWith('blob:') ? base.url : secondary.url,
    previewUrl: base.previewUrl || secondary.previewUrl,
    analysis: base.analysis || secondary.analysis,
    analysisSummaryAr: base.analysisSummaryAr || secondary.analysisSummaryAr,
    analysisSummaryEn: base.analysisSummaryEn || secondary.analysisSummaryEn,
    mediaMetadata:
      base.mediaMetadata || secondary.mediaMetadata
        ? { ...(secondary.mediaMetadata || {}), ...(base.mediaMetadata || {}) }
        : undefined,
    createdAt: existing.createdAt || incoming.createdAt,
  };
}

/**
 * Deduplicates an attachment list in-place preserving first-seen order.
 * Links by primary SHA-256 `contentHash`, falling back to `assetId`, normalized canonical URL, or id.
 */
export function deduplicateChatAttachments(
  list: CreationChatAttachment[]
): CreationChatAttachment[] {
  const out: CreationChatAttachment[] = [];
  for (const item of list) {
    if (!item) continue;
    const matchIdx = out.findIndex((existing) => attachmentsMatchIdentity(existing, item));
    if (matchIdx === -1) {
      out.push(item);
    } else {
      out[matchIdx] = mergeDuplicateAttachments(out[matchIdx], item);
    }
  }
  return out;
}
