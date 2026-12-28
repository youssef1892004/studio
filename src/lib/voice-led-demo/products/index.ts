import { GHAYMAH_PRODUCT_ENTRY } from './ghaymah';
import { MUEJAM_PRODUCT_ENTRY } from './muejam';
import type {
  ProductProfile,
  ProductProfilePlan,
  ProductProfileSource,
  ProductRegistryEntry,
} from './types';

export type {
  ProductProfile,
  ProductProfilePalette,
  ProductProfilePlan,
  ProductProfileSource,
  ProductRegistryEntry,
} from './types';

/**
 * Checked-in product registry. Adding a new product means adding one profile file
 * and listing it here — never editing the script generator or motion scene builder.
 */
export const PRODUCT_REGISTRY: readonly ProductRegistryEntry[] = [
  MUEJAM_PRODUCT_ENTRY,
  GHAYMAH_PRODUCT_ENTRY,
];

export function findRegisteredProduct(seed?: string | null): ProductRegistryEntry | undefined {
  const clean = (seed || '').trim();
  if (!clean) return undefined;
  return PRODUCT_REGISTRY.find((entry) => entry.match.test(clean));
}

export interface ScreenshotSummaryForProductResolution {
  readonly assetName?: string;
  readonly description?: string;
  readonly extractedText?: string;
  readonly visibleText?: readonly string[];
  readonly objects?: readonly string[];
  readonly detectedRegions?: ReadonlyArray<{
    readonly label?: string;
    readonly kind?: string;
    readonly text?: string;
  }>;
}

const DOMAIN_RE = /\b((?:[a-z0-9-]+\.)+(?:com|io|cloud|studio|app|ai|dev|co|net|org|me|eg|sa|ae|systems))\b/i;
const PRICE_RE = /(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(?:EGP|ج\.م|جنيه|USD|\$|SAR|AED|EUR|ريال|درهم)/gi;
const USD_PREFIX_RE = /\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?)/g;
const CREDITS_RE = /(\d{1,3}(?:,\d{3})*)\s*(?:credit|credits|رصيد|نقطة|دقيقة|min|app|تطبيق)/i;
const CTA_RE = /(ابدأ مجاناً|ابدأ الآن|اشترك الآن|جرّب مجاناً|جرب الآن|تواصل معنا|Start Free|Get Started|Try Free|Subscribe Now|Sign Up|Contact Us|Deploy Now)/i;

function extractDomain(text: string): string {
  const m = DOMAIN_RE.exec(text || '');
  if (!m?.[1]) return '';
  const dom = m[1].toLowerCase();
  if (/(example\.com|localhost|placeholder|test\.com)/i.test(dom)) return '';
  return dom;
}

function extractCta(text: string): string {
  const m = CTA_RE.exec(text || '');
  return m?.[1]?.trim() || '';
}

function extractPlansFromText(text: string): ProductProfilePlan[] {
  const out: ProductProfilePlan[] = [];
  const lines = (text || '')
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const priceHits: string[] = [];
    let pm: RegExpExecArray | null;
    PRICE_RE.lastIndex = 0;
    while ((pm = PRICE_RE.exec(line)) !== null) {
      priceHits.push(pm[0].trim());
    }
    USD_PREFIX_RE.lastIndex = 0;
    while ((pm = USD_PREFIX_RE.exec(line)) !== null) {
      if (!priceHits.some((p) => p.includes(pm![1]))) {
        priceHits.push(pm[0].trim());
      }
    }
    const creditMatch = CREDITS_RE.exec(line);
    const hasFreePlan = /\b(free|مجاني|مجاناً)\b/i.test(line) && (Boolean(creditMatch) || /\b(plan|tier|باقة|خطة|g3\.small)\b/i.test(line));
    if (priceHits.length > 0 || (hasFreePlan && line.length <= 120)) {
      const cleanLabel = line
        .replace(/^[-•*]\s*/, '')
        .replace(PRICE_RE, '')
        .replace(USD_PREFIX_RE, '')
        .replace(/[:|—–/]+$/g, '')
        .trim()
        .slice(0, 60);
      out.push({
        label: cleanLabel || `Plan ${out.length + 1}`,
        credits: creditMatch?.[1] ? creditMatch[1] : '',
        price: priceHits.length > 0 ? priceHits.join(' / ') : '0',
      });
    }
  }
  return out.slice(0, 8);
}

