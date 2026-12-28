import type { MotionGraphicsDocument } from './types';

const GENERIC_CSS_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

/**
 * Formats a comma-separated font-family stack into valid CSS `font-family` syntax.
 * Quotes individual family names containing spaces while preserving generic keywords
 * and never wrapping a whole comma-separated list in a single pair of quotes.
 */
export function formatCssFontFamilyList(
  rawFamily?: string | null,
  fallbacks: string[] = ['Cairo', 'Inter', 'sans-serif']
): string {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushToken = (token: string) => {
    const cleaned = token.replace(/^['"]+|['"]+$/g, '').trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    if (GENERIC_CSS_FAMILIES.has(key)) {
      out.push(cleaned);
    } else if (/[\s]/.test(cleaned)) {
      out.push(`"${cleaned}"`);
    } else {
      out.push(`'${cleaned}'`);
    }
  };

  if (typeof rawFamily === 'string' && rawFamily.trim()) {
    for (const part of rawFamily.split(',')) {
      pushToken(part);
    }
  }
  for (const fb of fallbacks) {
    pushToken(fb);
  }

  return out.join(', ');
}

function extractPrimaryNamedFamilies(rawFamily?: string | null): string[] {
  if (typeof rawFamily !== 'string' || !rawFamily.trim()) return [];
  const families: string[] = [];
  for (const part of rawFamily.split(',')) {
    const cleaned = part.replace(/^['"]+|['"]+$/g, '').trim();
    if (!cleaned) continue;
    if (GENERIC_CSS_FAMILIES.has(cleaned.toLowerCase())) continue;
    families.push(cleaned);
  }
  return families;
}

function normalizeFontWeight(rawWeight: string | number | undefined): string {
  if (typeof rawWeight === 'number' && Number.isFinite(rawWeight)) {
    return String(Math.round(rawWeight));
  }
  if (typeof rawWeight === 'string' && rawWeight.trim()) {
    const lower = rawWeight.trim().toLowerCase();
    if (lower === 'bold') return '700';
    if (lower === 'normal' || lower === 'regular') return '400';
    if (/^\d{3}$/.test(lower)) return lower;
  }
  return '700';
}

/**
 * Preloads all font family + weight combinations referenced by a `MotionGraphicsDocument`
 * via the browser Font Loading API (`document.fonts.load`) before Canvas 2D rasterization.
 *
 * - Safe instant no-op in Node/SSR where `document` or `document.fonts` is unavailable.
 * - Bounded by `timeoutMs` so a slow or blocked CDN never stalls preview or export.
 */
export async function ensureMotionDocumentFontsLoaded(
  doc: MotionGraphicsDocument | null | undefined,
  timeoutMs: number = 1800
): Promise<void> {
  if (!doc || typeof document === 'undefined' || !('fonts' in document) || !document.fonts) {
    return;
  }

  const fontSet = document.fonts;
  const requests = new Map<string, { spec: string; sample: string }>();

  const defaultFamilies = extractPrimaryNamedFamilies(
    doc.styleTokens?.fontFamily ||
      (doc.artDirection?.typographyDirection === 'editorial' ? 'Cairo' : 'Cairo, Inter')
  );

  const registerSpec = (family: string, weight: string, sample: string) => {
    const quoted = /[\s]/.test(family) ? `"${family}"` : family;
    const spec = `${weight} 36px ${quoted}`;
    const key = `${family.toLowerCase()}::${weight}`;
    const existing = requests.get(key);
    if (!existing) {
      requests.set(key, { spec, sample: sample.slice(0, 64) });
    } else if (existing.sample.length < 48 && sample) {
      existing.sample = `${existing.sample} ${sample}`.slice(0, 64);
    }
  };

  for (const el of doc.elements || []) {
    const isTextLike =
      el.type === 'text' ||
      el.type === 'badge' ||
      el.type === 'counter' ||
      (el.type === 'card' && Boolean(el.content || el.text));
    if (!isTextLike) continue;

    const textSample = String(el.content || el.text || el.prefix || el.suffix || 'Aa أبجد 0123').trim();
    const weight = normalizeFontWeight(el.fontWeight);
    const families = extractPrimaryNamedFamilies(el.fontFamily);
    const targets = families.length > 0 ? families : defaultFamilies.length > 0 ? defaultFamilies : ['Cairo', 'Inter'];

    // Load top 2 named families in the stack (e.g. primary Arabic/Latin + fallback)
    for (const fam of targets.slice(0, 2)) {
      registerSpec(fam, weight, textSample || 'Aa أبجد');
    }
  }

  if (requests.size === 0) {
    return;
  }

  const pending: Array<Promise<unknown>> = [];
  for (const { spec, sample } of requests.values()) {
    try {
      if (typeof fontSet.check === 'function' && fontSet.check(spec, sample)) {
        continue;
      }
      if (typeof fontSet.load === 'function') {
        pending.push(fontSet.load(spec, sample).catch(() => []));
      }
    } catch {
      // Ignore malformed or unavailable font faces
    }
  }

  if (pending.length === 0) {
    return;
  }

  const allLoaded = Promise.allSettled(pending).then(() => undefined);
  const safeTimeout = Math.max(100, timeoutMs);
  await Promise.race([
    allLoaded,
    new Promise<void>((resolve) => {
      setTimeout(resolve, safeTimeout);
    }),
  ]);
}
