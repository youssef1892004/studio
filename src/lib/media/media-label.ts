/**
 * Formats media/clip names cleanly for UI surfaces (Timeline & TranscriptPanel).
 * Replaces ugly UUID/hash filenames like "6927d8d4-9cd0-4aa7-a14f-22c1860f2a6a.mp4"
 * with readable labels like "فيديو 1" / "صوت 2".
 */

const UUID_LIKE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i;
const HASH_LIKE_RE = /^[0-9a-f]{20,}(\.[a-z0-9]+)?$/i;

export function isUuidLikeFileName(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const cleaned = raw.trim().split('/').pop()?.split('?')[0] || '';
  if (!cleaned) return false;
  if (UUID_LIKE_RE.test(cleaned) || HASH_LIKE_RE.test(cleaned)) return true;
  // Also match prefixed UUIDs like "1631a3d7-019c-4fd0-9afa-d7c846156954-02de63044757.jpg"
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(cleaned) && cleaned.length >= 24) return true;
  return false;
}

export function formatShortTimestamp(sec?: number | null): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatReadableMediaName(
  rawName: string | undefined | null,
  options?: {
    kind?: 'video' | 'audio' | 'image';
    index?: number;
    startSec?: number;
    durationSec?: number;
  }
): string {
  const decoded = (() => {
    if (!rawName || typeof rawName !== 'string') return '';
    try {
      return decodeURIComponent(rawName.split('/').pop()?.split('?')[0] || '');
    } catch {
      return rawName.split('/').pop()?.split('?')[0] || '';
    }
  })().trim();

  if (decoded && !isUuidLikeFileName(decoded)) {
    return decoded;
  }

  const kindLabel =
    options?.kind === 'audio'
      ? 'صوت'
      : options?.kind === 'image'
        ? 'صورة'
        : 'فيديو';
  const idx = typeof options?.index === 'number' && options.index >= 0 ? ` ${options.index + 1}` : '';
  return `${kindLabel}${idx}`;
}
