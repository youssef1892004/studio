// File path: src/lib/thumbnail-fonts.ts
/**
 * Muejam Studio — Thumbnail Typography & Font Activation Engine
 * Ensures authentic Arabic and English web fonts are correctly registered,
 * loaded into document.fonts, and rendered with true glyph shaping in both
 * interactive DOM preview and Canvas 2D export.
 */

export interface ThumbnailFontDefinition {
  family: string;
  name: string;
  language: 'عربي' | 'English';
  category: 'creator' | 'geometric' | 'tech' | 'classic' | 'display';
  sampleText: string;
  weights: number[];
  defaultWeight: number;
  description: string;
}

export const GOOGLE_FONTS_STYLESHEET_URL =
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&family=Noto+Sans+Arabic:wght@400;600;700;800;900&family=Noto+Kufi+Arabic:wght@400;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Almarai:wght@400;700;800&family=Changa:wght@400;600;700;800&family=Reem+Kufi:wght@400;600;700&family=Amiri:wght@400;700&family=Oswald:wght@500;600;700&family=Bebas+Neue&family=Inter:wght@400;600;700;800;900&family=Poppins:wght@600;700;800&display=swap';

export const THUMBNAIL_FONTS: ThumbnailFontDefinition[] = [
  // ── ARABIC CREATOR FONTS ────────────────────────────────────────────────
  {
    family: 'Cairo',
    name: 'Cairo (القاهرة)',
    language: 'عربي',
    category: 'creator',
    sampleText: 'سر النجاح الأكبر!',
    weights: [400, 600, 700, 800, 900],
    defaultWeight: 800,
    description: 'الخط الأول لصناع المحتوى على يوتيوب: عريض، جريء، وقراءة فائقة الوضوح',
  },
  {
    family: 'Tajawal',
    name: 'Tajawal (تجوال)',
    language: 'عربي',
    category: 'creator',
    sampleText: 'عالم التقنية الحديث',
    weights: [400, 500, 700, 800, 900],
    defaultWeight: 800,
    description: 'خط عربي حديث وأنيق مع توازن هندسي مريح وفخامة بصرية',
  },
  {
    family: 'Noto Kufi Arabic',
    name: 'Noto Kufi (كوفي حديث)',
    language: 'عربي',
    category: 'geometric',
    sampleText: 'تحدي الصدمة الكبرى',
    weights: [400, 600, 700, 800, 900],
    defaultWeight: 800,
    description: 'كوفي هندسي صارم للعناوين الضخمة والأفلام الوثائقية والبودكاست',
  },
  {
    family: 'Almarai',
    name: 'Almarai (المراعي)',
    language: 'عربي',
    category: 'creator',
    sampleText: 'خفايا وأسرار حصرية',
    weights: [400, 700, 800],
    defaultWeight: 800,
    description: 'خط عربي عصري متميز مستخدم في كبرى القنوات الإعلامية والمنصات',
  },
  {
    family: 'Changa',
    name: 'Changa (تشانجا)',
    language: 'عربي',
    category: 'display',
    sampleText: 'قبل فوات الأوان!',
    weights: [400, 600, 700, 800],
    defaultWeight: 800,
    description: 'خط عريض مكثف (Display) عالي التأثير للأكشن والألعاب والإثارة',
  },
  {
    family: 'Noto Sans Arabic',
    name: 'Noto Sans Arabic (نسخ)',
    language: 'عربي',
    category: 'creator',
    sampleText: 'دليل شامل ومفصل',
    weights: [400, 600, 700, 800, 900],
    defaultWeight: 700,
    description: 'خط نسخ عربي موثوق وعالمي مع نقاء فائق للأحرف في الشاشات المصغرة',
  },
  {
    family: 'IBM Plex Sans Arabic',
    name: 'IBM Plex (تقني احترافي)',
    language: 'عربي',
    category: 'tech',
    sampleText: 'الذكاء الاصطناعي 2026',
    weights: [400, 500, 600, 700],
    defaultWeight: 700,
    description: 'أسلوب تقني وأكاديمي مميز لشركات البرمجة والبيانات والأعمال',
  },
  {
    family: 'Reem Kufi',
    name: 'Reem Kufi (ريم كوفي)',
    language: 'عربي',
    category: 'geometric',
    sampleText: 'رحلة إلى المجهول',
    weights: [400, 600, 700],
    defaultWeight: 700,
    description: 'كوفي فني بديع يجمع بين الأصالة الكوفية والتصميم المعاصر',
  },
  {
    family: 'Amiri',
    name: 'Amiri (أميري أصيل)',
    language: 'عربي',
    category: 'classic',
    sampleText: 'قصص من التاريخ القديم',
    weights: [400, 700],
    defaultWeight: 700,
    description: 'خط نسخ كلاسيكي عربي أصيل للفيديوهات التاريخية والدينية والروايات',
  },

  // ── ENGLISH / LATIN COMPANIONS ──────────────────────────────────────────
  {
    family: 'Oswald',
    name: 'Oswald (يوتيوب عريض)',
    language: 'English',
    category: 'display',
    sampleText: 'HOW TO WIN 100K$',
    weights: [500, 600, 700],
    defaultWeight: 700,
    description: 'Classic YouTube condensed headline font for bold Latin numbers and titles',
  },
  {
    family: 'Bebas Neue',
    name: 'Bebas Neue (كلاسيكي مكثف)',
    language: 'English',
    category: 'display',
    sampleText: 'EPIC SHOWDOWN',
    weights: [400],
    defaultWeight: 400,
    description: 'Ultra-condensed all-caps display font with extreme punchiness',
  },
  {
    family: 'Inter',
    name: 'Inter (تقني نظيف)',
    language: 'English',
    category: 'tech',
    sampleText: 'AI Studio 2.0',
    weights: [400, 600, 700, 800, 900],
    defaultWeight: 800,
    description: 'Precision typography engineered for digital screens and modern apps',
  },
  {
    family: 'Poppins',
    name: 'Poppins (هندسي دائري)',
    language: 'English',
    category: 'geometric',
    sampleText: 'CREATIVE DESIGN',
    weights: [600, 700, 800],
    defaultWeight: 700,
    description: 'Geometric sans-serif with friendly, modern circular curves',
  },
];

