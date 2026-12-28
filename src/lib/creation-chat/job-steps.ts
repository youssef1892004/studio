/**
 * Muejam Studio — Shared Creation Chat Job Step Definitions & Progress Calculators
 *
 * Used identically by Server Background Workers and Client Chat UI so only
 * genuinely executed operations appear with honest progress and start/end timestamps.
 */

import type {
  CreationAIEngine,
  CreationJobStep,
  CreationJobStepKey,
  CreationProductionJobType,
} from '@/lib/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';

export const CREATION_STEP_LABELS: Record<
  CreationJobStepKey,
  { ar: string; en: string }
> = {
  understanding_brief: {
    ar: 'جاري التفكير وفهم فكرتك',
    en: 'Understanding your brief & goals',
  },
  analyzing_attachments: {
    ar: 'جاري تحليل الملفات المرفقة',
    en: 'Preparing & mapping attached files',
  },
  building_creative_vision: {
    ar: 'جاري بناء الرؤية الإبداعية',
    en: 'Building the creative vision',
  },
  designing_storyboard: {
    ar: 'جاري تصميم الـ Storyboard والمشاهد',
    en: 'Designing storyboard & scenes',
  },
  searching_visual_assets: {
    ar: 'جاري البحث عن الأصول البصرية المناسبة',
    en: 'Searching & ranking visual assets',
  },
  preparing_scenes: {
    ar: 'جاري تجهيز المشاهد',
    en: 'Preparing scene layers',
  },
  motion_and_camera: {
    ar: 'جاري تنفيذ الأنيميشن وحركة الكاميرا',
    en: 'Directing motion & camera curves',
  },
  generating_voiceover: {
    ar: 'جاري إنشاء التعليق الصوتي',
    en: 'Generating voiceover narration',
  },
  generating_sfx: {
    ar: 'جاري إنشاء المؤثرات الصوتية',
    en: 'Generating sound effects',
  },
  syncing_audio: {
    ar: 'جاري مزامنة الصوت مع المشاهد',
    en: 'Synchronizing audio with scenes',
  },
  assembling_video: {
    ar: 'جاري تجميع الفيديو',
    en: 'Assembling video composition',
  },
  preparing_preview: {
    ar: 'جاري تجهيز المعاينة والتصدير',
    en: 'Preparing preview & export',
  },
};

export function createPendingStep(key: CreationJobStepKey): CreationJobStep {
  const labels = CREATION_STEP_LABELS[key];
  return {
    key,
    labelAr: labels.ar,
    labelEn: labels.en,
    status: 'pending',
  };
}

export function buildInitialJobSteps(
  jobType: CreationProductionJobType,
  context: {
    engine?: CreationAIEngine;
    pipelineMode?: 'standard' | 'progressive_live';
    hasAttachments?: boolean;
    plan?: CreativeProductionPlan | null;
    classicPlan?: Record<string, any> | null;
    briefInput?: { durationSec?: number; language?: string; brief?: string } | null;
    includeStockMedia?: boolean;
    includeSfx?: boolean;
    generateVoiceover?: boolean;
  }
): CreationJobStep[] {
  const isClassic = context.engine === 'classic_director';

  if (jobType === 'creative_analysis') {
    const keys: CreationJobStepKey[] = ['understanding_brief'];
    if (context.hasAttachments) {
      keys.push('analyzing_attachments');
    }
    keys.push('building_creative_vision', 'designing_storyboard');
    return keys.map(createPendingStep);
  }

  if (jobType === 'studio_director_generation') {
    const keys: CreationJobStepKey[] = [
      'understanding_brief',
      'analyzing_attachments',
      'designing_storyboard',
    ];
    if (context.generateVoiceover !== false) {
      keys.push('generating_voiceover');
    }
    keys.push('motion_and_camera', 'assembling_video');
    return keys.map(createPendingStep);
  }

  if (isClassic) {
    const classicScenes: any[] = Array.isArray(context.classicPlan?.scenes) ? context.classicPlan.scenes : [];
    const needsVoiceover =
      context.generateVoiceover !== false &&
      classicScenes.some((s) => Boolean(String(s?.scriptSegment || s?.voiceoverText || '').trim()));
    const needsSfx =
      context.includeSfx !== false &&
      classicScenes.some((s) => (s?.audioIntent?.soundEffects?.length || 0) > 0);
    const needsVisualSearch = context.includeStockMedia !== false;
    const hasMotionScene = classicScenes.some(
      (s) => s?.visualAssetType === 'motion' || s?.visualAssetType === 'scene' || Boolean(s?.motionGraphics)
    );

    const keys: CreationJobStepKey[] = [];
    if (needsVisualSearch) keys.push('searching_visual_assets');
    keys.push('preparing_scenes');
    if (needsVoiceover) keys.push('generating_voiceover');
    if (needsSfx) keys.push('generating_sfx');
    if (hasMotionScene) keys.push('motion_and_camera');
    if (needsVoiceover || needsSfx) keys.push('syncing_audio');
    keys.push('assembling_video', 'preparing_preview');
    return keys.map(createPendingStep);
  }

  if (context.pipelineMode === 'progressive_live' && !context.plan) {
    const keys: CreationJobStepKey[] = ['understanding_brief'];
    if (context.hasAttachments) {
      keys.push('analyzing_attachments');
    }
    keys.push('building_creative_vision', 'designing_storyboard');
    const needsVisualSearch = context.includeStockMedia !== false;
    const needsVoiceover = context.generateVoiceover !== false;
    const needsSfx = context.includeSfx !== false;
    if (needsVisualSearch) keys.push('searching_visual_assets');
    keys.push('preparing_scenes');
    if (needsVoiceover) keys.push('generating_voiceover');
    if (needsSfx) keys.push('generating_sfx');
    keys.push('motion_and_camera');
    if (needsVoiceover || needsSfx) keys.push('syncing_audio');
    keys.push('assembling_video', 'preparing_preview');
    return keys.map(createPendingStep);
  }

  const scenes = context.plan?.scenes || [];
  const needsVoiceover =
    context.generateVoiceover !== false &&
    scenes.some(
      (s) =>
        s.audioInstructions?.narration?.hasVoiceover &&
        Boolean(s.audioInstructions?.narration?.spokenScript?.trim())
    );
  const needsSfx =
    context.includeSfx !== false &&
    scenes.some((s) => (s.audioInstructions?.soundEffects?.length || 0) > 0);
  const needsVisualSearch = context.includeStockMedia !== false;

  const keys: CreationJobStepKey[] = [];
  if (needsVisualSearch) {
    keys.push('searching_visual_assets');
  }
  keys.push('preparing_scenes');
  if (needsVoiceover) {
    keys.push('generating_voiceover');
  }
  if (needsSfx) {
    keys.push('generating_sfx');
  }
  keys.push('motion_and_camera');
  if (needsVoiceover || needsSfx) {
    keys.push('syncing_audio');
  }
  keys.push('assembling_video', 'preparing_preview');

  return keys.map(createPendingStep);
}

export function computeOverallJobProgress(steps: CreationJobStep[]): number {
  if (!steps.length) return 0;
  let units = 0;
  for (const s of steps) {
    if (s.status === 'completed') {
      units += 1;
    } else if (s.status === 'running') {
      const inner = typeof s.progressPercent === 'number' ? Math.max(0, Math.min(99, s.progressPercent)) : 0;
      units += inner / 100;
    }
  }
  return Math.round((units / steps.length) * 100);
}
