/**
 * Muejam Studio — Classic AI Director Creation Chat Adapter
 *
 * Client & server safe helpers bridging Creation Chat's attachments, friendly
 * storyboard summaries, and Remotion preview containers to the existing
 * Classic AI Director pipeline without duplicating or merging pipelines.
 */

import type {
  ClassicDirectorProductionSnapshot,
  CreationChatAttachment,
} from '@/lib/types';
import type { CreativeAspectRatio } from '@/lib/creative-brain/types';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import type { FriendlySceneSummary, FriendlyStoryboardView } from './chat-helpers';

export interface ClassicDirectorAssetInput {
  id: string;
  name: string;
  url: string;
  mediaType: 'image' | 'video' | 'audio';
  role:
    | 'logo'
    | 'product_image'
    | 'main_footage'
    | 'supporting_visual'
    | 'ui_screenshot'
    | 'background_music';
  required?: boolean;
  reusable?: boolean;
  visionAnalysis?: any;
  visionStatus?: 'idle' | 'analyzing' | 'completed' | 'failed' | 'skipped';
}

const ASPECT_RATIO_DIMENSIONS: Record<'16:9' | '9:16' | '1:1', { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
};

/**
 * Extracts user-uploaded background music audio from chat attachments (usable by either engine).
 */
export function extractUserMusicAttachment(
  attachments: CreationChatAttachment[]
): { url: string; name: string; durationSec?: number } | null {
  const ready = (attachments || []).filter((a) => a.status === 'ready' && Boolean(a.url));
  const explicitMusic =
    ready.find((a) => a.mediaType === 'audio' && a.role === 'music') ||
    ready.find((a) => a.mediaType === 'audio' && /music|bed|bgm|track|soundtrack/i.test(`${a.name} ${a.role}`)) ||
    ready.find((a) => a.mediaType === 'audio');

  if (!explicitMusic?.url) return null;
  return {
    url: explicitMusic.url,
    name: explicitMusic.name || 'Background Music',
    durationSec: explicitMusic.mediaMetadata?.durationSec,
  };
}

/**
 * Maps Creation Chat attachments into PreGenBrandAsset[] entries consumed by Classic AI Director.
 */
export function mapChatAttachmentsToBrandAssets(
  attachments: CreationChatAttachment[]
): ClassicDirectorAssetInput[] {
  const out: ClassicDirectorAssetInput[] = [];
  for (const att of attachments || []) {
    if (att.status !== 'ready' || !att.url || att.mediaType === 'reference') continue;

    let mappedRole: ClassicDirectorAssetInput['role'] = 'supporting_visual';
    if (att.role === 'logo') mappedRole = 'logo';
    else if (att.role === 'product_image') mappedRole = 'product_image';
    else if (att.role === 'ui_screenshot') mappedRole = 'ui_screenshot';
    else if (att.role === 'main_footage') mappedRole = 'main_footage';
    else if (att.role === 'music' || att.mediaType === 'audio') mappedRole = 'background_music';

    const analysis = att.analysis;
    out.push({
      id: att.assetId || att.id,
      name: att.name,
      url: att.url,
      mediaType: att.mediaType,
      role: mappedRole,
      required: mappedRole === 'logo' || mappedRole === 'product_image' || mappedRole === 'ui_screenshot',
      reusable: mappedRole === 'logo',
      visionStatus: analysis ? 'completed' : 'idle',
      visionAnalysis: analysis
        ? {
            description: analysis.description,
            style: analysis.composition?.framing || 'visual',
            suggestedStage:
              att.role === 'logo'
                ? 'cta'
                : att.role === 'ui_screenshot' || att.role === 'product_image'
                  ? 'core_explanation'
                  : 'hook',
            categories: analysis.categories,
            semanticTags: analysis.semanticTags,
            brandName: analysis.brandName,
            extractedText: analysis.extractedText,
            aspectRatio: att.mediaMetadata?.aspectRatio || analysis.aspectRatio,
            confidence: analysis.confidence ?? 0.9,
            suggestedUsageRationale: analysis.description,
          }
        : undefined,
    });
  }
  return out;
}

/**
 * Formats a Classic AI Director plan into the same clean user-facing StoryboardApprovalCard
 * structure without exposing internal provider/model details.
 */
