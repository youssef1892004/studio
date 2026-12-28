/**
 * Muejam Studio — Phase 1 AI Creation Chat Helpers
 *
 * Pure mapping & formatting utilities connecting conversational briefs and
 * user attachments to CreativeBrainService, Asset Vision Analysis, and
 * CreativeAssetIntelligenceService without duplicating any AI pipeline.
 */

import type {
  CreativeAspectRatio,
  CreativeAvailableAssetInput,
  CreativeBriefInput,
  CreativeLanguage,
  CreativeProductionPlan,
} from '@/lib/creative-brain/types';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';
import type {
  AssetVisionAnalysis,
  CreationChatAttachment,
  CreationChatAttachmentRole,
} from '@/lib/types';

export const ALLOWED_CHAT_FILE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/*,.pdf,.txt,.md,.csv,.json,.docx,.pptx';

const DIRECT_LOCAL_IMAGE_PREFIXES = ['/images/', '/assets/', '/icons/', '/_next/'];

/**
 * Resolves any user-uploaded S3/Wasabi/CDN or local blob URL into a browser-safe
 * display URL using `/api/asset-proxy` or `/api/audio` so private S3 buckets
 * never trigger 403 Broken Image icons in desktop or mobile browsers.
 */
export function resolveChatMediaDisplayUrl(
  rawUrl: string | undefined | null,
  preferredLocalUrl?: string | null
): string {
  const local = (preferredLocalUrl || '').trim();
  if (local.startsWith('blob:') || local.startsWith('data:')) {
    return local;
  }

  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return local || '';

  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/api/asset-proxy') ||
    trimmed.startsWith('/api/audio')
  ) {
    return trimmed;
  }

  if (DIRECT_LOCAL_IMAGE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
    return trimmed;
  }

  if (trimmed.startsWith('studio-uploads/')) {
    return `/api/asset-proxy?url=${encodeURIComponent(`https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed}`)}`;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  return trimmed;
}

export function inferAttachmentCategoryAndRole(
  fileName: string,
  mimeType: string,
  preferredRole?: CreationChatAttachmentRole
): {
  mediaType: CreationChatAttachment['mediaType'];
  defaultRole: CreationChatAttachmentRole;
} {
  const mime = (mimeType || '').toLowerCase();
  const ext = (fileName.split('.').pop() || '').toLowerCase();

  let mediaType: CreationChatAttachment['mediaType'] = 'reference';
  if (mime.startsWith('image/')) {
    mediaType = 'image';
  } else if (mime.startsWith('video/')) {
    mediaType = 'video';
  } else if (mime.startsWith('audio/')) {
    mediaType = 'audio';
  } else if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    mediaType = 'image';
  } else if (['mp4', 'mov', 'webm', 'mkv'].includes(ext)) {
    mediaType = 'video';
  } else if (['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(ext)) {
    mediaType = 'audio';
  }

  let defaultRole: CreationChatAttachmentRole = preferredRole || 'supporting_visual';
  if (!preferredRole) {
    if (mediaType === 'image') {
      defaultRole = /logo|brand|mark/i.test(fileName) ? 'logo' : 'supporting_visual';
    } else if (mediaType === 'video') {
      defaultRole = 'main_footage';
    } else if (mediaType === 'audio') {
      defaultRole = /music|bgm|track/i.test(fileName) ? 'music' : 'voiceover';
    } else {
      defaultRole = 'reference';
    }
  }

  return { mediaType, defaultRole };
}

export function mapAttachmentRoleFromVision(
  analysis: AssetVisionAnalysis,
  currentRole: CreationChatAttachmentRole
): CreationChatAttachmentRole {
  if (currentRole === 'logo') return 'logo';
  if (analysis.detectedRole === 'logo' || analysis.detectedRole === 'brand') return 'logo';
  if (analysis.detectedRole === 'screenshot' || analysis.legacyRole === 'ui_screenshot') return 'ui_screenshot';
  if (analysis.detectedRole === 'product' || analysis.legacyRole === 'product_image') return 'product_image';
  return currentRole;
}

export async function readTextSnippetFromFile(file: File): Promise<string | undefined> {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isTextLike =
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    ['txt', 'md', 'markdown', 'csv', 'json'].includes(ext);

  if (!isTextLike) return undefined;
  try {
    const text = await file.text();
    return text.trim().slice(0, 2200) || undefined;
  } catch {
    return undefined;
  }
}

