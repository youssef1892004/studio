import type { ToolRegistryEntry } from './types';

/**
 * Single source of truth for the global Tools Rail and standalone /tools/[toolId] pages.
 * Adding an AI feature means adding one entry here and one page component in tool-pages.tsx —
 * never editing GlobalToolsRail.
 */
export const TOOLS_REGISTRY: readonly ToolRegistryEntry[] = [
  {
    id: 'video-studio',
    labelAr: 'استوديو الفيديو',
    labelEn: 'Video Studio',
    descriptionAr: 'حوّل الوصف أو اللقطات أو التسجيل الصوتي إلى فيديو جاهز للتصدير والإضافة لأي مشروع.',
    descriptionEn: 'Turn a brief, screenshots, or narration into an export-ready video and send it to any project.',
    category: 'video',
    status: 'live',
    estimatedCredits: 25,
    iconName: 'film',
    hrefBase: '/tools/video-studio',
    legacyRoute: '/demo',
    jobContract: 'legacy',
  },
  {
    id: 'script-writer',
    labelAr: 'كاتب السكربت',
    labelEn: 'Script Writer',
    descriptionAr: 'اكتب أو أعد صياغة سكربت إعلاني متماسك بلهجتك مع تقدير الرصيد وسجل كامل للوظيفة.',
    descriptionEn: 'Draft or rewrite a crisp ad script in your chosen dialect with credit estimate and full job history.',
    category: 'text',
    status: 'live',
    estimatedCredits: 10,
    iconName: 'pen',
    hrefBase: '/tools/script-writer',
    jobContract: 'v1',
  },
  {
    id: 'tts-voiceover',
    labelAr: 'التعليق الصوتي',
    labelEn: 'AI Voiceover (TTS)',
    descriptionAr: 'توليد تعليق صوتي عربي طبيعي عبر ElevenLabs مع محاذاة زمنية جاهزة.',
    descriptionEn: 'Generate natural Arabic narration with ElevenLabs character alignment.',
    category: 'audio',
    status: 'soon',
    estimatedCredits: 15,
    iconName: 'mic',
    hrefBase: '/tools/tts-voiceover',
  },
  {
    id: 'stt-transcript',
    labelAr: 'تفريغ الصوت',
    labelEn: 'Transcription (STT)',
    descriptionAr: 'تحويل الصوت أو الفيديو إلى نص وتوقيتات كلمات دقيقة.',
    descriptionEn: 'Transcribe audio or video into accurate word-timed text.',
    category: 'audio',
    status: 'soon',
    estimatedCredits: 10,
    iconName: 'captions',
    hrefBase: '/tools/stt-transcript',
  },
  {
    id: 'ai-image',
    labelAr: 'توليد الصور',
    labelEn: 'AI Image Generator',
    descriptionAr: 'إنشاء صور ومشاهد بصرية عالية الدقة للاستخدام في مشاريعك.',
    descriptionEn: 'Generate high-resolution visual plates for any project.',
    category: 'visual',
    status: 'soon',
    estimatedCredits: 12,
    iconName: 'image',
    hrefBase: '/tools/ai-image',
  },
  {
    id: 'thumbnail-studio',
    labelAr: 'الصور المصغرة',
    labelEn: 'Thumbnail Studio',
    descriptionAr: 'تصميم صور مصغرة لليوتيوب بنصوص عربية وتكوين احترافي.',
    descriptionEn: 'Design click-ready YouTube thumbnails with crisp Arabic typography.',
    category: 'visual',
    status: 'soon',
    estimatedCredits: 15,
    iconName: 'layout',
    hrefBase: '/tools/thumbnail-studio',
  },
  {
    id: 'motion-scenes',
    labelAr: 'مشاهد الحركة',
    labelEn: 'Motion Scenes',
    descriptionAr: 'إنشاء مشاهد تايبوجرافي وبطاقات متحركة قابلة للتعديل.',
    descriptionEn: 'Generate editable kinetic typography and animated card scenes.',
    category: 'visual',
    status: 'soon',
    estimatedCredits: 10,
    iconName: 'layers',
    hrefBase: '/tools/motion-scenes',
  },
  {
    id: 'content-audit',
    labelAr: 'تقييم المحتوى',
    labelEn: 'Content Audit',
    descriptionAr: 'فحص السكربت والمونتاج لاكتشاف نقاط الضعف وفرص التحسين.',
    descriptionEn: 'Audit scripts and edits for pacing, hook strength, and clarity.',
    category: 'review',
    status: 'soon',
    estimatedCredits: 8,
    iconName: 'shield',
    hrefBase: '/tools/content-audit',
  },
  {
    id: 'auto-captions',
    labelAr: 'الكابشن التلقائي',
    labelEn: 'Auto Captions',
    descriptionAr: 'تصميم وتوقيت كابشن متزامن بالكلمة وجاهز للفيديو العمودي والأفقي.',
    descriptionEn: 'Style and time word-synced captions for vertical and landscape video.',
    category: 'text',
    status: 'soon',
    estimatedCredits: 6,
    iconName: 'sparkles',
    hrefBase: '/tools/auto-captions',
  },
  {
    id: 'stock-sfx',
    labelAr: 'الوسائط والمؤثرات',
    labelEn: 'Stock & SFX',
    descriptionAr: 'البحث عن لقطات Stock ومؤثرات صوتية مرخّصة ومناسبة للمشهد.',
    descriptionEn: 'Find license-safe stock clips and sound effects matched to your scene.',
    category: 'audio',
    status: 'soon',
    estimatedCredits: 4,
    iconName: 'music',
    hrefBase: '/tools/stock-sfx',
  },
  {
    id: 'ai-director',
    labelAr: 'المخرج الذكي',
    labelEn: 'AI Director',
    descriptionAr: 'تخطيط إبداعي متعدد المشاهد مع استمرارية بصرية وصوتية.',
    descriptionEn: 'Multi-scene creative planning with visual and audio continuity.',
    category: 'video',
    status: 'soon',
    estimatedCredits: 30,
    iconName: 'wand',
    hrefBase: '/tools/ai-director',
  },
];