export function buildFriendlyClassicStoryboardView(
  plan: Record<string, any>,
  uiLocale: 'ar' | 'en'
): FriendlyStoryboardView {
  const isAr = uiLocale === 'ar';
  const rawScenes: any[] = Array.isArray(plan?.scenes) ? plan.scenes : [];
  const palette = plan?.styleTokens?.palette || {};
  const swatches = [palette.primary, palette.secondary, palette.accent, palette.background].filter(
    (c): c is string => typeof c === 'string' && c.trim().length > 0
  );

  const lang = String(plan?.language || (isAr ? 'ar' : 'en')).toLowerCase();
  const languageLabel =
    lang === 'ar'
      ? isAr
        ? 'العربية'
        : 'Arabic'
      : lang === 'en'
        ? isAr
          ? 'الإنجليزية'
          : 'English'
        : isAr
          ? 'ثنائي اللغة'
          : 'Bilingual';

  const aspect: CreativeAspectRatio =
    plan?.aspectRatio === '9:16' || plan?.aspectRatio === '1:1' ? plan.aspectRatio : '16:9';

  const scenes: FriendlySceneSummary[] = rawScenes.map((sc, idx) => ({
    sceneNumber: Number(sc?.order ?? idx) + 1,
    sceneId: String(sc?.sceneId || `scene_${idx + 1}`),
    durationSec: Number(sc?.duration) || 5,
    headline: String(sc?.headlineText || sc?.name || (isAr ? `المشهد ${idx + 1}` : `Scene ${idx + 1}`)),
    narrativeRole: String(sc?.narrativeStage || sc?.name || ''),
    visualStory: String(sc?.visualPrompt || sc?.captionText || ''),
    narrationText: String(sc?.scriptSegment || sc?.voiceoverText || ''),
    cameraAndMood: String(sc?.visualDesign?.compositionLayout || sc?.visualAssetType || ''),
    transitionNote: String(sc?.transitionToNext?.presetId || ''),
    assetCount: sc?.assetManifest?.selectedAssets?.length
      ? sc.assetManifest.selectedAssets.length
      : sc?.assetSlot?.defaultAssetUrl
        ? 1
        : 0,
  }));

  return {
    planId: String(plan?.planId || ''),
    title: String(plan?.title || (isAr ? 'خطة الفيديو' : 'Video Storyboard')),
    logline: String(plan?.aiMetadata?.generationPrompt || plan?.aiMetadata?.creativeDirection || ''),
    creativeConcept: String(
      plan?.aiMetadata?.creativeDirection ||
        (isAr
          ? 'خطة مشاهد متتابعة مبنية على مسار الإخراج الكلاسيكي وجدولة التايملاين المباشرة.'
          : 'Structured scene-by-scene storyboard designed for timeline-first production.')
    ),
    totalDurationSec: Number(plan?.totalDuration ?? plan?.targetDuration) || scenes.reduce((s, x) => s + x.durationSec, 0),
    aspectRatio: aspect,
    languageLabel,
    paletteSwatches: swatches.length > 0 ? swatches : ['#0062A8', '#0084D6', '#0B0F19'],
    pacingProfile: String(plan?.stylePreset || (isAr ? 'سينمائي' : 'Cinematic')),
    scenes,
  };
}

/**
 * Builds the container MotionGraphicsDocument consumed by RemotionPlayerBridge and
 * RemotionWebExportCard when rendering a Classic AI Director production via ProjectToRemotionAdapter.
 */
export function buildClassicPreviewDocument(
  production: ClassicDirectorProductionSnapshot
): MotionGraphicsDocument {
  const dims =
    ASPECT_RATIO_DIMENSIONS[production.aspectRatio] || ASPECT_RATIO_DIMENSIONS['16:9'];
  const bg = production.styleTokens?.palette?.background || '#0B0F19';
  const primary = production.styleTokens?.palette?.primary || '#0062A8';
  const accent = production.styleTokens?.palette?.accent || '#0084D6';

  return {
    version: '1.0',
    id: `classic_preview_${production.planId}`,
    name: production.title || 'Classic AI Director Video',
    description: production.title || '',
    aspectRatio: production.aspectRatio,
    width: dims.width,
    height: dims.height,
    fps: 30,
    duration: Math.max(1, Number(production.totalDuration) || 15),
    backgroundColor: bg,
    backgroundType: 'solid',
    styleTokens: {
      primaryColor: primary,
      accentColor: accent,
      backgroundColor: bg,
      textColor: '#F8FAFC',
      fontFamily: production.styleTokens?.typography?.headlineFont || 'Cairo, sans-serif',
      borderRadius: 12,
    },
    elements: [],
  };
}