export interface AttachmentPreparationResult {
  availableAssets: CreativeAvailableAssetInput[];
  existingResolvedAssets: Record<string, ResolvedExternalAsset>;
  inferredBrandIdentity: {
    brandName?: string;
    logoUrl?: string;
    primaryColor?: string;
    accentColor?: string;
  };
  referenceNotes?: string;
  assetAnalysesMap: Record<string, AssetVisionAnalysis>;
}

export function prepareAssetsForCreativeBrain(
  attachments: CreationChatAttachment[]
): AttachmentPreparationResult {
  const ready = attachments.filter((a) => a.status !== 'error' && Boolean(a.url));
  const availableAssets: CreativeAvailableAssetInput[] = [];
  const existingResolvedAssets: Record<string, ResolvedExternalAsset> = {};
  const assetAnalysesMap: Record<string, AssetVisionAnalysis> = {};
  const referenceChunks: string[] = [];

  let inferredLogoUrl: string | undefined;
  let inferredBrandName: string | undefined;
  let inferredPrimaryColor: string | undefined;
  let inferredAccentColor: string | undefined;

  for (const att of ready) {
    const canonicalId = att.assetId || att.id;
    if (att.analysis) {
      assetAnalysesMap[canonicalId] = att.analysis;
      if (!inferredBrandName && att.analysis.brandName) {
        inferredBrandName = att.analysis.brandName;
      }
      if (!inferredPrimaryColor && att.analysis.dominantColors?.[0]) {
        inferredPrimaryColor = att.analysis.dominantColors[0];
      }
      if (!inferredAccentColor && att.analysis.dominantColors?.[1]) {
        inferredAccentColor = att.analysis.dominantColors[1];
      }
    }

    if (att.mediaType === 'image' || att.mediaType === 'video') {
      const mappedRole =
        att.role === 'logo' || att.role === 'product_image' || att.role === 'main_footage' || att.role === 'ui_screenshot'
          ? att.role
          : 'supporting_visual';

      if (att.role === 'logo' && att.mediaType === 'image' && !inferredLogoUrl) {
        inferredLogoUrl = att.url;
      }

      const aspectNote =
        att.role === 'logo'
          ? ` [Brand logo${att.mediaMetadata?.width && att.mediaMetadata?.height ? ` ${att.mediaMetadata.width}x${att.mediaMetadata.height}` : ''}: preserve original proportions with objectFit contain, do not crop or distort]`
          : att.mediaType === 'video' && att.mediaMetadata?.durationSec
            ? ` [Video ${att.mediaMetadata.durationSec.toFixed(1)}s${att.mediaMetadata.width && att.mediaMetadata.height ? ` ${att.mediaMetadata.width}x${att.mediaMetadata.height}` : ''}]`
            : '';

      const baseDescription =
        att.analysis?.description ||
        att.analysisSummaryEn ||
        `${att.mediaType === 'video' ? 'Uploaded video footage' : 'Uploaded image'} (${att.name}, role: ${mappedRole})`;

      const description = `${baseDescription}${aspectNote}`;

      availableAssets.push({
        id: canonicalId,
        name: att.name,
        mediaType: att.mediaType,
        role: mappedRole,
        description,
        url: att.url,
      });

      const resolvedObj: ResolvedExternalAsset = {
        assetId: canonicalId,
        url: att.url,
        mediaType: att.mediaType,
        name: att.name,
        title: att.name,
        provider: 'user_upload',
        layerRole: mappedRole === 'main_footage' ? 'atmospheric_backdrop' : 'replace_zone',
        ...(mappedRole === 'logo' ? { fit: 'contain' as const } : {}),
        ...(att.analysis?.primaryRegion ? { primaryRegion: att.analysis.primaryRegion } : {}),
        ...(att.analysis?.suggestedFocusRegion
          ? { suggestedFocusRegion: att.analysis.suggestedFocusRegion }
          : {}),
        ...(att.analysis?.readability ? { readability: att.analysis.readability } : {}),
      };
      existingResolvedAssets[canonicalId] = resolvedObj;
      if (att.id !== canonicalId) {
        existingResolvedAssets[att.id] = resolvedObj;
      }
      if (att.mediaType === 'video' && att.mediaMetadata?.videoStyleProfile) {
        const prof = att.mediaMetadata.videoStyleProfile as any;
        referenceChunks.push(
          `Uploaded video "${att.name}" style analysis: styleFamily=${prof?.visualStyle?.styleFamily || 'general'}, pacing=${prof?.visualStyle?.motionLanguage?.character || 'balanced'}, duration=${att.mediaMetadata.durationSec || 0}s.`
        );
      }
    } else if (att.mediaType === 'audio') {
      referenceChunks.push(
        `User attached audio asset "${att.name}" (role: ${att.role}, url: ${att.url}). Align audio/narration direction accordingly.`
      );
      availableAssets.push({
        id: canonicalId,
        name: att.name,
        mediaType: 'audio',
        role: att.role === 'music' ? 'other' : 'voiceover',
        description: `Uploaded audio (${att.name})`,
        url: att.url,
      });
    } else {
      const snippet = att.extractedTextSnippet ? ` Content excerpt: ${att.extractedTextSnippet.slice(0, 900)}` : '';
      referenceChunks.push(`Reference document "${att.name}" attached by user.${snippet}`);
    }
  }

  return {
    availableAssets,
    existingResolvedAssets,
    inferredBrandIdentity: {
      brandName: inferredBrandName,
      logoUrl: inferredLogoUrl,
      primaryColor: inferredPrimaryColor,
      accentColor: inferredAccentColor,
    },
    referenceNotes: referenceChunks.length > 0 ? referenceChunks.join('\n') : undefined,
    assetAnalysesMap,
  };
}