export function getToolById(toolId: string | null | undefined): ToolRegistryEntry | undefined {
  if (!toolId) return undefined;
  return TOOLS_REGISTRY.find((t) => t.id === toolId);
}

export function buildToolHref(params: {
  locale?: string | null;
  toolId: string;
  projectId?: string | null;
  jobId?: string | null;
  brief?: string | null;
}): string {
  const safeLocale = params.locale === 'en' ? 'en' : 'ar';
  const query = new URLSearchParams();
  if (params.projectId) query.set('projectId', params.projectId);
  if (params.jobId) query.set('jobId', params.jobId);
  if (params.brief && params.brief.trim()) query.set('brief', params.brief.trim());
  const qs = query.toString();
  return `/${safeLocale}/tools/${encodeURIComponent(params.toolId)}${qs ? `?${qs}` : ''}`;
}

const TOOL_MATCH_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  'script-writer': [
    'script', 'write', 'rewrite', 'copy', 'hook', 'caption text', 'ad copy', 'article', 'draft',
    'سكربت', 'سيناريو', 'اكتب', 'كتابة', 'صياغة', 'إعادة صياغة', 'نص', 'مقال', 'هوك', 'فكرة نص',
  ],
  'video-studio': [
    'video', 'reel', 'short', 'tiktok', 'youtube', 'promo', 'demo', 'screenshot', 'animation', 'montage', 'export', 'mp4',
    'فيديو', 'ريل', 'ريلز', 'شورت', 'تيك توك', 'يوتيوب', 'اعلان', 'إعلان', 'ديمو', 'لقطة', 'لقطات', 'مونتاج', 'تصدير',
  ],
};

function containsKeywordToken(normalizedText: string, keyword: string): boolean {
  if (keyword.includes(' ')) {
    return normalizedText.includes(keyword);
  }
  const tokens = normalizedText
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  for (const tok of tokens) {
    if (tok === keyword) return true;
    // Allow common Arabic definite/conjunction prefixes only on longer keywords
    if (keyword.length >= 4 && (tok === `ال${keyword}` || tok === `و${keyword}` || tok === `ب${keyword}` || tok === `ل${keyword}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Matches a free-text brief against LIVE entries in TOOLS_REGISTRY (zero second list).
 * Returns `{ bestMatch, candidates }`. `bestMatch` is non-null only when there is a
 * single clear winner among live tools.
 */
export function matchToolsForBrief(brief: string): {
  bestMatch: ToolRegistryEntry | null;
  candidates: ToolRegistryEntry[];
} {
  const normalized = String(brief || '').trim().toLowerCase();
  const liveTools = TOOLS_REGISTRY.filter((t) => t.status === 'live');
  if (!normalized || liveTools.length === 0) {
    return { bestMatch: null, candidates: [...liveTools] };
  }

  const scored = liveTools
    .map((tool) => {
      const keywords = TOOL_MATCH_KEYWORDS[tool.id] || [];
      let score = 0;
      for (const kw of keywords) {
        if (containsKeywordToken(normalized, kw)) {
          score += kw.includes(' ') ? 3 : 2;
        }
      }
      return { tool, score };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  const runnerUp = scored[1];
  const hasSingleClearWinner =
    top && top.score >= 2 && (!runnerUp || top.score >= runnerUp.score + 2);

  return {
    bestMatch: hasSingleClearWinner ? top.tool : null,
    candidates: scored.map((s) => s.tool),
  };
}
