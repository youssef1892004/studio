import crypto from 'crypto';
import { normalizeNarrationControlsForModel } from '@/lib/voice/egyptian-voice-catalog';
import { defaultMaleArabicVoice } from '@/lib/director/voice-profiles';
import type { NarrationControlSettings } from '@/lib/types';

export const DIRECTOR_FLUX_MODEL_ID = 'black-forest-labs/FLUX-2-klein-4b';

export const DIRECTOR_FLUX_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768, height: 1344 },
  '4:3': { width: 1152, height: 864 },
  '3:4': { width: 864, height: 1152 },
  '21:9': { width: 1536, height: 640 },
};

export function sanitizeDirectorS3Segment(value: string | undefined, fallback: string): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function computeDirectorNarrationFingerprint(params: {
  text: string;
  voiceId?: string;
  narrationControls?: NarrationControlSettings;
}): string {
  const normalizedText = String(params.text || '').trim().replace(/\s+/g, ' ');
  if (!normalizedText) return 'empty';
  const effectiveVoiceId = (params.voiceId || defaultMaleArabicVoice.voiceId).trim();
  const modelId = params.narrationControls?.modelId || 'eleven_multilingual_v2';
  const norm = normalizeNarrationControlsForModel(params.narrationControls || {}, modelId);
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        v: 1,
        text: normalizedText,
        voiceId: effectiveVoiceId,
        modelId: norm.modelId,
        languageCode: norm.languageCode || null,
        voiceSettings: norm.voiceSettings,
      })
    )
    .digest('hex')
    .slice(0, 24);
}

export function buildDirectorFluxPrompt(rawScene: {
  visualPrompt?: string;
  name?: string;
}): string {
  return `${rawScene.visualPrompt || rawScene.name || 'modern software video editing workspace'}, professional clean aesthetic, minimalist design, high resolution, 8k quality, sharp focus --no explosions, fire, sci-fi cyborg, distorted faces`;
}

export function computeDirectorVisualPromptFingerprint(params: {
  visualPrompt?: string;
  sceneName?: string;
  aspectRatio?: string;
  model?: string;
}): string {
  const promptForGen = buildDirectorFluxPrompt({
    visualPrompt: params.visualPrompt,
    name: params.sceneName,
  })
    .trim()
    .replace(/\s+/g, ' ');
  const ratioKey = (params.aspectRatio || '16:9').trim();
  const dims = DIRECTOR_FLUX_DIMENSIONS[ratioKey] || DIRECTOR_FLUX_DIMENSIONS['16:9'];
  const model = params.model || DIRECTOR_FLUX_MODEL_ID;
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        v: 1,
        prompt: promptForGen,
        size: `${dims.width}x${dims.height}`,
        model,
      })
    )
    .digest('hex')
    .slice(0, 24);
}

export function computeDirectorScenePlanFingerprint(params: {
  sceneId: string;
  sceneIndex: number;
  rawScene: any;
  aspectRatio: string;
  narrationFingerprint: string;
  visualPromptFingerprint: string;
  referenceStyleStrength?: string;
  brandKey?: string;
}): string {
  const r = params.rawScene || {};
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        v: 2,
        sceneId: params.sceneId,
        sceneIndex: params.sceneIndex,
        name: r.name || '',
        narrativeStage: r.narrativeStage || '',
        narrativePurpose: r.narrativePurpose || '',
        relationshipToPrevious: r.relationshipToPrevious || '',
        relationshipToNext: r.relationshipToNext || '',
        uniqueVisualConcept: r.uniqueVisualConcept || '',
        durationRationale: r.durationRationale || '',
        shotContinuity: r.shotContinuity || '',
        duration: Number(r.duration) || 0,
        headlineText: r.headlineText || '',
        captionText: r.captionText || '',
        visualAssetType: r.visualAssetType || '',
        assignedAssetId: r.assignedAssetId || null,
        motionKind: r.motionKind || null,
        visualDesign: r.visualDesign || null,
        searchKeywords: Array.isArray(r.searchKeywords) ? r.searchKeywords : [],
        soundEffects: Array.isArray(r.soundEffects) ? r.soundEffects : [],
        aspectRatio: params.aspectRatio,
        narrationFingerprint: params.narrationFingerprint,
        visualPromptFingerprint: params.visualPromptFingerprint,
        referenceStyleStrength: params.referenceStyleStrength || 'balanced',
        brandKey: params.brandKey || '',
      })
    )
    .digest('hex')
    .slice(0, 24);
}

export function buildDeterministicDirectorAssetKey(params: {
  projectId?: string;
  jobId?: string;
  sceneId: string;
  operation: 'tts' | 'flux-image';
  contentFingerprint: string;
  extension: string;
}): string {
  const safeProject = sanitizeDirectorS3Segment(
    params.projectId,
    '00000000-0000-0000-0000-000000000000'
  );
  const safeJob = sanitizeDirectorS3Segment(params.jobId, 'sync');
  const safeScene = sanitizeDirectorS3Segment(params.sceneId, 'scene');
  const safeFp = sanitizeDirectorS3Segment(params.contentFingerprint, 'fp');
  const safeExt = sanitizeDirectorS3Segment(
    params.extension,
    params.operation === 'tts' ? 'mp3' : 'png'
  ).toLowerCase();
  return `studio-uploads/${safeProject}/scene-director/${safeJob}/${safeScene}/${params.operation}-${safeFp}.${safeExt}`;
}