function extractNameFromBrief(brief: string, domain: string): string {
  // Explicit labeled product name (e.g. "product: Acme" or "المنتج: غيمة")
  const labeled = /(?:^|\n)\s*(?:product|brand|name|المنتج|اسم المنتج|المنصة)\s*[:\-]\s*([^\n,،.]+)/i.exec(brief);
  if (labeled?.[1]?.trim()) {
    return labeled[1].trim().slice(0, 60);
  }
  // Named brand present in registry
  const reg = findRegisteredProduct(`${brief} ${domain}`);
  if (reg) return reg.profile.name;
  // Derive from explicit domain (e.g. acme.io -> Acme)
  if (domain) {
    const stem = domain.split('.')[0].replace(/[-_]+/g, ' ').trim();
    if (stem.length >= 2) {
      return stem.charAt(0).toUpperCase() + stem.slice(1);
    }
  }
  return '';
}

function extractBriefFacts(brief: string, preferredLocale: 'ar' | 'en'): ProductProfile | null {
  const clean = (brief || '').trim();
  if (!clean) return null;

  const domain = extractDomain(clean);
  const plans = extractPlansFromText(clean);
  const cta = extractCta(clean);
  const bullets = clean
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+/.test(l))
    .map((l) => l.replace(/^[-•*]\s+/, '').trim())
    // Ignore generic formatting instructions ("no repeated layout", "each caption...")
    .filter(
      (l) =>
        l.length >= 8 &&
        l.length <= 160 &&
        !/كابشن|لقطات المرفقة|اللّياوت|الليأوت|لا تكرر|متكررش|مفيش رقم|استخدم الأرقام|no fake|layout|caption/i.test(l)
    );
  const explicitNameMatch = /(?:^|\n)\s*(?:product|brand|name|المنتج|اسم المنتج|المنصة)\s*[:\-]\s*([^\n,،.]+)/i.exec(clean);
  const hasExplicitFacts =
    Boolean(domain) ||
    plans.length > 0 ||
    Boolean(explicitNameMatch?.[1]?.trim()) ||
    bullets.length >= 2;

  if (!hasExplicitFacts) {
    return null;
  }

  const name = extractNameFromBrief(clean, domain);
  const firstLine = clean
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .find((l) => l.length >= 8 && !/^[-•*]/.test(l)) || '';

  if (!name && !domain && plans.length === 0) {
    return null;
  }

  const reg = findRegisteredProduct(`${name} ${domain} ${clean}`);
  const mergedPlans = plans.length > 0 ? plans : reg?.profile.plans || [];
  return {
    name: name || domain || 'Custom Product',
    domain: domain || reg?.profile.domain || '',
    tagline: firstLine.slice(0, 140) || reg?.profile.tagline || '',
    plans: mergedPlans,
    features: bullets.slice(0, 8),
    cta: cta || reg?.profile.cta || '',
    locale: preferredLocale,
    source: 'brief',
    ...(reg?.profile.palette ? { palette: reg.profile.palette } : {}),
  };
}