export interface BuildChatBriefParams {
  projectId: string;
  projectTitle?: string;
  briefText: string;
  attachments: CreationChatAttachment[];
  durationSec?: number;
  aspectRatio?: CreativeAspectRatio;
  language?: CreativeLanguage;
  targetAudience?: string;
  videoPurpose?: string;
  brandName?: string;
  primaryColor?: string;
  accentColor?: string;
  previousPlan?: CreativeProductionPlan | null;
  revisionFeedback?: string;
}

export function buildCreativeBriefFromChat(params: BuildChatBriefParams): {
  input: CreativeBriefInput;
  preparedAssets: AttachmentPreparationResult;
} {
  const preparedAssets = prepareAssetsForCreativeBrain(params.attachments);

  const combinedBriefSections = [params.briefText.trim()];
  if (params.previousPlan && params.revisionFeedback?.trim()) {
    combinedBriefSections.push(
      `\nRevision request for existing concept "${params.previousPlan.title}" (${params.previousPlan.scenes.length} scenes): ${params.revisionFeedback.trim()}`
    );
  }

  const combinedBrief = combinedBriefSections.join('\n').trim();
  const refNotesParts: string[] = [];
  if (preparedAssets.referenceNotes) refNotesParts.push(preparedAssets.referenceNotes);

  const input: CreativeBriefInput = {
    brief: combinedBrief,
    targetAudience: params.targetAudience?.trim() || 'Target audience implied by brief and brand context',
    videoPurpose: params.videoPurpose?.trim() || 'brand_story',
    language: params.language || 'auto',
    durationSec: Math.max(5, Math.min(300, Number(params.durationSec) || 30)),
    platform:
      params.aspectRatio === '9:16'
        ? 'instagram_reels'
        : params.aspectRatio === '1:1'
          ? 'instagram'
          : 'youtube',
    aspectRatio: params.aspectRatio || '16:9',
    brandIdentity: {
      brandName: params.brandName?.trim() || preparedAssets.inferredBrandIdentity.brandName || params.projectTitle,
      primaryColor: params.primaryColor?.trim() || preparedAssets.inferredBrandIdentity.primaryColor,
      accentColor: params.accentColor?.trim() || preparedAssets.inferredBrandIdentity.accentColor,
      logoUrl: preparedAssets.inferredBrandIdentity.logoUrl,
    },
    visualPreferences: refNotesParts.length > 0 ? { referenceNotes: refNotesParts.join('\n\n') } : undefined,
    availableAssets: preparedAssets.availableAssets.length > 0 ? preparedAssets.availableAssets : undefined,
    projectId: params.projectId,
  };

  return { input, preparedAssets };
}

