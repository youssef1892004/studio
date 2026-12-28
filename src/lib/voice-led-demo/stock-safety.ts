/**
 * Free-License & Content Safety Screening for Pixabay Stock in /demo
 *
 * Enforces Rule 5:
 * - Free commercial-safe Pixabay license provenance only
 * - No identifiable human faces / close-up portraits
 * - No third-party / competitor logos or watermarks
 * - No misleading stock UI depicting features the product does not have
 * Also builds English Pixabay search queries from Arabic or English sentences.
 */

import type { DemoStockCandidateRef } from './types';

export const PIXABAY_LICENSE_LABEL =
  'Pixabay Content License (Free Commercial Use, No Attribution Required)';

const UNSAFE_TAG_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(face|faces|portrait|selfie|headshot|smiling woman|smiling man|close-up portrait|eyed?|eyebrow|lips)\b/i,
    reason: 'Identifiable human face/portrait risk',
  },
  {
    pattern:
      /\b(logo|brand|trademark|watermark|adobe|premiere|photoshop|illustrator|capcut|canva|figma|apple logo|iphone logo|macbook logo|windows logo|tiktok logo|youtube logo|instagram logo|facebook logo)\b/i,
    reason: 'Third-party company logo or watermark risk',
  },
  {
    pattern:
      /\b(casino|gambling|betting|crypto chart|bitcoin|forex|stethoscope|surgery|weapon|gun|alcohol)\b/i,
    reason: 'Unrelated/sensitive industry imagery',
  },
];

const BILINGUAL_VISUAL_TOPIC_MAP: Array<{ match: RegExp; queries: string[] }> = [
  {
    match: /افتتاح|بداية|فكرة|هوك|أفكار|ملهم|بسرعة|فوراً|launch|start|idea|hook|create/i,
    queries: ['abstract light motion dark', 'creative workspace desk typing'],
  },
  {
    match: /مونتاج|تصميم|فيديو|مقطع|تحرير|ذكاء|ذكي|edit|video|studio|timeline|motion/i,
    queries: ['digital wave motion abstract', 'creative studio desk laptop'],
  },
  {
    match: /عربي|نص|ترجمة|خط|كتابة|كلمات|توضيح|caption|text|arabic|subtitle|typography/i,
    queries: ['typing keyboard workspace moody', 'abstract dark waves motion'],
  },
  {
    match: /صوت|موسيقى|مؤثرات|تعليق|audio|voice|sound|music|sfx/i,
    queries: ['sound wave abstract equalizer', 'microphone studio dark ambiance'],
  },
  {
    match: /تصدير|معاينة|جاهز|نشر|موبايل|طولي|هاتف|export|publish|share|mobile|reel|vertical/i,
    queries: ['smartphone hands creative desk', 'abstract glowing lines dark'],
  },
  {
    match: /جرب|ابدأ|الآن|مجان|cta|start now|try/i,
    queries: ['abstract golden blue light bokeh', 'minimal dark technology glow'],
  },
];

export function buildStockQueriesForSentence(params: {
  sentenceText: string;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
}): string[] {
  const { sentenceText, role } = params;
  const queries: string[] = [];

  for (const entry of BILINGUAL_VISUAL_TOPIC_MAP) {
    if (entry.match.test(sentenceText)) {
      for (const q of entry.queries) {
        if (!queries.includes(q)) queries.push(q);
      }
    }
  }

  // Add role-appropriate fallbacks that never look like fake software dashboards or portraits
  if (role === 'opener') {
    if (!queries.includes('abstract dark motion light')) queries.push('abstract dark motion light');
  } else if (role === 'end_card') {
    if (!queries.includes('minimal dark glowing abstract')) queries.push('minimal dark glowing abstract');
  } else {
    if (!queries.includes('creative workspace desk hands')) queries.push('creative workspace desk hands');
  }

  // Preserve safe English keywords if caller wrote English
  const englishWords = (sentenceText.match(/[A-Za-z]{3,}/g) || [])
    .filter((w) => !/^(the|and|for|with|from|your|this|that|into|all|one)$/i.test(w))
    .slice(0, 3);
  if (englishWords.length >= 2) {
    const rawEn = `${englishWords.join(' ')} abstract dark`;
    if (!queries.includes(rawEn)) queries.unshift(rawEn.slice(0, 80));
  }

  return queries.slice(0, 4);
}

export function evaluateStockCandidateSafety(params: {
  provider: string;
  title: string;
  tags: readonly string[];
  sourcePageUrl?: string;
  downloadUrl?: string;
  allowSampleMockUrls?: boolean;
}): { safe: boolean; reason: string } {
  if (params.provider !== 'pixabay') {
    return { safe: false, reason: `Unsupported stock provider "${params.provider}" (Pixabay only)` };
  }
  const sourcePage = (params.sourcePageUrl || '').trim();
  if (!/^https:\/\/([a-z0-9-]+\.)?pixabay\.com\//i.test(sourcePage)) {
    return { safe: false, reason: 'Missing official pixabay.com license/source URL' };
  }
  const dl = (params.downloadUrl || '').trim();
  if (!dl.startsWith('https://')) {
    return { safe: false, reason: 'Missing valid HTTPS download URL' };
  }
  if (!params.allowSampleMockUrls && /(commondatastorage\.googleapis\.com|images\.unsplash\.com)/i.test(dl)) {
    return { safe: false, reason: 'Non-Pixabay mock fallback asset blocked in live mode' };
  }

  const combinedText = `${params.title} ${params.tags.join(' ')}`;
  for (const rule of UNSAFE_TAG_PATTERNS) {
    if (rule.pattern.test(combinedText)) {
      return { safe: false, reason: rule.reason };
    }
  }

  // Reject candidates depicting generic fake templates or software UI screenshots
  if (/\b(mockup|website template|dashboard ui|app screen|smartphone screen green)\b/i.test(combinedText)) {
    return {
      safe: false,
      reason: 'Could imply third-party software features the product does not have',
    };
  }

  return { safe: true, reason: 'Passed Pixabay license and metadata safety check' };
}

export function toDemoStockCandidateRef(params: {
  id: string;
  mediaType: 'video' | 'image';
  title: string;
  tags: readonly string[];
  previewUrl: string;
  thumbnailUrl: string;
  downloadUrl: string;
  sourcePageUrl: string;
  durationSec?: number;
  width?: number;
  height?: number;
  aspectRatio?: number;
  safetyApproved: boolean;
  safetyReason?: string;
  safetyMethod?: 'vision_rubric' | 'tag_policy_filter';
}): DemoStockCandidateRef {
  return {
    id: params.id,
    mediaType: params.mediaType,
    title: params.title,
    tags: [...params.tags],
    previewUrl: params.previewUrl,
    thumbnailUrl: params.thumbnailUrl,
    downloadUrl: params.downloadUrl,
    sourcePageUrl: params.sourcePageUrl,
    provider: 'pixabay',
    license: PIXABAY_LICENSE_LABEL,
    durationSec: params.durationSec,
    width: params.width,
    height: params.height,
    aspectRatio: params.aspectRatio,
    safetyApproved: params.safetyApproved,
    safetyReason: params.safetyReason,
    safetyMethod: params.safetyMethod || 'tag_policy_filter',
  };
}