function extractScreenshotFacts(
  summaries: readonly ScreenshotSummaryForProductResolution[],
  preferredLocale: 'ar' | 'en',
  brief: string
): ProductProfile | null {
  if (!summaries || summaries.length === 0) return null;

  const textChunks: string[] = [];
  const headings: string[] = [];
  for (const s of summaries) {
    if (s.description?.trim()) textChunks.push(s.description.trim());
    if (s.extractedText?.trim()) textChunks.push(s.extractedText.trim());
    if (Array.isArray(s.visibleText)) {
      for (const vt of s.visibleText) {
        const clean = String(vt || '').trim();
        if (clean) {
          textChunks.push(clean);
          if (clean.length >= 4 && clean.length <= 72) headings.push(clean);
        }
      }
    }
    if (Array.isArray(s.detectedRegions)) {
      for (const r of s.detectedRegions) {
        const rt = `${r.text || ''}`.trim();
        const rl = `${r.label || ''}`.trim();
        if (rt) textChunks.push(rt);
        if (rl && !/^ui region$/i.test(rl)) headings.push(rl);
        if (rt && rt.length >= 4 && rt.length <= 72) headings.push(rt);
      }
    }
  }

  const combined = textChunks.join('\n').trim();
  // Require meaningful readable evidence (OCR / regions / non-trivial vision description)
  const hasRealContent =
    combined.length >= 24 &&
    !/^Uploaded screenshot "/i.test(combined);
  if (!hasRealContent) return null;

  const domain = extractDomain(`${combined}\n${brief}`);
  const plans = extractPlansFromText(combined);
  const cta = extractCta(combined);
  const uniqueFeatures = Array.from(new Set(headings)).slice(0, 8);
  const reg = findRegisteredProduct(`${combined} ${domain} ${brief}`);
  const name =
    reg?.profile.name ||
    (domain ? domain.split('.')[0].replace(/[-_]+/g, ' ') : '') ||
    (uniqueFeatures[0] || '').slice(0, 48);
  if (!name) return null;

  return {
    name,
    domain: domain || reg?.profile.domain || '',
    tagline: (summaries[0]?.description || uniqueFeatures[0] || '').slice(0, 140),
    plans: plans.length > 0 ? plans : [],
    features: uniqueFeatures,
    cta,
    locale: preferredLocale,
    source: 'screenshots',
  };
}

/**
 * Resolves a run's ProductProfile strictly in priority order:
 *   1. brief        — explicit facts stated in the brief text
 *   2. screenshots  — OCR/regions/headings/CTAs read by Vision from attached screenshots
 *   3. registry     — checked-in profile file for a recognized product
 *   4. none         — stop (NEVER fall back to a default product like Muejam)
 */
export function resolveProductProfile(params: {
  readonly brief: string;
  readonly screenshotSummaries?: readonly ScreenshotSummaryForProductResolution[];
  readonly preferredLocale?: 'ar' | 'en';
}): ProductProfile {
  const brief = (params.brief || '').trim();
  const locale: 'ar' | 'en' =
    params.preferredLocale || (/[\u0600-\u06FF]/.test(brief) ? 'ar' : 'en');

  // 1. Explicit facts in brief
  const fromBrief = extractBriefFacts(brief, locale);
  if (fromBrief) return fromBrief;

  // 2. Facts read from attached screenshots in the Vision step
  const fromShots = extractScreenshotFacts(params.screenshotSummaries || [], locale, brief);
  if (fromShots) return fromShots;

  // 3. Checked-in registry profile matching the brief
  const reg = findRegisteredProduct(brief);
  if (reg) {
    return {
      ...reg.profile,
      plans: reg.profile.plans.map((p) => ({ ...p })),
      features: [...reg.profile.features],
      source: 'registry',
    };
  }

  // 4. Stop — NEVER default to Muejam or invent a product
  return {
    name: '',
    domain: '',
    tagline: '',
    plans: [],
    features: [],
    cta: '',
    locale,
    source: 'none',
  };
}

/**
 * Formats a resolved ProductProfile as structured facts for the LLM script prompt.
 */
export function formatProductProfileFacts(profile: ProductProfile): string {
  const lines: string[] = [
    `PRODUCT PROFILE (source: ${profile.source}):`,
    `- Name: ${profile.name}`,
  ];
  if (profile.domain) lines.push(`- Domain: ${profile.domain}`);
  if (profile.tagline) lines.push(`- Tagline: ${profile.tagline}`);
  if (profile.cta) lines.push(`- CTA: ${profile.cta}`);
  if (profile.features.length > 0) {
    lines.push('- Features:');
    for (const f of profile.features) lines.push(`  * ${f}`);
  }
  if (profile.plans.length > 0) {
    lines.push(`- Plans (${profile.plans.length} — quote exact numbers only; currency renders as "EGP / $" when dual-priced):`);
    for (const p of profile.plans) {
      const creditStr = p.credits !== '' ? `${p.credits} credits` : '';
      const noteStr = p.note ? ` (${p.note})` : '';
      const parts = [creditStr, p.price].filter(Boolean).join(' — ');
      lines.push(`  * ${p.label}: ${parts}${noteStr}`);
    }
  }
  return lines.join('\n');
}