/**
 * Deterministic client-side idempotency key builder (browser + Node safe, zero randomness).
 * Identical logical actions produce the exact same key so double-clicks, rapid retries,
 * and concurrent submissions coalesce cleanly on the backend, while intentional
 * regenerations pass a new `revisionNonce`.
 */
export function computeStableChatIdempotencyKey(params: {
  scope: 'plan' | 'prod' | 'studio_plan';
  projectId: string;
  primaryText: string;
  attachmentKeys?: string[];
  settingsKey?: string;
  revisionNonce?: number | string;
}): string {
  const canonical = JSON.stringify({
    s: params.scope,
    p: (params.projectId || '').trim().toLowerCase(),
    t: (params.primaryText || '').trim().replace(/\s+/g, ' '),
    a: [...(params.attachmentKeys || [])].sort(),
    k: params.settingsKey || '',
    r: params.revisionNonce ?? 0,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `idem_${params.scope}_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export interface FriendlySceneSummary {
  sceneNumber: number;
  sceneId: string;
  durationSec: number;
  headline: string;
  narrativeRole: string;
  visualStory: string;
  narrationText: string;
  cameraAndMood: string;
  transitionNote: string;
  assetCount: number;
}

export interface FriendlyStoryboardView {
  planId: string;
  title: string;
  logline: string;
  creativeConcept: string;
  totalDurationSec: number;
  aspectRatio: CreativeAspectRatio;
  languageLabel: string;
  paletteSwatches: string[];
  pacingProfile: string;
  scenes: FriendlySceneSummary[];
}

function formatLocalizedPacing(rawPacing: string | undefined, uiLocale: 'ar' | 'en'): string {
  const val = (rawPacing || '').trim();
  if (!val) return uiLocale === 'ar' ? 'متوازن' : 'Balanced';
  if (uiLocale === 'en') return val;
  const low = val.toLowerCase();
  if (low.includes('fast') || low.includes('snappy') || low.includes('dynamic') || low.includes('energetic')) {
    return 'إيقاع سريع وحيوي';
  }
  if (low.includes('slow') || low.includes('calm') || low.includes('cinematic') || low.includes('reflective')) {
    return 'إيقاع سينمائي هادئ';
  }
  if (low.includes('moderate') || low.includes('balanced') || low.includes('steady') || low.includes('progressive')) {
    return 'إيقاع متوازن متدرج';
  }
  return val;
}

export function buildFriendlyStoryboardView(
  plan: CreativeProductionPlan,
  uiLocale: 'ar' | 'en'
): FriendlyStoryboardView {
  const pal = plan.creativeDirection.colorStrategy.palette;
  const swatches = [pal.primary, pal.secondary, pal.accent, pal.background].filter(Boolean);

  const languageLabel =
    plan.language === 'ar'
      ? uiLocale === 'ar'
        ? 'العربية'
        : 'Arabic'
      : plan.language === 'en'
        ? uiLocale === 'ar'
          ? 'الإنجليزية'
          : 'English'
        : uiLocale === 'ar'
          ? 'ثنائي اللغة'
          : 'Bilingual';

  return {
    planId: plan.planId,
    title: plan.title,
    logline: plan.logline,
    creativeConcept: plan.creativeDirection.overallCreativeConcept,
    totalDurationSec: plan.totalDurationSec,
    aspectRatio: plan.aspectRatio,
    languageLabel,
    paletteSwatches: swatches,
    pacingProfile: formatLocalizedPacing(plan.creativeDirection.editingRhythm.pacingProfile, uiLocale),
    scenes: (plan.scenes || []).map((sc) => ({
      sceneNumber: sc.sceneNumber,
      sceneId: sc.sceneId,
      durationSec: sc.durationSec,
      headline: sc.textAndTypography?.headline?.text || sc.narrativeRole,
      narrativeRole: sc.narrativeRole,
      visualStory: sc.visualConcept,
      narrationText: sc.audioInstructions?.narration?.spokenScript || sc.objective,
      cameraAndMood: sc.cameraMovement?.movementType || sc.layoutDecisions?.compositionApproach,
      transitionNote: sc.transitionToNext?.type || '',
      assetCount: sc.requiredAssets?.length || 0,
    })),
  };
}