// Backwards-compatible alias for existing imports
export const AVAILABLE_FONTS = THUMBNAIL_FONTS;

// In-memory status cache: key is `${family}_${weight}`
const fontStatusMap = new Map<string, 'loading' | 'loaded' | 'error'>();
const fontListeners = new Set<() => void>();

function notifyFontListeners() {
  fontListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

/**
 * Checks whether text contains Arabic characters.
 */
export function containsArabicText(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text || '');
}

/**
 * Returns a robust CSS font-family stack with safe Arabic fallbacks.
 * Ensures that if a Latin font like Oswald is picked for Arabic text,
 * Arabic glyphs fall back cleanly to Cairo rather than system default Times New Roman.
 */
export function getEffectiveFontStack(family: string, text?: string): string {
  const isArabic = text ? containsArabicText(text) : true;

  if (isArabic) {
    return `"${family}", "Cairo", "Tajawal", "Noto Sans Arabic", "Segoe UI", sans-serif`;
  }
  return `"${family}", "Inter", "Segoe UI", sans-serif`;
}

/**
 * Injects the comprehensive Google Fonts stylesheet link into document.head if missing.
 */
export function ensureFontStylesheetInDOM(): void {
  if (typeof document === 'undefined') return;

  const LINK_ID = 'muejam-studio-fonts';
  if (!document.getElementById(LINK_ID)) {
    const link = document.createElement('link');
    link.id = LINK_ID;
    link.rel = 'stylesheet';
    link.href = GOOGLE_FONTS_STYLESHEET_URL;
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  }
}

/**
 * Actively loads and confirms that a specific font family and weight are ready in document.fonts.
 * Has timeout protection so it never freezes rendering or export.
 */
export async function ensureFontLoaded(
  family: string = 'Cairo',
  weight: number | string = 800
): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) {
    return true; // Server-side or non-browser environment
  }

  const numWeight = typeof weight === 'number' ? weight : parseInt(String(weight), 10) || 800;
  const cacheKey = `${family}_${numWeight}`;
  if (fontStatusMap.get(cacheKey) === 'loaded') {
    return true;
  }

  // Ensure DOM stylesheet is injected
  ensureFontStylesheetInDOM();

  const fontSpec = `${numWeight} 48px "${family}"`;

  // Quick check if already loaded by browser
  try {
    if (document.fonts.check(fontSpec)) {
      fontStatusMap.set(cacheKey, 'loaded');
      return true;
    }
  } catch {}

  fontStatusMap.set(cacheKey, 'loading');
  notifyFontListeners();

  try {
    // Race with a 3-second timeout to avoid hanging on slow network
    const loadPromise = document.fonts.load(fontSpec);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout loading font ${fontSpec}`)), 3000)
    );

    await Promise.race([loadPromise, timeoutPromise]);
    await document.fonts.ready;

    fontStatusMap.set(cacheKey, 'loaded');
    notifyFontListeners();
    return true;
  } catch (err) {
    console.warn(`[ThumbnailFonts] Could not load font ${fontSpec}, using fallback stack:`, err);
    fontStatusMap.set(cacheKey, 'error');
    notifyFontListeners();
    return false;
  }
}

/**
 * Pre-loads the primary creator headline fonts so that canvas rendering
 * and export are instantaneous without layout shift.
 */
export async function preloadPrimaryFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;

  ensureFontStylesheetInDOM();

  const primaryLoads = [
    ensureFontLoaded('Cairo', 800),
    ensureFontLoaded('Cairo', 900),
    ensureFontLoaded('Tajawal', 800),
    ensureFontLoaded('Noto Kufi Arabic', 800),
  ];

  await Promise.allSettled(primaryLoads);
}

/**
 * Subscribes to font loading status updates.
 */
export function subscribeFontStatus(listener: () => void): () => void {
  fontListeners.add(listener);
  return () => {
    fontListeners.delete(listener);
  };
}

/**
 * Returns current loading status of a font family.
 */
export function getFontLoadingStatus(family: string, weight: number | string = 800): 'loading' | 'loaded' | 'error' | 'idle' {
  const numWeight = typeof weight === 'number' ? weight : parseInt(String(weight), 10) || 800;
  return fontStatusMap.get(`${family}_${numWeight}`) || 'idle';
}
