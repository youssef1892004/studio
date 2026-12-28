import { v4 as uuidv4 } from 'uuid';
import {
  ASPECT_RATIO_PRESETS,
  type AppliedCreativeBrainRecord,
  type AppliedCreativeBrainSceneSummary,
  type AssetSlot,
  type NarrativeStage,
  type ProjectAIMetadata,
  type SharedStyleTokens,
  type StudioBlock,
  type TimelineItem,
  type TimelineLayer,
  type VideoSceneDefinition,
} from '@/lib/types';
import { validateScenesAndSlots } from '@/lib/asset-slots';
import {
  normalizeCreativeBrainPlan,
  type CreativeAssetDecision,
  type CreativePlanContractResult,
} from '@/lib/creative-plan-contract';
import type { MotionElement, MotionGraphicsDocument, MotionKeyframe } from '@/lib/motion-graphics/types';
import { validateCreativeProductionPlan } from './validator';
import type {
  CreativeAspectRatio,
  CreativeAvailableAssetInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from './types';
import type {
  CompiledAssetBinding,
  CompiledCreativeProject,
  CompiledSceneResult,
  ResolvedExternalAsset,
} from './compiler/types';

export type CreativeBrainApplyUIState =
  | 'no_plan'
  | 'plan_generated'
  | 'resolving_assets'
  | 'ready'
  | 'applying'
  | 'applied'
  | 'partially_applicable'
  | 'failed';

export type CreativeBrainInsertionMode = 'append' | 'replace';

export interface CreativeBrainUnsupportedWarning {
  code: string;
  sceneId?: string;
  sceneNumber?: number;
  message: string;
}

export interface CreativeBrainInvalidAssetRef {
  sceneId: string;
  sceneNumber: number;
  assetRequirementId: string;
  reference: string;
  reason: string;
}

export type ExportReadinessStatus = 'ready' | 'ready_with_warnings' | 'blocked_critical';

export type HonestSceneReadinessStatus =
  | 'provisional'
  | 'ready'
  | 'ready_with_optional_degradation'
  | 'blocked_critical';

export interface ExportReadinessBlocker {
  code: string;
  sceneId: string;
  sceneNumber: number;
  requirementId?: string;
  message: string;
}

export interface CreativeBrainExportReadiness {
  status: ExportReadinessStatus;
  ready: boolean;
  criticalBlockers: ExportReadinessBlocker[];
  warnings: CreativeBrainUnsupportedWarning[];
}

export interface CreativeBrainSceneReadiness {
  sceneId: string;
  sceneNumber: number;
  title: string;
  durationSec: number;
  applicable: boolean;
  timelineInsertable: boolean;
  readinessStatus: HonestSceneReadinessStatus;
  criticalBlockers: ExportReadinessBlocker[];
  skipReason?: string;
  resolvedAssets: number;
  unresolvedAssets: number;
  unresolvedRequiredAssets: number;
  warnings: CreativeBrainUnsupportedWarning[];
  invalidReferences: CreativeBrainInvalidAssetRef[];
}

export interface CreativeBrainValidationIssue {
  code: string;
  path: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface CreativeBrainTimelineReadiness {
  uiState: CreativeBrainApplyUIState;
  planValid: boolean;
  compiledValid: boolean;
  validationIssues?: CreativeBrainValidationIssue[];
  isWritable: boolean;
  alreadyApplied: boolean;
  sameExactRevision: boolean;
  existingApplication?: AppliedCreativeBrainRecord | null;
  totalScenes: number;
  applicableSceneCount: number;
  skippedSceneCount: number;
  resolvedAssetsCount: number;
  unresolvedAssetsCount: number;
  unresolvedRequiredCount: number;
  totalPlannedDurationSec: number;
  unsupportedWarnings: CreativeBrainUnsupportedWarning[];
  invalidAssetReferences: CreativeBrainInvalidAssetRef[];
  sceneReports: CreativeBrainSceneReadiness[];
  existingTimelineHasContent: boolean;
  existingTimelineEndSec: number;
  timelineInsertable: boolean;
  exportReadiness: CreativeBrainExportReadiness;
  canApply: boolean;
  canApplyPartial: boolean;
  disableReasonAr?: string;
  disableReasonEn?: string;
  planApplicationKey: string;
}

export interface EvaluateCreativeBrainReadinessInput {
  plan: CreativeProductionPlan | null | undefined;
  compiledProject: CompiledCreativeProject | null | undefined;
  availableAssets?: CreativeAvailableAssetInput[];
  customAssetUrls?: Record<string, string>;
  resolvedAssets?: Record<string, ResolvedExternalAsset>;
  existingItems?: TimelineItem[];
  existingLayers?: TimelineLayer[];
  existingCards?: StudioBlock[];
  activePresetId?: string;
  aiMetadata?: ProjectAIMetadata;
  insertionMode?: CreativeBrainInsertionMode;
  isWritable?: boolean;
  isGenerating?: boolean;
  isResolvingAssets?: boolean;
  isCompiling?: boolean;
  isApplying?: boolean;
  lastError?: string | null;
}

export interface MaterializeCreativeBrainInput {
  plan: CreativeProductionPlan;
  compiledProject: CompiledCreativeProject;
  projectId?: string;
  availableAssets?: CreativeAvailableAssetInput[];
  customAssetUrls?: Record<string, string>;
  resolvedAssets?: Record<string, ResolvedExternalAsset>;
  existingItems?: TimelineItem[];
  existingLayers?: TimelineLayer[];
  existingCards?: StudioBlock[];
  existingScenes?: VideoSceneDefinition[];
  existingSlots?: Record<string, AssetSlot>;
  existingStyleTokens?: SharedStyleTokens;
  activePresetId?: string;
  aiMetadata?: ProjectAIMetadata;
  insertionMode?: CreativeBrainInsertionMode;
  confirmReplaceExisting?: boolean;
  allowPartial?: boolean;
  allowDuplicateReapply?: boolean;
  isWritable?: boolean;
}

export interface MaterializeCreativeBrainResult {
  status:
    | 'applied'
    | 'partially_applied'
    | 'blocked'
    | 'duplicate_prevented'
    | 'confirmation_required'
    | 'forbidden';
  error?: string;
  readiness: CreativeBrainTimelineReadiness;
  timelineItems: TimelineItem[];
  layers: TimelineLayer[];
  manualLayerCount: number;
  scenes: VideoSceneDefinition[];
  assetSlots: Record<string, AssetSlot>;
  cards: StudioBlock[];
  styleTokens?: SharedStyleTokens;
  activePresetId: string;
  aiMetadata: ProjectAIMetadata;
  creativePlanContract?: CreativePlanContractResult;
  applicationRecord?: AppliedCreativeBrainRecord;
  appliedSceneIds: string[];
  appliedItemIds: string[];
  skippedScenes: Array<{ sceneId: string; sceneNumber: number; title: string; reason: string }>;
  warnings: string[];
  appliedRange: { startSec: number; endSec: number };
}

const SUPPORTED_MOTION_ELEMENT_TYPES = new Set<string>([
  'text',
  'shape',
  'card',
  'image',
  'video',
  'counter',
  'progress_bar',
  'progressBar',
  'badge',
  'divider',
  'region',
  'container',
  'icon',
  'waveform',
  'procedural_fx',
]);

const NATIVE_SUPPORTED_TRANSITIONS = new Set<string>([
  'cross_dissolve',
  'fade_black',
  'fade_white',
  'slide_left',
  'slide_right',
  'slide_up',
  'slide_down',
  'wipe_left',
  'wipe_right',
  'zoom_in',
  'zoom_out',
]);

const OVERLAP_EPSILON = 0.005;
const MIN_PLACED_CONTENT_DURATION_SEC = 0.05;

/**
 * Determines whether the Native Timeline genuinely has placed content (> 0.05s).
 * Never treats unplaced 0-second default StudioBlocks/cards as existing timeline content.
 */
export function hasPlacedTimelineContent(
  existingItems: TimelineItem[] = [],
  existingCards: StudioBlock[] = []
): { hasContent: boolean; timelineEndSec: number; placedItemCount: number } {
  const placedItems = (existingItems || []).filter(
    (item) => Number.isFinite(item?.duration) && (item.duration || 0) > MIN_PLACED_CONTENT_DURATION_SEC
  );
  const placedItemIds = new Set(placedItems.map((item) => item.id));
  const placedBlockIds = new Set(
    placedItems.map((item) => item.blockId).filter((id): id is string => Boolean(id))
  );
  const placedCards = (existingCards || []).filter((card) => {
    if (!card?.id) return false;
    const cardDur = Number((card as any).duration || 0);
    return (
      cardDur > MIN_PLACED_CONTENT_DURATION_SEC &&
      (placedBlockIds.has(card.id) || placedItemIds.has(card.id))
    );
  });
  const timelineEndSec = Number(
    placedItems
      .reduce(
        (max, item) => Math.max(max, Math.max(0, item.start || 0) + Math.max(0, item.duration || 0)),
        0
      )
      .toFixed(3)
  );
  const hasContent = placedItems.length > 0 || placedCards.length > 0;
  return { hasContent, timelineEndSec, placedItemCount: placedItems.length };
}

export function isValidTimelineMediaUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript):/i.test(trimmed)) return false;
  if (trimmed.startsWith('/api/asset-proxy')) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (trimmed.startsWith('blob:')) return trimmed.length > 5;
  if (trimmed.startsWith('data:')) {
    return /^data:(image|video|audio)\/[a-z0-9.+-]+/i.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function stableHashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeCreativeBrainApplicationKey(
  plan: CreativeProductionPlan,
  compiledProject: CompiledCreativeProject
): string {
  const fingerprint = {
    planId: plan.planId,
    aspectRatio: plan.aspectRatio,
    totalDurationSec: compiledProject.totalDurationSec,
    scenes: (compiledProject.scenes || []).map((sc) => ({
      sceneId: sc.sceneId,
      durationSec: sc.durationSec,
      elements: (sc.document?.elements || []).map((el) => ({
        id: el.id,
        type: el.type,
        x: el.x,
        y: el.y,
        text: el.text ?? el.content ?? '',
        src: (el as any).src || (el as any).mediaUrl || '',
      })),
      bindings: (sc.assetBindings || []).map((b) => ({
        req: b.assetRequirementId,
        url: b.resolvedUrl || '',
        mode: b.resolutionMode,
      })),
      voUrl: sc.audioSpec?.narration?.resolvedAudioUrl || '',
      sfxUrls: (sc.audioSpec?.soundEffects || []).map((s) => s.resolvedAudioUrl || ''),
    })),
    masterMusic: (compiledProject.masterTimelineItems || [])
      .filter((i) => i.type === 'music')
      .map((i) => i.audioUrl || i.url || ''),
  };
  return `cbapp_${stableHashString(JSON.stringify(fingerprint))}`;
}

export function isCreativeBrainPlanAlreadyApplied(
  plan: CreativeProductionPlan | null | undefined,
  compiledProject: CompiledCreativeProject | null | undefined,
  existingItems: TimelineItem[] = [],
  aiMetadata?: ProjectAIMetadata
): {
  alreadyApplied: boolean;
  sameExactRevision: boolean;
  applicationRecord: AppliedCreativeBrainRecord | null;
  matchingItemIds: string[];
} {
  if (!plan || !compiledProject) {
    return { alreadyApplied: false, sameExactRevision: false, applicationRecord: null, matchingItemIds: [] };
  }

  const currentItemIds = new Set((existingItems || []).map((item) => item.id));
  const candidates: AppliedCreativeBrainRecord[] = [];
  if (aiMetadata?.lastCreativeBrainApplication) {
    candidates.push(aiMetadata.lastCreativeBrainApplication);
  }
  if (Array.isArray(aiMetadata?.creativeBrainTimelineApplications)) {
    for (const entry of aiMetadata.creativeBrainTimelineApplications) {
      if (entry && !candidates.some((c) => c.applicationId === entry.applicationId)) {
        candidates.push(entry);
      }
    }
  }

  const expectedKey = computeCreativeBrainApplicationKey(plan, compiledProject);

  for (const record of candidates) {
    if (record.planId !== plan.planId) continue;
    const matchingItemIds = (record.timelineItemIds || []).filter((id) => currentItemIds.has(id));
    if (matchingItemIds.length === 0) continue;
    return {
      alreadyApplied: true,
      sameExactRevision: record.planApplicationKey === expectedKey,
      applicationRecord: record,
      matchingItemIds,
    };
  }

  return { alreadyApplied: false, sameExactRevision: false, applicationRecord: null, matchingItemIds: [] };
}

function mapCreativeAspectRatioToPresetId(
  aspectRatio: CreativeAspectRatio | string | undefined,
  fallbackPresetId = 'youtube'
): string {
  switch (aspectRatio) {
    case '9:16':
      return 'tiktok';
    case '1:1':
      return 'instagram';
    case '4:5':
      return 'portrait_4_5';
    case '16:9':
      return 'youtube';
    default:
      return fallbackPresetId;
  }
}

function mapPresetIdToAspectRatio(presetId?: string): string {
  const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) return '16:9';
  if (Math.abs(preset.ratio - 16 / 9) < 0.05) return '16:9';
  if (Math.abs(preset.ratio - 9 / 16) < 0.05) return '9:16';
  if (Math.abs(preset.ratio - 1) < 0.05) return '1:1';
  if (Math.abs(preset.ratio - 4 / 5) < 0.05) return '4:5';
  return `${preset.width}:${preset.height}`;
}

function mapNarrativeRoleToStage(role: string | undefined): NarrativeStage {
  const lower = String(role || '').toLowerCase();
  if (/hook|opening|attention/.test(lower)) return 'hook';
  if (/setup|problem|pain|challenge|context/.test(lower)) return 'problem';
  if (/solution|product|reveal|demo/.test(lower)) return 'solution';
  if (/proof|metric|result|evidence|testimonial/.test(lower)) return 'proof';
  if (/climax|peak/.test(lower)) return 'climax';
  if (/payoff|benefit/.test(lower)) return 'payoff';
  if (/cta|closing|outro|action|brand/.test(lower)) return 'cta';
  return 'core_explanation';
}

function mapTransitionPresetToNative(
  originalType: string | undefined,
  pattern: string | undefined
): { presetId: string; approximated: boolean } {
  const candidate = String(pattern || originalType || 'cross_dissolve').toLowerCase();
  if (NATIVE_SUPPORTED_TRANSITIONS.has(candidate)) {
    return { presetId: candidate, approximated: false };
  }
  if (/slide.*left|push.*left|whip.*left/.test(candidate)) return { presetId: 'slide_left', approximated: true };
  if (/slide.*right|push.*right|whip.*right/.test(candidate)) return { presetId: 'slide_right', approximated: true };
  if (/slide.*up|push.*up/.test(candidate)) return { presetId: 'slide_up', approximated: true };
  if (/slide.*down|push.*down/.test(candidate)) return { presetId: 'slide_down', approximated: true };
  if (/wipe|divider|split|curtain/.test(candidate)) return { presetId: 'wipe_left', approximated: true };
  if (/zoom.*in|zoom_push/.test(candidate)) return { presetId: 'zoom_in', approximated: true };
  if (/zoom.*out|zoom_pull/.test(candidate)) return { presetId: 'zoom_out', approximated: true };
  if (/fade.*color|black/.test(candidate)) return { presetId: 'fade_black', approximated: true };
  if (/cut/.test(candidate)) return { presetId: 'cross_dissolve', approximated: false };
  return { presetId: 'cross_dissolve', approximated: true };
}

function isAudioItemType(type: TimelineItem['type'] | string): boolean {
  return type === 'audio' || type === 'voice' || type === 'music' || type === 'sfx';
}

function resolvePrimaryExternalVisualElement(
  compiledScene: CompiledSceneResult
): {
  primaryEl: MotionElement | null;
  secondaryMotionVideoEl: MotionElement | null;
  primaryBinding?: CompiledAssetBinding;
} {
  const elements = compiledScene.document?.elements || [];
  const bindings = compiledScene.assetBindings || [];
  const backdropEl = elements.find(
    (el) =>
      (el.type === 'video' || el.type === 'image') &&
      !(el as any).crop &&
      (el.id.includes(`broll_media_${compiledScene.sceneId}`) ||
        el.slotId === `backdrop_${compiledScene.sceneId}`)
  );
  const secondaryMotionVideoEl =
    elements.find(
      (el) =>
        el.type === 'video' &&
        (el.id.includes(`motion_vid_${compiledScene.sceneId}`) ||
          el.slotId === `motion_${compiledScene.sceneId}`)
    ) || null;

  if (backdropEl) {
    const binding = bindings.find((b) => b.generatedElementId === backdropEl.id);
    return { primaryEl: backdropEl, secondaryMotionVideoEl, primaryBinding: binding };
  }

  // Look for a full-bleed or zone external video/image (excluding inline SVG data URIs, brand logos,
  // cropped full-bleed screen captures that rely on Canvas source-region cropping + panZoom,
  // and product UI visuals embedded inside editable device frames via parentId / exec_*)
  const zoneVisualEl = elements.find((el) => {
    if (el.type !== 'video' && el.type !== 'image') return false;
    if (el.id === secondaryMotionVideoEl?.id) return false;
    if (el.parentId) return false;
    if ((el as any).crop || el.id.includes('screen_hero_') || el.id.includes('_ambient_bg')) return false;
    if (elements.some((sibling) => sibling.id === `${el.id}_backdrop_color`)) return false;
    if (el.id.includes('exec_product_media_') || el.id.includes('exec_')) return false;
    const rawUrl = String((el as any).src || (el as any).mediaUrl || '');
    if (!rawUrl || rawUrl.startsWith('data:image/svg+xml')) return false;
    if (/logo|شعار/i.test(`${el.name || ''} ${el.slotId || ''}`)) return false;
    return true;
  });

  if (zoneVisualEl) {
    const binding = bindings.find(
      (b) => b.generatedElementId === zoneVisualEl.id || b.assetRequirementId === zoneVisualEl.slotId
    );
    return { primaryEl: zoneVisualEl, secondaryMotionVideoEl, primaryBinding: binding };
  }

  return { primaryEl: null, secondaryMotionVideoEl, primaryBinding: undefined };
}

export function evaluateCreativeBrainTimelineReadiness(
  input: EvaluateCreativeBrainReadinessInput
): CreativeBrainTimelineReadiness {
  const {
    plan,
    compiledProject,
    availableAssets = [],
    customAssetUrls = {},
    existingItems = [],
    existingCards = [],
    activePresetId = 'youtube',
    aiMetadata,
    insertionMode = 'append',
    isWritable = true,
    isGenerating = false,
    isResolvingAssets = false,
    isCompiling = false,
    isApplying = false,
    lastError = null,
  } = input;

  const placedSummary = hasPlacedTimelineContent(existingItems, existingCards);
  const existingTimelineHasContent = placedSummary.hasContent;
  const existingTimelineEndSec = placedSummary.timelineEndSec;

  if (!plan || !compiledProject) {
    return {
      uiState: 'no_plan',
      planValid: false,
      compiledValid: false,
      isWritable,
      alreadyApplied: false,
      sameExactRevision: false,
      existingApplication: null,
      totalScenes: 0,
      applicableSceneCount: 0,
      skippedSceneCount: 0,
      resolvedAssetsCount: 0,
      unresolvedAssetsCount: 0,
      unresolvedRequiredCount: 0,
      totalPlannedDurationSec: 0,
      unsupportedWarnings: [],
      invalidAssetReferences: [],
      sceneReports: [],
      existingTimelineHasContent,
      existingTimelineEndSec,
      timelineInsertable: false,
      exportReadiness: {
        status: 'blocked_critical',
        ready: false,
        criticalBlockers: [
          {
            code: 'NO_COMPILED_PLAN',
            sceneId: 'master',
            sceneNumber: 0,
            message: 'No compiled Creative Brain plan is available yet.',
          },
        ],
        warnings: [],
      },
      canApply: false,
      canApplyPartial: false,
      disableReasonAr: 'لا توجد خطة إبداعية مولّدة بعد.',
      disableReasonEn: 'No Creative Brain plan has been generated yet.',
      planApplicationKey: '',
    };
  }

  const planValidation = validateCreativeProductionPlan(plan);
  const compiledMatchesPlan = compiledProject.sourcePlanId === plan.planId;
  const compiledValid = compiledMatchesPlan && Boolean(compiledProject.validation?.valid);
  const validationIssues: CreativeBrainValidationIssue[] = [];
  if (!planValidation.valid) {
    for (const err of planValidation.errors || []) {
      validationIssues.push({
        code: 'plan_schema_invalid',
        path: err.path || 'plan',
        severity: 'error',
        message: err.message || String(err),
      });
    }
  }
  if (!compiledMatchesPlan) {
    validationIssues.push({
      code: 'compiled_plan_mismatch',
      path: 'compiledProject.sourcePlanId',
      severity: 'error',
      message: `compiledProject.sourcePlanId ("${compiledProject.sourcePlanId || ''}") does not match plan.planId ("${plan.planId || ''}").`,
    });
  }
  if (!compiledProject.validation?.valid) {
    for (const err of compiledProject.validation?.errors || []) {
      validationIssues.push({
        code: 'compiled_validation_error',
        path: 'compiledProject',
        severity: 'error',
        message: String(err),
      });
    }
  }
  const planApplicationKey = computeCreativeBrainApplicationKey(plan, compiledProject);
  const duplicateCheck = isCreativeBrainPlanAlreadyApplied(plan, compiledProject, existingItems, aiMetadata);

  const availableById = new Map<string, CreativeAvailableAssetInput>();
  for (const a of availableAssets) {
    if (a?.id) availableById.set(a.id, a);
  }

  const unsupportedWarnings: CreativeBrainUnsupportedWarning[] = [];
  const invalidAssetReferences: CreativeBrainInvalidAssetRef[] = [];
  const sceneReports: CreativeBrainSceneReadiness[] = [];

  let resolvedAssetsCount = 0;
  let unresolvedAssetsCount = 0;
  let unresolvedRequiredCount = 0;

  if (existingTimelineHasContent && insertionMode === 'append') {
    const currentAspect = mapPresetIdToAspectRatio(activePresetId);
    if (currentAspect && plan.aspectRatio && currentAspect !== plan.aspectRatio) {
      unsupportedWarnings.push({
        code: 'ASPECT_RATIO_PRESERVED',
        message: `Existing project aspect ratio (${currentAspect}) will be preserved when appending ${plan.aspectRatio} scenes.`,
      });
    }
  }

  const planRequiresVoiceoverGlobally = plan.audioDirection?.voiceoverStrategy?.required !== false;

  for (const sc of plan.scenes || []) {
    const compiledScene = compiledProject.scenes.find((c) => c.sceneId === sc.sceneId);
    const sceneWarnings: CreativeBrainUnsupportedWarning[] = [];
    const sceneInvalidRefs: CreativeBrainInvalidAssetRef[] = [];
    const sceneCriticalBlockers: ExportReadinessBlocker[] = [];
    let scResolved = 0;
    let scUnresolved = 0;
    let scUnresolvedRequired = 0;
    let scOptionalDegraded = false;
    const skipReasons: string[] = [];

    const sceneRequiresVoiceover =
      planRequiresVoiceoverGlobally &&
      Boolean(sc.audioInstructions?.narration?.hasVoiceover) &&
      Boolean(sc.audioInstructions?.narration?.spokenScript?.trim());

    if (!compiledScene) {
      const msg = `Scene #${sc.sceneNumber} has not been compiled.`;
      skipReasons.push(msg);
      sceneCriticalBlockers.push({
        code: 'SCENE_NOT_COMPILED',
        sceneId: sc.sceneId,
        sceneNumber: sc.sceneNumber,
        message: msg,
      });
    } else {
      const bindings = compiledScene.assetBindings || [];
      const { primaryEl, secondaryMotionVideoEl } = resolvePrimaryExternalVisualElement(compiledScene);
      const docElements = compiledScene.document?.elements || [];

      if (docElements.length === 0) {
        const msg = `Scene #${sc.sceneNumber} compiled with 0 renderable elements.`;
        skipReasons.push(msg);
        sceneCriticalBlockers.push({
          code: 'EMPTY_COMPILED_SCENE',
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          message: msg,
        });
      }

      // Check custom URL overrides for invalid URLs
      for (const req of sc.requiredAssets || []) {
        const overrideUrl = (customAssetUrls[req.assetRequirementId] || '').trim();
        if (overrideUrl && !isValidTimelineMediaUrl(overrideUrl)) {
          const reason = `Custom asset URL "${overrideUrl}" is not a valid media URL.`;
          sceneInvalidRefs.push({
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            assetRequirementId: req.assetRequirementId,
            reference: overrideUrl,
            reason,
          });
          sceneCriticalBlockers.push({
            code: 'INVALID_MEDIA_URL',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            requirementId: req.assetRequirementId,
            message: reason,
          });
        }

        const binding = bindings.find((b) => b.assetRequirementId === req.assetRequirementId);
        if (binding?.resolvedUrl && !isValidTimelineMediaUrl(binding.resolvedUrl)) {
          const reason = `Resolved URL "${binding.resolvedUrl}" is invalid.`;
          sceneInvalidRefs.push({
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            assetRequirementId: req.assetRequirementId,
            reference: binding.resolvedUrl,
            reason,
          });
          sceneCriticalBlockers.push({
            code: 'INVALID_MEDIA_URL',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            requirementId: req.assetRequirementId,
            message: reason,
          });
        }

        if (req.matchedUserAssetId) {
          const userAsset = availableById.get(req.matchedUserAssetId);
          const explicitResolved = input.resolvedAssets?.[req.matchedUserAssetId]?.url;
          const uploadedBindingUrl =
            binding?.provider === 'user_upload' ? binding.resolvedUrl : undefined;
          const candidateUrl = userAsset?.url || explicitResolved || uploadedBindingUrl || '';
          if (!isValidTimelineMediaUrl(candidateUrl)) {
            const reason = `Referenced project asset "${req.matchedUserAssetId}" is missing or has an invalid URL.`;
            sceneInvalidRefs.push({
              sceneId: sc.sceneId,
              sceneNumber: sc.sceneNumber,
              assetRequirementId: req.assetRequirementId,
              reference: req.matchedUserAssetId,
              reason,
            });
            sceneCriticalBlockers.push({
              code: 'MISSING_REFERENCED_USER_ASSET',
              sceneId: sc.sceneId,
              sceneNumber: sc.sceneNumber,
              requirementId: req.assetRequirementId,
              message: reason,
            });
          }
        }

        const isAudioReq =
          req.assetKind === 'voiceover' || req.assetKind === 'sfx' || req.assetKind === 'music_stem';
        if (isAudioReq) {
          if (req.assetKind === 'voiceover') {
            const voUrl = compiledScene.audioSpec?.narration?.resolvedAudioUrl;
            if (compiledScene.audioSpec?.narration?.status === 'resolved' && isValidTimelineMediaUrl(voUrl)) {
              scResolved += 1;
            } else if (sceneRequiresVoiceover) {
              // Voiceover is critical ONLY when actually required by the creative plan & scene script
              scUnresolved += 1;
              if (req.priority === 'essential') {
                scUnresolvedRequired += 1;
                const msg = `Essential voiceover for Scene #${sc.sceneNumber} is unresolved.`;
                skipReasons.push(msg);
                sceneCriticalBlockers.push({
                  code: 'MISSING_REQUIRED_VOICEOVER',
                  sceneId: sc.sceneId,
                  sceneNumber: sc.sceneNumber,
                  requirementId: req.assetRequirementId,
                  message: msg,
                });
              } else {
                scOptionalDegraded = true;
                sceneWarnings.push({
                  code: 'UNRESOLVED_VOICEOVER',
                  sceneId: sc.sceneId,
                  sceneNumber: sc.sceneNumber,
                  message: `Scene #${sc.sceneNumber}: Voiceover narration is not synthesized yet.`,
                });
              }
            }
          } else if (req.assetKind === 'sfx') {
            const hasResolvedSfx = (compiledScene.audioSpec?.soundEffects || []).some((s) =>
              isValidTimelineMediaUrl(s.resolvedAudioUrl)
            );
            if (hasResolvedSfx) {
              scResolved += 1;
            } else {
              // Optional/atmospheric SFX degradation NEVER marks a scene inapplicable or blocks unrelated scenes
              scUnresolved += 1;
              scOptionalDegraded = true;
              sceneWarnings.push({
                code: 'UNRESOLVED_SFX',
                sceneId: sc.sceneId,
                sceneNumber: sc.sceneNumber,
                message: `Scene #${sc.sceneNumber}: Sound effect cue unavailable; scene remains usable without blocking export.`,
              });
            }
          } else if (req.assetKind === 'music_stem') {
            const hasMusic = (compiledProject.masterTimelineItems || []).some(
              (i) => i.type === 'music' && isValidTimelineMediaUrl(i.audioUrl || i.url)
            );
            if (hasMusic) {
              scResolved += 1;
            } else {
              scUnresolved += 1;
              scOptionalDegraded = true;
              sceneWarnings.push({
                code: 'UNRESOLVED_MUSIC',
                sceneId: sc.sceneId,
                sceneNumber: sc.sceneNumber,
                message: `Scene #${sc.sceneNumber}: Background music stem is not resolved yet.`,
              });
            }
          }
          continue;
        }

        // Visual requirements
        const hasExternalVisual =
          (binding?.resolvedUrl && isValidTimelineMediaUrl(binding.resolvedUrl)) ||
          ((req.role === 'background' || req.role === 'hero_subject') && Boolean(primaryEl));
        const isProceduralKind =
          req.assetKind === 'motion_graphic_primitive' ||
          req.assetKind === 'custom_illustration' ||
          req.assetKind === 'texture_overlay';
        const isOverlayRole = req.role === 'overlay' || req.assetKind === 'texture_overlay';
        const isProceduralBound =
          isProceduralKind &&
          !req.matchedUserAssetId &&
          (binding?.resolutionMode === 'procedural_vector_substrate' ||
            binding?.resolutionMode === 'native_motion_primitive');

        if (hasExternalVisual || isProceduralBound) {
          scResolved += 1;
        } else if (isOverlayRole || req.priority !== 'essential') {
          // Optional overlays/textures degrade gracefully without blocking scenes
          scUnresolved += 1;
          scOptionalDegraded = true;
          sceneWarnings.push({
            code: 'UNRESOLVED_OPTIONAL_ASSET',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            message: `Scene #${sc.sceneNumber}: Optional ${req.assetKind} (${req.assetRequirementId}) unresolved; procedural visuals preserved.`,
          });
        } else {
          // Essential missing primary visual: honestly reported as critical blocker (never falsely "ready")
          scUnresolved += 1;
          scUnresolvedRequired += 1;
          const msg = `Essential ${req.assetKind} asset (${req.assetRequirementId}) in Scene #${sc.sceneNumber} is unresolved.`;
          skipReasons.push(msg);
          sceneCriticalBlockers.push({
            code: 'MISSING_ESSENTIAL_VISUAL',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            requirementId: req.assetRequirementId,
            message: msg,
          });
        }
      }

      // Check voiceover if narration is enabled even if not listed in requiredAssets
      if (
        sceneRequiresVoiceover &&
        !(sc.requiredAssets || []).some((r) => r.assetKind === 'voiceover')
      ) {
        const voUrl = compiledScene.audioSpec?.narration?.resolvedAudioUrl;
        if (compiledScene.audioSpec?.narration?.status === 'resolved' && isValidTimelineMediaUrl(voUrl)) {
          scResolved += 1;
        } else {
          if (voUrl && !isValidTimelineMediaUrl(voUrl)) {
            const reason = `Voiceover URL "${voUrl}" is invalid.`;
            sceneInvalidRefs.push({
              sceneId: sc.sceneId,
              sceneNumber: sc.sceneNumber,
              assetRequirementId: `vo_${sc.sceneId}`,
              reference: voUrl,
              reason,
            });
            sceneCriticalBlockers.push({
              code: 'INVALID_MEDIA_URL',
              sceneId: sc.sceneId,
              sceneNumber: sc.sceneNumber,
              requirementId: `vo_${sc.sceneId}`,
              message: reason,
            });
          }
          scUnresolved += 1;
          scOptionalDegraded = true;
          sceneWarnings.push({
            code: 'UNRESOLVED_VOICEOVER',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            message: `Scene #${sc.sceneNumber}: Voiceover narration is not synthesized yet.`,
          });
        }
      }

      // Check SFX cues invalid URLs
      (compiledScene.audioSpec?.soundEffects || []).forEach((sfx, sfxIdx) => {
        if (sfx.resolvedAudioUrl && !isValidTimelineMediaUrl(sfx.resolvedAudioUrl)) {
          sceneInvalidRefs.push({
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            assetRequirementId: `${sc.sceneId}_sfx_${sfxIdx}`,
            reference: sfx.resolvedAudioUrl,
            reason: `SFX URL "${sfx.resolvedAudioUrl}" is invalid.`,
          });
        }
      });

      // Check unsupported motion instructions & element types
      const unsupportedMotion =
        compiledScene.document?.metadata?.motionReport?.unsupportedMotionInstructions || [];
      for (const lim of unsupportedMotion) {
        sceneWarnings.push({
          code: 'UNSUPPORTED_MOTION_INSTRUCTION',
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          message: `Scene #${sc.sceneNumber} (${lim.source}): ${lim.reason}`,
        });
      }

      for (const el of compiledScene.document?.elements || []) {
        if (!SUPPORTED_MOTION_ELEMENT_TYPES.has(el.type)) {
          sceneWarnings.push({
            code: 'UNSUPPORTED_ELEMENT_TYPE',
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            message: `Scene #${sc.sceneNumber}: Element "${el.id}" of unsupported type "${el.type}" will be skipped.`,
          });
        }
      }

      if (secondaryMotionVideoEl?.mixBlendMode && secondaryMotionVideoEl.mixBlendMode !== 'normal') {
        sceneWarnings.push({
          code: 'BLEND_MODE_APPROXIMATED',
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          message: `Scene #${sc.sceneNumber}: Video overlay blend mode "${secondaryMotionVideoEl.mixBlendMode}" is approximated with layer opacity on Native Timeline.`,
        });
      }

      const transCheck = mapTransitionPresetToNative(
        compiledScene.transitionOut?.originalType,
        compiledScene.transitionOut?.pattern
      );
      if (transCheck.approximated && compiledScene.transitionOut?.originalType) {
        sceneWarnings.push({
          code: 'TRANSITION_APPROXIMATED',
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          message: `Scene #${sc.sceneNumber}: Transition "${compiledScene.transitionOut.originalType}" mapped to "${transCheck.presetId}".`,
        });
      }
    }

    if (sceneInvalidRefs.length > 0) {
      skipReasons.push(...sceneInvalidRefs.map((r) => r.reason));
    }

    const hasValidCompiledElements = Boolean(
      compiledScene && (compiledScene.document?.elements?.length || 0) > 0
    );
    const sceneTimelineInsertable = hasValidCompiledElements && sceneInvalidRefs.length === 0;
    const applicable = Boolean(compiledScene) && skipReasons.length === 0;
    const readinessStatus: HonestSceneReadinessStatus =
      sceneCriticalBlockers.length > 0
        ? 'blocked_critical'
        : scOptionalDegraded || sceneWarnings.length > 0
          ? 'ready_with_optional_degradation'
          : hasValidCompiledElements
            ? 'ready'
            : 'provisional';

    resolvedAssetsCount += scResolved;
    unresolvedAssetsCount += scUnresolved;
    unresolvedRequiredCount += scUnresolvedRequired;
    unsupportedWarnings.push(...sceneWarnings);
    invalidAssetReferences.push(...sceneInvalidRefs);

    sceneReports.push({
      sceneId: sc.sceneId,
      sceneNumber: sc.sceneNumber,
      title: sc.title,
      durationSec: compiledScene?.durationSec ?? sc.durationSec,
      applicable,
      timelineInsertable: sceneTimelineInsertable,
      readinessStatus,
      criticalBlockers: sceneCriticalBlockers,
      skipReason: skipReasons.length > 0 ? skipReasons.join(' ') : undefined,
      resolvedAssets: scResolved,
      unresolvedAssets: scUnresolved,
      unresolvedRequiredAssets: scUnresolvedRequired,
      warnings: sceneWarnings,
      invalidReferences: sceneInvalidRefs,
    });
  }

  const allCriticalBlockers = sceneReports.flatMap((s) => s.criticalBlockers);
  const timelineInsertable =
    Boolean(isWritable) &&
    sceneReports.some((s) => s.timelineInsertable) &&
    invalidAssetReferences.length === 0;
  const exportReadiness: CreativeBrainExportReadiness =
    allCriticalBlockers.length > 0 || !planValidation.valid || !compiledValid
      ? {
          status: 'blocked_critical',
          ready: false,
          criticalBlockers:
            allCriticalBlockers.length > 0
              ? allCriticalBlockers
              : [
                  {
                    code: 'PLAN_OR_COMPILE_INVALID',
                    sceneId: 'master',
                    sceneNumber: 0,
                    message: 'Creative plan or compiled composition failed validation.',
                  },
                ],
          warnings: unsupportedWarnings,
        }
      : unsupportedWarnings.length > 0
        ? {
            status: 'ready_with_warnings',
            ready: true,
            criticalBlockers: [],
            warnings: unsupportedWarnings,
          }
        : {
            status: 'ready',
            ready: true,
            criticalBlockers: [],
            warnings: [],
          };

  const totalScenes = sceneReports.length;
  const applicableSceneCount = sceneReports.filter((s) => s.applicable).length;
  const skippedSceneCount = totalScenes - applicableSceneCount;
  const totalPlannedDurationSec = Number(
    (compiledProject.totalDurationSec || plan.totalDurationSec || 0).toFixed(2)
  );

  const busy = isGenerating || isResolvingAssets || isCompiling;
  const normalizationOk = planValidation.valid && compiledValid;

  let uiState: CreativeBrainApplyUIState;
  if (busy) {
    uiState = 'resolving_assets';
  } else if (isApplying) {
    uiState = 'applying';
  } else if (lastError) {
    uiState = 'failed';
  } else if (duplicateCheck.alreadyApplied && duplicateCheck.sameExactRevision) {
    uiState = 'applied';
  } else if (!normalizationOk || (applicableSceneCount === 0 && totalScenes > 0)) {
    uiState = 'plan_generated';
  } else if (skippedSceneCount > 0 && applicableSceneCount > 0) {
    uiState = 'partially_applicable';
  } else {
    uiState = 'ready';
  }

  const canApply =
    Boolean(isWritable) &&
    !busy &&
    !isApplying &&
    normalizationOk &&
    invalidAssetReferences.length === 0 &&
    skippedSceneCount === 0 &&
    applicableSceneCount > 0 &&
    !(duplicateCheck.alreadyApplied && duplicateCheck.sameExactRevision);

  const canApplyPartial =
    Boolean(isWritable) &&
    !busy &&
    !isApplying &&
    normalizationOk &&
    applicableSceneCount > 0 &&
    skippedSceneCount > 0 &&
    !(duplicateCheck.alreadyApplied && duplicateCheck.sameExactRevision);

  let disableReasonAr: string | undefined;
  let disableReasonEn: string | undefined;
  if (!isWritable) {
    disableReasonAr = 'المشروع غير قابل للكتابة حالياً.';
    disableReasonEn = 'Project is currently read-only or not writable.';
  } else if (busy) {
    disableReasonAr = 'يرجى انتظار اكتمال المعالجة أو جلب الأصول.';
    disableReasonEn = 'Please wait for generation or asset resolution to finish.';
  } else if (isApplying) {
    disableReasonAr = 'جاري تطبيق الخطة على التايم لاين...';
    disableReasonEn = 'Applying plan to Native Timeline...';
  } else if (!normalizationOk) {
    disableReasonAr = 'تعذر التحقق من سلامة الخطة أو ترجمتها.';
    disableReasonEn = 'Plan or compiled project failed schema validation.';
  } else if (invalidAssetReferences.length > 0 && applicableSceneCount === 0) {
    disableReasonAr = 'توجد مراجع أصول غير صالحة تمنع التطبيق الآمن.';
    disableReasonEn = 'Invalid asset references prevent safe timeline application.';
  } else if (duplicateCheck.alreadyApplied && duplicateCheck.sameExactRevision) {
    disableReasonAr = 'تم تطبيق هذه الخطة بالفعل على التايم لاين.';
    disableReasonEn = 'This plan version has already been applied to the timeline.';
  } else if (skippedSceneCount > 0) {
    disableReasonAr = `${skippedSceneCount} مشهد يحتاج أصولاً غير محلولة؛ يمكنك حل الأصول أو تطبيق المشاهد الجاهزة فقط.`;
    disableReasonEn = `${skippedSceneCount} scene(s) have unresolved required assets; resolve assets or apply ready scenes only.`;
  }

  return {
    uiState,
    planValid: planValidation.valid,
    compiledValid,
    ...(validationIssues.length > 0 ? { validationIssues } : {}),
    isWritable,
    alreadyApplied: duplicateCheck.alreadyApplied,
    sameExactRevision: duplicateCheck.sameExactRevision,
    existingApplication: duplicateCheck.applicationRecord,
    totalScenes,
    applicableSceneCount,
    skippedSceneCount,
    resolvedAssetsCount,
    unresolvedAssetsCount,
    unresolvedRequiredCount,
    totalPlannedDurationSec,
    unsupportedWarnings,
    invalidAssetReferences,
    sceneReports,
    existingTimelineHasContent,
    existingTimelineEndSec,
    timelineInsertable,
    exportReadiness,
    canApply,
    canApplyPartial,
    disableReasonAr,
    disableReasonEn,
    planApplicationKey,
  };
}

function createVisualLayerAllocator(existingLayers: TimelineLayer[], existingItems: TimelineItem[]) {
  const layers = existingLayers.map((l) => ({ ...l, clips: [...(l.clips || [])] }));
  const placedVisualItems = existingItems.filter((i) => !isAudioItemType(i.type));

  const hasOverlapOnLayer = (layerId: string, order: number, start: number, duration: number) => {
    const end = start + Math.max(0.05, duration);
    return placedVisualItems.some((item) => {
      const sameLayer = item.layerId ? item.layerId === layerId : (item.layerIndex ?? 0) === order;
      if (!sameLayer) return false;
      const iStart = item.start || 0;
      const iEnd = iStart + Math.max(0.05, item.duration || 0.1);
      return start < iEnd - OVERLAP_EPSILON && end > iStart + OVERLAP_EPSILON;
    });
  };

  const allocate = (
    preferredOrder: number,
    preferredName: string,
    start: number,
    duration: number
  ): { layerId: string; layerIndex: number } => {
    const visualLayers = layers
      .filter((l) => l.type !== 'audio')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    // Prefer exact unlocked layer at preferredOrder if free
    const exactCandidate = visualLayers.find(
      (l) => !l.isLocked && l.type !== 'text' && (l.order ?? 0) === preferredOrder
    );
    if (exactCandidate && !hasOverlapOnLayer(exactCandidate.id, preferredOrder, start, duration)) {
      return { layerId: exactCandidate.id, layerIndex: preferredOrder };
    }

    // Try any unlocked visual layer >= preferredOrder
    for (const candidate of visualLayers) {
      const order = typeof candidate.order === 'number' ? candidate.order : 0;
      if (candidate.isLocked || candidate.type === 'text' || order < preferredOrder) continue;
      if (!hasOverlapOnLayer(candidate.id, order, start, duration)) {
        return { layerId: candidate.id, layerIndex: order };
      }
    }

    // Create a new unlocked visual layer at next contiguous order
    const maxOrder = visualLayers.reduce((m, l) => Math.max(m, l.order ?? 0), -1);
    const nextOrder = Math.max(preferredOrder, maxOrder + 1);
    // Ensure intermediate order 0 exists if jumping to 1 on an empty layer set
    if (nextOrder >= 1 && !layers.some((l) => l.type !== 'audio' && (l.order ?? 0) === 0)) {
      layers.push({
        id: `visual-layer-0-${uuidv4().slice(0, 6)}`,
        name: 'Video 1',
        type: 'visual',
        order: 0,
        isLocked: false,
        isVisible: true,
        clips: [],
      });
    }
    const newId = `visual-layer-${nextOrder}-${uuidv4().slice(0, 6)}`;
    layers.push({
      id: newId,
      name: preferredName,
      type: 'visual',
      order: nextOrder,
      isLocked: false,
      isVisible: true,
      clips: [],
    });
    return { layerId: newId, layerIndex: nextOrder };
  };

  const registerItem = (item: TimelineItem) => {
    placedVisualItems.push(item);
  };

  const finalizeLayers = (allItems: TimelineItem[]): { layers: TimelineLayer[]; visualLayerCount: number } => {
    const visualLayers = layers
      .filter((l) => l.type !== 'audio')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((l, idx) => ({
        ...l,
        order: idx,
        clips: allItems.filter((it) => !isAudioItemType(it.type) && it.layerId === l.id),
      }));
    const audioLayers = layers
      .filter((l) => l.type === 'audio')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((l, idx) => ({
        ...l,
        order: idx,
        clips: allItems.filter((it) => isAudioItemType(it.type) && it.layerId === l.id),
      }));
    return {
      layers: [...visualLayers, ...audioLayers],
      visualLayerCount: Math.max(1, visualLayers.length),
    };
  };

  return { allocate, registerItem, finalizeLayers, layers };
}

function createAudioLayerAllocator(layers: TimelineLayer[], existingItems: TimelineItem[]) {
  const placedAudioItems = existingItems.filter((i) => isAudioItemType(i.type));

  const hasOverlapOnLayer = (layerId: string, order: number, start: number, duration: number) => {
    const end = start + Math.max(0.05, duration);
    return placedAudioItems.some((item) => {
      const sameLayer = item.layerId ? item.layerId === layerId : (item.layerIndex ?? 0) === order;
      if (!sameLayer) return false;
      const iStart = item.start || 0;
      const iEnd = iStart + Math.max(0.05, item.duration || 0.1);
      return start < iEnd - OVERLAP_EPSILON && end > iStart + OVERLAP_EPSILON;
    });
  };

  const allocate = (
    roleMatch: RegExp,
    defaultName: string,
    start: number,
    duration: number
  ): { layerId: string; layerIndex: number } => {
    const audioLayers = layers
      .filter((l) => l.type === 'audio')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    // Prefer unlocked audio track whose name matches the semantic audio role
    const preferred = audioLayers.filter((l) => !l.isLocked && roleMatch.test(l.name || ''));
    for (const candidate of preferred) {
      const order = audioLayers.indexOf(candidate);
      if (!hasOverlapOnLayer(candidate.id, order, start, duration)) {
        return { layerId: candidate.id, layerIndex: order };
      }
    }

    // Otherwise any unlocked non-overlapping audio layer
    for (let idx = 0; idx < audioLayers.length; idx++) {
      const candidate = audioLayers[idx];
      if (candidate.isLocked) continue;
      if (!hasOverlapOnLayer(candidate.id, idx, start, duration)) {
        return { layerId: candidate.id, layerIndex: idx };
      }
    }

    const nextOrder = audioLayers.length;
    const newId = `audio-layer-${nextOrder}-${uuidv4().slice(0, 6)}`;
    layers.push({
      id: newId,
      name: defaultName,
      type: 'audio',
      order: nextOrder,
      isLocked: false,
      isVisible: true,
      clips: [],
    });
    return { layerId: newId, layerIndex: nextOrder };
  };

  const registerItem = (item: TimelineItem) => {
    placedAudioItems.push(item);
  };

  return { allocate, registerItem };
}

export function materializeCreativeBrainToTimeline(
  input: MaterializeCreativeBrainInput
): MaterializeCreativeBrainResult {
  const {
    plan,
    compiledProject,
    projectId = '',
    existingItems = [],
    existingLayers = [],
    existingCards = [],
    existingScenes = [],
    existingSlots = {},
    existingStyleTokens,
    activePresetId = 'youtube',
    aiMetadata = {},
    insertionMode = 'append',
    confirmReplaceExisting = false,
    allowPartial = false,
    allowDuplicateReapply = false,
    isWritable = true,
  } = input;

  const readiness = evaluateCreativeBrainTimelineReadiness({
    plan,
    compiledProject,
    availableAssets: input.availableAssets,
    customAssetUrls: input.customAssetUrls,
    resolvedAssets: input.resolvedAssets,
    existingItems,
    existingLayers,
    existingCards,
    activePresetId,
    aiMetadata,
    insertionMode,
    isWritable,
  });

  const noopResult = (
    status: MaterializeCreativeBrainResult['status'],
    error: string
  ): MaterializeCreativeBrainResult => ({
    status,
    error,
    readiness,
    timelineItems: existingItems,
    layers: existingLayers,
    manualLayerCount: Math.max(1, existingLayers.filter((l) => l.type !== 'audio').length),
    scenes: existingScenes,
    assetSlots: existingSlots,
    cards: existingCards,
    styleTokens: existingStyleTokens,
    activePresetId,
    aiMetadata,
    appliedSceneIds: [],
    appliedItemIds: [],
    skippedScenes: readiness.sceneReports
      .filter((s) => !s.applicable)
      .map((s) => ({
        sceneId: s.sceneId,
        sceneNumber: s.sceneNumber,
        title: s.title,
        reason: s.skipReason || 'Unresolved assets',
      })),
    warnings: readiness.unsupportedWarnings.map((w) => w.message),
    appliedRange: { startSec: 0, endSec: 0 },
  });

  if (!isWritable) {
    return noopResult('forbidden', 'Project is read-only or you do not have write permission.');
  }

  if (readiness.alreadyApplied && !allowDuplicateReapply) {
    return noopResult(
      'duplicate_prevented',
      'This Creative Brain plan has already been applied to the Native Timeline.'
    );
  }

  if (!readiness.planValid || !readiness.compiledValid) {
    const issues = readiness.validationIssues || [];
    console.error(
      '[timeline-materializer] Creative Brain plan or compiled project failed validation before timeline mutation:',
      issues.length > 0
        ? issues
        : [{ code: 'validation_failed', path: 'plan', severity: 'error', message: `planValid=${readiness.planValid}, compiledValid=${readiness.compiledValid}` }]
    );
    const summary =
      issues.length > 0
        ? issues
            .slice(0, 4)
            .map((iss) => `[${iss.code}] ${iss.path}: ${iss.message}`)
            .join(' | ')
        : `planValid=${readiness.planValid}, compiledValid=${readiness.compiledValid}`;
    return noopResult(
      'blocked',
      `Creative Brain plan or compiled project failed validation before timeline mutation: ${summary}`
    );
  }

  if (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting) {
    return noopResult(
      'confirmation_required',
      'Replacing an existing timeline requires explicit user confirmation.'
    );
  }

  if (readiness.applicableSceneCount === 0) {
    return noopResult(
      'blocked',
      readiness.disableReasonEn || 'No scenes are ready to apply to the Native Timeline.'
    );
  }

  if (!allowPartial && (readiness.invalidAssetReferences.length > 0 || readiness.skippedSceneCount > 0)) {
    return noopResult(
      'blocked',
      readiness.disableReasonEn || 'Some scenes have unresolved or invalid asset references.'
    );
  }

  const effectiveMode: AppliedCreativeBrainRecord['mode'] = !readiness.existingTimelineHasContent
    ? 'initial'
    : insertionMode === 'replace'
      ? 'replace'
      : 'append';

  const preserveExisting = effectiveMode === 'append';
  const baseItems = preserveExisting ? [...existingItems] : [];
  const baseLayers = effectiveMode === 'replace' ? [] : [...existingLayers];
  const baseCards = preserveExisting ? [...existingCards] : [];
  const baseScenes = preserveExisting ? [...existingScenes] : [];
  const baseSlots = preserveExisting ? { ...existingSlots } : {};
  const baseStartSec = preserveExisting ? readiness.existingTimelineEndSec : 0;

  const nextPresetId =
    effectiveMode === 'append'
      ? activePresetId
      : mapCreativeAspectRatioToPresetId(plan.aspectRatio, activePresetId);

  const visualAllocator = createVisualLayerAllocator(baseLayers, baseItems);
  const audioAllocator = createAudioLayerAllocator(visualAllocator.layers, baseItems);

  const applicationId = `cb_apply_${uuidv4().slice(0, 8)}`;
  const appShortId = applicationId.replace(/^cb_apply_/, '');
  const dims = {
    width: compiledProject.width || plan.resolution?.width || 1920,
    height: compiledProject.height || plan.resolution?.height || 1080,
  };

  const newItems: TimelineItem[] = [];
  const newScenes: VideoSceneDefinition[] = [];
  const newSlots: Record<string, AssetSlot> = {};
  const newCards: StudioBlock[] = [];
  const appliedSceneSummaries: AppliedCreativeBrainSceneSummary[] = [];
  const skippedScenes: MaterializeCreativeBrainResult['skippedScenes'] = [];
  const warnings: string[] = readiness.unsupportedWarnings.map((w) => w.message);
  const assetStatusOverrides: Record<string, CreativeAssetDecision['status']> = {};
  const assetSourceOverrides: Record<string, string> = {};

  let partialCursorSec = baseStartSec;
  let runningCumulativeStartSec = baseStartSec;
  const isPartialRun = readiness.skippedSceneCount > 0;
  const shiftCameraRigBy = (rig: any, deltaSec: number): any => {
    if (!rig || typeof rig !== 'object') return rig;
    if (Math.abs(deltaSec) < 1e-6) return structuredClone(rig);
    const clonedRig = structuredClone(rig);
    if (Array.isArray(clonedRig.segments)) {
      clonedRig.segments = clonedRig.segments.map((seg: any) => ({
        ...seg,
        startSec: Number(Math.max(0, (Number(seg.startSec) || 0) + deltaSec).toFixed(3)),
        endSec: Number(Math.max(0.05, (Number(seg.endSec) || 0) + deltaSec).toFixed(3)),
      }));
    }
    if (Array.isArray(clonedRig.pulses)) {
      clonedRig.pulses = clonedRig.pulses.map((pulse: any) => ({
        ...pulse,
        startSec: Number(Math.max(0, (Number(pulse.startSec) || 0) + deltaSec).toFixed(3)),
      }));
    }
    return clonedRig;
  };
  let prevAppliedTransitionBridge:
    | {
        sceneId: string;
        visualClipId?: string;
        sceneClipId?: string;
        presetId: string;
        duration: number;
      }
    | null = null;

  // Compute compiled scene starts cleanly
  const compiledStartBySceneId = new Map<string, number>();
  let compiledCursor = 0;
  for (const cs of compiledProject.scenes) {
    compiledStartBySceneId.set(cs.sceneId, Number(compiledCursor.toFixed(3)));
    compiledCursor += cs.durationSec;
  }

  for (const sc of plan.scenes || []) {
    const report = readiness.sceneReports.find((r) => r.sceneId === sc.sceneId);
    const compiledScene = compiledProject.scenes.find((c) => c.sceneId === sc.sceneId);

    if (!report?.applicable || !compiledScene) {
      skippedScenes.push({
        sceneId: sc.sceneId,
        sceneNumber: sc.sceneNumber,
        title: sc.title,
        reason: report?.skipReason || 'Scene is not ready to apply.',
      });
      for (const req of sc.requiredAssets || []) {
        const decId = `${sc.sceneId}:${req.assetRequirementId}`;
        assetStatusOverrides[decId] = 'unresolved';
      }
      continue;
    }

    const sceneDurationSec = Number(Math.max(0.5, compiledScene.durationSec || sc.durationSec).toFixed(3));
    const sceneStartSec = isPartialRun
      ? Number(partialCursorSec.toFixed(3))
      : Number((baseStartSec + (compiledStartBySceneId.get(sc.sceneId) ?? sc.startTimeSec)).toFixed(3));
    partialCursorSec = sceneStartSec + sceneDurationSec;
    runningCumulativeStartSec = Math.max(runningCumulativeStartSec, sceneStartSec + sceneDurationSec);

    const linkedClipIds: string[] = [];
    const sceneSlotIds: string[] = [];

    const { primaryEl, secondaryMotionVideoEl, primaryBinding } =
      resolvePrimaryExternalVisualElement(compiledScene);

    // Precompute scene-relative normalization shift & cameraRig once so Layer 0 base media and Layer 1 overlays stay locked in parallax
    const rawDoc = structuredClone(compiledScene.document) as MotionGraphicsDocument;
    const minElStart = rawDoc.elements.reduce(
      (min, el) => (typeof el.startTime === 'number' ? Math.min(min, el.startTime) : min),
      Infinity
    );
    const normalizeShift =
      Number.isFinite(minElStart) && minElStart > sceneDurationSec ? minElStart : 0;
    const normalizedCameraRig = shiftCameraRigBy(rawDoc.metadata?.cameraRig, -normalizeShift);

    const isNotFinalScene = sc.sceneNumber < (plan.scenes?.length || 0);
    const sceneTransInfo = mapTransitionPresetToNative(
      compiledScene.transitionOut?.originalType,
      compiledScene.transitionOut?.pattern
    );
    const sceneTransOutDur = Math.min(0.5, compiledScene.transitionOut?.durationSec || 0.4);

    const extractedElementIds = new Set<string>();
    let hasBaseExternalClip = false;
    let currentVisualClipId: string | undefined;
    let currentSceneClipId: string | undefined;

    // 1. Extract primary external visual (video footage or still image) onto Base Visual Layer
    if (primaryEl) {
      const rawUrl = String((primaryEl as any).src || (primaryEl as any).mediaUrl || '').trim();
      if (isValidTimelineMediaUrl(rawUrl)) {
        hasBaseExternalClip = true;
        extractedElementIds.add(primaryEl.id);
        const isVideo = primaryEl.type === 'video';
        const externalMatch =
          (primaryBinding?.assetRequirementId ? input.resolvedAssets?.[primaryBinding.assetRequirementId] : undefined) ||
          (primaryBinding?.matchedUserAssetId ? input.resolvedAssets?.[primaryBinding.matchedUserAssetId] : undefined);
        const trimBeforeRaw = Number((primaryEl as any).trimBefore ?? externalMatch?.trimBeforeSec ?? 0);
        const sourceStartSec = Number((Number.isFinite(trimBeforeRaw) && trimBeforeRaw >= 0 ? trimBeforeRaw : 0).toFixed(3));
        const playbackRate =
          Number((primaryEl as any).playbackRate) > 0 ? Number((primaryEl as any).playbackRate) : 1.0;
        const sourceEndSec = Number((sourceStartSec + sceneDurationSec * playbackRate).toFixed(3));
        const totalSourceDuration = Number(
          Math.max(
            sourceEndSec,
            externalMatch?.durationSec || 0,
            sceneDurationSec
          ).toFixed(3)
        );

        const visualAlloc = visualAllocator.allocate(0, 'Video 1', sceneStartSec, sceneDurationSec);
        const visualClipId = `cb_${appShortId}_${sc.sceneId}_visual`;
        currentVisualClipId = visualClipId;
        const slotId = `cb_slot_${appShortId}_${sc.sceneId}`;

        const xPct = primaryEl.coordinateSpace === 'px'
          ? Number((((primaryEl.x + primaryEl.width / 2) / dims.width) * 100).toFixed(2))
          : 50;
        const yPct = primaryEl.coordinateSpace === 'px'
          ? Number((((primaryEl.y + primaryEl.height / 2) / dims.height) * 100).toFixed(2))
          : 50;
        const wPct = primaryEl.coordinateSpace === 'px'
          ? Number(((primaryEl.width / dims.width) * 100).toFixed(2))
          : 100;
        const hPct = primaryEl.coordinateSpace === 'px'
          ? Number(((primaryEl.height / dims.height) * 100).toFixed(2))
          : 100;

        const fit = primaryEl.mediaFit === 'contain' ? 'contain' : 'cover';

        const pairedVisualTransIn = prevAppliedTransitionBridge
          ? {
              id: `trans_${appShortId}_${prevAppliedTransitionBridge.sceneId}_to_${sc.sceneId}_visual`,
              presetId: prevAppliedTransitionBridge.presetId,
              duration: prevAppliedTransitionBridge.duration,
              role: 'in' as const,
              fromClipId:
                prevAppliedTransitionBridge.visualClipId || prevAppliedTransitionBridge.sceneClipId,
              toClipId: visualClipId,
            }
          : undefined;
        const visualTransOut = isNotFinalScene
          ? {
              id: `trans_out_${appShortId}_${sc.sceneId}_visual`,
              presetId: sceneTransInfo.presetId,
              duration: sceneTransOutDur,
              role: 'out' as const,
              fromClipId: visualClipId,
            }
          : undefined;

        const visualItem: TimelineItem = {
          id: visualClipId,
          name: `[CB #${sc.sceneNumber}] ${sc.title}`,
          type: isVideo ? 'video' : 'image',
          start: sceneStartSec,
          duration: sceneDurationSec,
          sourceDuration: totalSourceDuration,
          isDurationResolved: true,
          mediaStartOffset: sourceStartSec,
          trimStart: sourceStartSec,
          trimEnd: sourceEndSec,
          playbackRate,
          layerIndex: visualAlloc.layerIndex,
          layerId: visualAlloc.layerId,
          slotId,
          sceneId: sc.sceneId,
          url: rawUrl,
          content: rawUrl,
          visible: true,
          isBackground: wPct >= 95 && hPct >= 95,
          isMuted: true,
          volume: 0,
          opacity: typeof primaryEl.opacity === 'number' ? primaryEl.opacity : 1,
          transform: {
            x: xPct,
            y: yPct,
            baseWidthPercent: wPct,
            baseHeightPercent: hPct,
            scale: 1,
            rotation: 0,
            fit,
          },
          transition: visualTransOut,
          transitionIn: pairedVisualTransIn,
          transitionOut: visualTransOut,
          metadata: {
            source: 'creative_brain',
            planId: plan.planId,
            applicationId,
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber,
            narrativeBeatId: `beat:${sc.sceneId}`,
            assetRequirementId: primaryBinding?.assetRequirementId || primaryEl.slotId,
            assetDecisionId: primaryBinding
              ? `${sc.sceneId}:${primaryBinding.assetRequirementId}`
              : undefined,
            selectedAssetId:
              primaryBinding?.matchedUserAssetId || primaryBinding?.providerAssetId || null,
            provider: primaryBinding?.provider || null,
            providerAssetId: primaryBinding?.providerAssetId || null,
            sourceReference: primaryBinding?.sourcePageUrl || primaryBinding?.resolvedUrl || rawUrl,
            cameraMovement: sc.cameraMovement,
            ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
            visualConcept: sc.visualConcept,
          },
        };

        visualAllocator.registerItem(visualItem);
        newItems.push(visualItem);
        linkedClipIds.push(visualClipId);
        sceneSlotIds.push(slotId);

        newSlots[slotId] = {
          slotId,
          id: slotId,
          label: `${sc.title} (${isVideo ? 'Video' : 'Image'})`,
          description: primaryBinding?.description || sc.visualConcept,
          allowedTypes: ['video', 'image'],
          defaultAssetUrl: rawUrl,
          defaultContent: rawUrl,
          currentAssetUrl: rawUrl,
          assignedContent: rawUrl,
          targetClipId: visualClipId,
          timelineItemId: visualClipId,
          fit,
          aspectRatioPreference: dims.width / dims.height,
          requiredDuration: sceneDurationSec,
          isReplaced: Boolean(primaryBinding?.matchedUserAssetId),
          metadata: {
            source: 'creative_brain',
            sceneId: sc.sceneId,
            assetRequirementId: primaryBinding?.assetRequirementId,
            provider: primaryBinding?.provider,
            providerAssetId: primaryBinding?.providerAssetId,
          },
        };
      }
    }

    // 2. Optional secondary motion video overlay
    if (secondaryMotionVideoEl) {
      const motionSrc = String(
        (secondaryMotionVideoEl as any).src || (secondaryMotionVideoEl as any).mediaUrl || ''
      ).trim();
      if (isValidTimelineMediaUrl(motionSrc)) {
        extractedElementIds.add(secondaryMotionVideoEl.id);
        const motionVidAlloc = visualAllocator.allocate(
          1,
          'Motion Video Overlay',
          sceneStartSec,
          sceneDurationSec
        );
        const motionVidId = `cb_${appShortId}_${sc.sceneId}_motion_vid`;
        const trimStart = Number((secondaryMotionVideoEl as any).trimBefore ?? 0) || 0;
        const motionVidItem: TimelineItem = {
          id: motionVidId,
          name: `[CB #${sc.sceneNumber}] Motion Overlay`,
          type: 'video',
          start: sceneStartSec,
          duration: sceneDurationSec,
          sourceDuration: sceneDurationSec,
          isDurationResolved: true,
          mediaStartOffset: trimStart,
          trimStart,
          trimEnd: Number((trimStart + sceneDurationSec).toFixed(3)),
          playbackRate: Number((secondaryMotionVideoEl as any).playbackRate) || 1,
          layerIndex: motionVidAlloc.layerIndex,
          layerId: motionVidAlloc.layerId,
          sceneId: sc.sceneId,
          url: motionSrc,
          content: motionSrc,
          visible: true,
          isMuted: true,
          volume: 0,
          opacity: secondaryMotionVideoEl.opacity ?? 0.42,
          transform: {
            x: 50,
            y: 50,
            baseWidthPercent: 100,
            baseHeightPercent: 100,
            scale: 1,
            rotation: 0,
            fit: 'cover',
          },
          metadata: {
            source: 'creative_brain',
            planId: plan.planId,
            applicationId,
            sceneId: sc.sceneId,
            ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
            approximatedMixBlendMode: secondaryMotionVideoEl.mixBlendMode,
          },
        };
        visualAllocator.registerItem(motionVidItem);
        newItems.push(motionVidItem);
        linkedClipIds.push(motionVidId);
      }
    }

    // 3. Motion Graphics & Kinetic Typography Scene Item ('scene')
    // Shift element startTimes, keyframes, beatTimesSec, and cameraRig from master stitch offset back to 0-relative clip time
    const filteredElements = rawDoc.elements
      .filter((el) => {
        if (!SUPPORTED_MOTION_ELEMENT_TYPES.has(el.type)) return false;
        if (extractedElementIds.has(el.id)) return false;
        // If base external visual was extracted, remove opaque scene backdrop rectangle so Layer 0 shows through
        if (
          hasBaseExternalClip &&
          el.zIndex === 0 &&
          el.type === 'shape' &&
          (el.id.includes(`backdrop_${sc.sceneId}`) || el.name?.includes('Surface'))
        ) {
          return false;
        }
        return true;
      })
      .map((el) => {
        if (normalizeShift <= 0) return el;
        const shiftedKfs = Array.isArray(el.keyframes)
          ? el.keyframes.map((kf: MotionKeyframe) =>
              kf.timeSpace === 'local'
                ? kf
                : { ...kf, time: Number(Math.max(0, kf.time - normalizeShift).toFixed(3)) }
            )
          : el.keyframes;
        const nextAnim = el.animation ? structuredClone(el.animation) : undefined;
        if (nextAnim?.continuous && Array.isArray((nextAnim.continuous as any).beatTimesSec)) {
          (nextAnim.continuous as any).beatTimesSec = (
            (nextAnim.continuous as any).beatTimesSec as number[]
          ).map((t) => Number(Math.max(0, t - normalizeShift).toFixed(3)));
        }
        return {
          ...el,
          startTime:
            typeof el.startTime === 'number'
              ? Number(Math.max(0, el.startTime - normalizeShift).toFixed(3))
              : el.startTime,
          ...(shiftedKfs ? { keyframes: shiftedKfs } : {}),
          ...(nextAnim ? { animation: nextAnim } : {}),
        };
      });

    if (filteredElements.length > 0) {
      const {
        compiledHtml: _dropHtml,
        compiledCss: _dropCss,
        compiledJs: _dropJs,
        ...rawDocWithoutCompiledBlobs
      } = rawDoc;
      const overlayDoc: MotionGraphicsDocument = {
        ...rawDocWithoutCompiledBlobs,
        id: `cb_native_${appShortId}_${sc.sceneId}`,
        duration: sceneDurationSec,
        elements: filteredElements,
        ...(hasBaseExternalClip
          ? {
              backgroundType: 'transparent' as const,
              backgroundColor: 'transparent',
              backgroundGradient: undefined,
            }
          : {}),
        metadata: {
          ...(rawDoc.metadata || {}),
          ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
          source: 'creative_brain',
          planId: plan.planId,
          applicationId,
          sceneId: sc.sceneId,
          cameraMovement: sc.cameraMovement,
        },
        baseline: rawDoc.baseline
          ? {
              ...rawDoc.baseline,
              duration: sceneDurationSec,
              elements: structuredClone(filteredElements),
              ...(hasBaseExternalClip
                ? {
                    backgroundType: 'transparent' as const,
                    backgroundColor: 'transparent',
                    backgroundGradient: undefined,
                  }
                : {}),
            }
          : undefined,
      };

      const preferredMotionOrder = hasBaseExternalClip ? 1 : 0;
      const motionAlloc = visualAllocator.allocate(
        preferredMotionOrder,
        hasBaseExternalClip ? 'Motion Overlays & Titles' : 'Video 1',
        sceneStartSec,
        sceneDurationSec
      );
      const sceneClipId = `cb_${appShortId}_${sc.sceneId}_scene`;
      currentSceneClipId = sceneClipId;

      const pairedSceneTransIn = prevAppliedTransitionBridge
        ? {
            id: `trans_${appShortId}_${prevAppliedTransitionBridge.sceneId}_to_${sc.sceneId}_scene`,
            presetId: prevAppliedTransitionBridge.presetId,
            duration: prevAppliedTransitionBridge.duration,
            role: 'in' as const,
            fromClipId:
              prevAppliedTransitionBridge.sceneClipId || prevAppliedTransitionBridge.visualClipId,
            toClipId: sceneClipId,
          }
        : undefined;
      const sceneTransOut = isNotFinalScene
        ? {
            id: `trans_out_${appShortId}_${sc.sceneId}_scene`,
            presetId: sceneTransInfo.presetId,
            duration: sceneTransOutDur,
            role: 'out' as const,
            fromClipId: sceneClipId,
          }
        : undefined;

      const motionSceneItem: TimelineItem = {
        id: sceneClipId,
        name: hasBaseExternalClip
          ? `[CB #${sc.sceneNumber}] Motion & Titles`
          : `[CB #${sc.sceneNumber}] ${sc.title}`,
        type: 'scene',
        start: sceneStartSec,
        duration: sceneDurationSec,
        sourceDuration: sceneDurationSec,
        isDurationResolved: true,
        mediaStartOffset: 0,
        trimStart: 0,
        trimEnd: sceneDurationSec,
        layerIndex: motionAlloc.layerIndex,
        layerId: motionAlloc.layerId,
        sceneId: sc.sceneId,
        url: '',
        content: '',
        motionGraphics: overlayDoc,
        visible: true,
        isBackground: !hasBaseExternalClip,
        isMuted: true,
        volume: 0,
        opacity: 1,
        transform: {
          x: 50,
          y: 50,
          baseWidthPercent: 100,
          baseHeightPercent: 100,
          scale: 1,
          rotation: 0,
          fit: 'contain',
        },
        transition: sceneTransOut,
        transitionIn: pairedSceneTransIn,
        transitionOut: sceneTransOut,
        metadata: {
          source: 'creative_brain',
          planId: plan.planId,
          applicationId,
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          narrativeBeatId: `beat:${sc.sceneId}`,
          cameraMovement: sc.cameraMovement,
          ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
          visualConcept: sc.visualConcept,
          scenePalette: rawDoc.metadata?.scenePalette || sc.scenePalette,
          visualExecutionMode: rawDoc.metadata?.visualExecutionMode || sc.visualExecutionMode,
          layoutArchetype: rawDoc.metadata?.layoutArchetype || sc.layoutArchetype,
          executableTypography: rawDoc.metadata?.executableTypography || sc.typography,
          ...(rawDoc.metadata?.resolvedBrandName
            ? { resolvedBrandName: rawDoc.metadata.resolvedBrandName }
            : {}),
        },
      };

      visualAllocator.registerItem(motionSceneItem);
      newItems.push(motionSceneItem);
      linkedClipIds.push(sceneClipId);
    }

    // Back-link previous scene's outgoing transitions to the newly created incoming clip IDs
    if (prevAppliedTransitionBridge) {
      if (prevAppliedTransitionBridge.visualClipId && (currentVisualClipId || currentSceneClipId)) {
        const prevVis = newItems.find((it) => it.id === prevAppliedTransitionBridge!.visualClipId);
        if (prevVis?.transitionOut) {
          prevVis.transitionOut.toClipId = currentVisualClipId || currentSceneClipId;
        }
        if (prevVis?.transition) {
          prevVis.transition.toClipId = currentVisualClipId || currentSceneClipId;
        }
      }
      if (prevAppliedTransitionBridge.sceneClipId && (currentSceneClipId || currentVisualClipId)) {
        const prevSc = newItems.find((it) => it.id === prevAppliedTransitionBridge!.sceneClipId);
        if (prevSc?.transitionOut) {
          prevSc.transitionOut.toClipId = currentSceneClipId || currentVisualClipId;
        }
        if (prevSc?.transition) {
          prevSc.transition.toClipId = currentSceneClipId || currentVisualClipId;
        }
      }
    }

    prevAppliedTransitionBridge = isNotFinalScene
      ? {
          sceneId: sc.sceneId,
          visualClipId: currentVisualClipId,
          sceneClipId: currentSceneClipId,
          presetId: sceneTransInfo.presetId,
          duration: sceneTransOutDur,
        }
      : null;

    // 4. Voiceover Track & StudioBlock
    const narration = compiledScene.audioSpec?.narration;
    let voiceCardId: string | undefined;
    if (
      narration?.hasVoiceover &&
      narration.status === 'resolved' &&
      isValidTimelineMediaUrl(narration.resolvedAudioUrl)
    ) {
      const compiledVoItem = (compiledScene.timelineItems || []).find((i) => i.type === 'voice');
      const voOffset = compiledVoItem ? Math.max(0, compiledVoItem.start || 0) : 0.03;
      const voDuration = compiledVoItem
        ? Math.max(0.4, compiledVoItem.duration)
        : Math.max(0.4, Math.min(sceneDurationSec - 0.05, narration.measuredDurationSec || sceneDurationSec));
      const voStartSec = Number((sceneStartSec + voOffset).toFixed(3));
      const voiceAlloc = audioAllocator.allocate(
        /voice|تعليق|audio 1/i,
        'التعليق الصوتي (Voiceover)',
        voStartSec,
        voDuration
      );

      voiceCardId = uuidv4();
      const voiceClipId = `cb_${appShortId}_${sc.sceneId}_voice`;
      const voiceItem: TimelineItem = {
        id: voiceClipId,
        name: `[CB #${sc.sceneNumber}] Voiceover`,
        type: 'voice',
        start: voStartSec,
        duration: Number(voDuration.toFixed(3)),
        sourceDuration: narration.measuredDurationSec || voDuration,
        isDurationResolved: true,
        trimStart: 0,
        trimEnd: Number(voDuration.toFixed(3)),
        playbackRate: compiledVoItem?.playbackRate || 1.0,
        layerIndex: voiceAlloc.layerIndex,
        layerId: voiceAlloc.layerId,
        sceneId: sc.sceneId,
        blockId: voiceCardId,
        url: narration.resolvedAudioUrl!,
        audioUrl: narration.resolvedAudioUrl!,
        content: narration.spokenScript || '',
        volume: compiledVoItem?.volume ?? 0.9,
        fadeIn: compiledVoItem?.fadeIn ?? 0.02,
        fadeOut: compiledVoItem?.fadeOut ?? 0.04,
        isMuted: false,
        sourceType: 'ai_voice',
        provider: 'elevenlabs',
        visible: true,
        metadata: {
          source: 'creative_brain',
          planId: plan.planId,
          applicationId,
          sceneId: sc.sceneId,
          voiceId: narration.voiceId,
        },
      };

      audioAllocator.registerItem(voiceItem);
      newItems.push(voiceItem);
      linkedClipIds.push(voiceClipId);

      newCards.push({
        id: voiceCardId,
        project_id: projectId,
        block_index: String(baseCards.length + newCards.length),
        content: {
          time: Date.now(),
          blocks: [
            {
              id: uuidv4(),
              type: 'paragraph',
              data: { text: narration.spokenScript || sc.title },
            },
          ],
          version: '2.28.2',
        },
        s3_url: narration.resolvedAudioUrl,
        audioUrl: narration.resolvedAudioUrl,
        created_at: new Date().toISOString(),
        duration: Number(voDuration.toFixed(3)),
        voice: narration.voiceId || 'default',
        speed: compiledVoItem?.playbackRate || 1.0,
        volume: compiledVoItem?.volume ?? 0.9,
        trimStart: 0,
        fadeIn: 0.02,
        fadeOut: 0.04,
        playbackRate: compiledVoItem?.playbackRate || 1.0,
      } as StudioBlock);

      const voReq = (sc.requiredAssets || []).find((r) => r.assetKind === 'voiceover');
      if (voReq) {
        const decId = `${sc.sceneId}:${voReq.assetRequirementId}`;
        assetStatusOverrides[decId] = 'resolved';
        assetSourceOverrides[decId] = narration.resolvedAudioUrl!;
      }
    }

    // 5. Sound Effects
    (compiledScene.audioSpec?.soundEffects || []).forEach((sfx, sfxIdx) => {
      if (!isValidTimelineMediaUrl(sfx.resolvedAudioUrl)) return;
      const compiledSfxItem = (compiledScene.timelineItems || []).find(
        (i) => i.type === 'sfx' && (i.url === sfx.resolvedAudioUrl || i.name === sfx.title)
      );
      const localOffset = Math.max(
        0,
        Math.min(sceneDurationSec - 0.2, Number(sfx.cueTimeOffsetSec) || 0)
      );
      const sfxStartSec = Number((sceneStartSec + localOffset).toFixed(3));
      const sfxDur = Number(
        Math.max(
          0.35,
          Math.min(
            sceneDurationSec - localOffset + 0.25,
            compiledSfxItem?.duration || sfx.matchedDurationSec || 1.2
          )
        ).toFixed(3)
      );
      const sfxAlloc = audioAllocator.allocate(
        /sfx|مؤثرات|sound effect/i,
        'المؤثرات الصوتية (SFX)',
        sfxStartSec,
        sfxDur
      );
      const sfxClipId = `cb_${appShortId}_${sc.sceneId}_sfx_${sfxIdx + 1}`;
      const sfxItem: TimelineItem = {
        id: sfxClipId,
        name: sfx.title || sfx.sfxDescription || `SFX ${sfxIdx + 1}`,
        type: 'sfx',
        start: sfxStartSec,
        duration: sfxDur,
        sourceDuration: sfx.matchedDurationSec || sfxDur,
        isDurationResolved: true,
        trimStart: 0,
        trimEnd: sfxDur,
        layerIndex: sfxAlloc.layerIndex,
        layerId: sfxAlloc.layerId,
        sceneId: sc.sceneId,
        url: sfx.resolvedAudioUrl!,
        audioUrl: sfx.resolvedAudioUrl!,
        content: sfx.sfxDescription,
        volume: compiledSfxItem?.volume ?? 0.34,
        fadeIn: 0.02,
        fadeOut: 0.12,
        isMuted: false,
        visible: true,
        metadata: {
          source: 'creative_brain',
          planId: plan.planId,
          applicationId,
          sceneId: sc.sceneId,
          provider: sfx.provider || 'sfxmint',
          providerAssetId: sfx.providerAssetId,
          license: sfx.license,
        },
      };
      audioAllocator.registerItem(sfxItem);
      newItems.push(sfxItem);
      linkedClipIds.push(sfxClipId);
    });

    // 6. Scene Definition
    const transOut = mapTransitionPresetToNative(
      compiledScene.transitionOut?.originalType,
      compiledScene.transitionOut?.pattern
    );
    const uniqueSceneDefId = baseScenes.some((s) => s.sceneId === sc.sceneId)
      ? `${sc.sceneId}__${appShortId}`
      : sc.sceneId;

    const sceneDef: VideoSceneDefinition = {
      sceneId: uniqueSceneDefId,
      id: uniqueSceneDefId,
      name: sc.title || `Scene ${sc.sceneNumber}`,
      order: baseScenes.length + newScenes.length,
      start: sceneStartSec,
      duration: sceneDurationSec,
      narrativeStage: mapNarrativeRoleToStage(sc.narrativeRole),
      linkedClipIds,
      timelineItemIds: linkedClipIds,
      clipIds: linkedClipIds,
      slotIds: sceneSlotIds.length > 0 ? sceneSlotIds : undefined,
      transitionToNext:
        sc.sceneNumber < (plan.scenes?.length || 0)
          ? {
              presetId: transOut.presetId,
              duration: Math.min(0.5, compiledScene.transitionOut?.durationSec || 0.4),
            }
          : undefined,
      metadata: {
        source: 'creative_brain',
        sourceSceneId: sc.sceneId,
        planId: plan.planId,
        applicationId,
        narrativeBeatId: `beat:${sc.sceneId}`,
        creativeRationale: sc.creativeRationale,
        visualConcept: sc.visualConcept,
        cameraMovement: sc.cameraMovement,
        blockId: voiceCardId,
        scenePalette: rawDoc.metadata?.scenePalette || sc.scenePalette,
        visualExecutionMode: rawDoc.metadata?.visualExecutionMode || sc.visualExecutionMode,
        layoutArchetype: rawDoc.metadata?.layoutArchetype || sc.layoutArchetype,
        executableTypography: rawDoc.metadata?.executableTypography || sc.typography,
        ...(rawDoc.metadata?.resolvedBrandName
          ? { resolvedBrandName: rawDoc.metadata.resolvedBrandName }
          : {}),
      },
    };
    newScenes.push(sceneDef);
    appliedSceneSummaries.push({
      sceneId: sc.sceneId,
      sceneNumber: sc.sceneNumber,
      title: sc.title,
      startSec: sceneStartSec,
      durationSec: sceneDurationSec,
      timelineItemIds: linkedClipIds,
    });
  }

  // 7. Background Music Bed (if resolved on compiledProject.masterTimelineItems)
  const appliedSpanSec = Number(Math.max(0, runningCumulativeStartSec - baseStartSec).toFixed(3));
  const masterMusic = (compiledProject.masterTimelineItems || []).find(
    (i) => i.type === 'music' && isValidTimelineMediaUrl(i.audioUrl || i.url)
  );
  if (masterMusic && appliedSpanSec > 0) {
    const musicUrl = (masterMusic.audioUrl || masterMusic.url)!;
    const musicAlloc = audioAllocator.allocate(
      /music|موسيقى|bgm/i,
      'الموسيقى التصويرية (Music)',
      baseStartSec,
      appliedSpanSec
    );
    const musicClipId = `cb_${appShortId}_music_bed`;
    const musicItem: TimelineItem = {
      id: musicClipId,
      name: masterMusic.name || 'Background Music',
      type: 'music',
      start: baseStartSec,
      duration: appliedSpanSec,
      sourceDuration: appliedSpanSec,
      isDurationResolved: true,
      trimStart: 0,
      trimEnd: appliedSpanSec,
      layerIndex: musicAlloc.layerIndex,
      layerId: musicAlloc.layerId,
      url: musicUrl,
      audioUrl: musicUrl,
      content: masterMusic.content || 'Background Music',
      volume: masterMusic.volume ?? 0.25,
      fadeIn: 0.4,
      fadeOut: 0.8,
      isMuted: false,
      visible: true,
      metadata: {
        source: 'creative_brain',
        planId: plan.planId,
        applicationId,
      },
    };
    audioAllocator.registerItem(musicItem);
    newItems.push(musicItem);
  }

  const mergedItems = [...baseItems, ...newItems];
  const mergedCards = [...baseCards, ...newCards];
  const mergedScenes = [...baseScenes, ...newScenes];
  const mergedSlots = { ...baseSlots, ...newSlots };

  const { layers: finalLayers, visualLayerCount } = visualAllocator.finalizeLayers(mergedItems);

  const palette = plan.creativeDirection?.colorStrategy?.palette;
  const nextStyleTokens: SharedStyleTokens | undefined =
    effectiveMode === 'append' && existingStyleTokens
      ? existingStyleTokens
      : palette
        ? {
            palette: {
              primary: palette.primary,
              accent: palette.accent,
              background: palette.background,
              brand: palette.secondary,
            },
            typography: {
              headlineFont: compiledProject.textDirection === 'rtl' ? 'Cairo' : 'Inter',
              bodyFont: compiledProject.textDirection === 'rtl' ? 'Cairo' : 'Inter',
              fontWeight: 800,
            },
            motion: {
              defaultEasing: 'easeOut',
              defaultTransitionDuration: 0.4,
            },
          }
        : existingStyleTokens;

  const validation = validateScenesAndSlots({
    scenes: mergedScenes,
    assetSlots: mergedSlots,
    styleTokens: nextStyleTokens,
    timelineItems: mergedItems,
  });

  if (!validation.isValid) {
    return noopResult(
      'blocked',
      `Timeline validation failed before commit: ${validation.errors.join('; ')}`
    );
  }

  const contractResult = normalizeCreativeBrainPlan(plan, compiledProject, {
    appliedTimelineItems: newItems,
    appliedScenes: appliedSceneSummaries.map((s) => ({
      sceneId: s.sceneId,
      timelineItemIds: s.timelineItemIds,
      start: s.startSec,
      duration: s.durationSec,
    })),
    assetStatusOverrides,
    assetSourceOverrides,
  });

  if (!contractResult.validation.valid) {
    return noopResult(
      'blocked',
      `Creative Plan Contract validation failed: ${contractResult.validation.errors
        .map((e) => e.message)
        .join('; ')}`
    );
  }

  const appliedItemIds = newItems.map((i) => i.id);
  const appliedRange = {
    startSec: Number(baseStartSec.toFixed(3)),
    endSec: Number(runningCumulativeStartSec.toFixed(3)),
  };

  const applicationRecord: AppliedCreativeBrainRecord = {
    applicationId,
    planId: plan.planId,
    planApplicationKey: readiness.planApplicationKey,
    appliedAt: new Date().toISOString(),
    mode: effectiveMode,
    partial: skippedScenes.length > 0,
    appliedScenes: appliedSceneSummaries,
    skippedScenes,
    warnings,
    timelineItemIds: appliedItemIds,
    cardIds: newCards.map((c) => c.id),
    slotIds: Object.keys(newSlots),
    startSec: appliedRange.startSec,
    endSec: appliedRange.endSec,
  };

  const prevHistory = Array.isArray(aiMetadata.creativeBrainTimelineApplications)
    ? aiMetadata.creativeBrainTimelineApplications
    : [];
  const nextHistory = [
    applicationRecord,
    ...prevHistory.filter((item) => item.applicationId !== applicationRecord.applicationId),
  ].slice(0, 10);

  const nextAiMetadata: ProjectAIMetadata = {
    ...aiMetadata,
    activeCreationEngine: 'creative_brain',
    creativeProductionPlan: plan,
    compiledCreativeProject: compiledProject,
    creativePlanContract: contractResult,
    lastCreativeBrainApplication: applicationRecord,
    creativeBrainTimelineApplications: nextHistory,
  };

  return {
    status: skippedScenes.length > 0 ? 'partially_applied' : 'applied',
    readiness: {
      ...readiness,
      uiState: 'applied',
      alreadyApplied: true,
      sameExactRevision: true,
      existingApplication: applicationRecord,
      canApply: false,
      canApplyPartial: false,
    },
    timelineItems: mergedItems,
    layers: finalLayers,
    manualLayerCount: visualLayerCount,
    scenes: validation.sanitizedScenes || mergedScenes,
    assetSlots: validation.sanitizedSlots || mergedSlots,
    cards: mergedCards,
    styleTokens: validation.sanitizedTokens || nextStyleTokens,
    activePresetId: nextPresetId,
    aiMetadata: nextAiMetadata,
    creativePlanContract: contractResult,
    applicationRecord,
    appliedSceneIds: appliedSceneSummaries.map((s) => s.sceneId),
    appliedItemIds,
    skippedScenes,
    warnings,
    appliedRange,
  };
}

// ============================================================================
// Progressive Live AI Draft Upsert (Isolated Tracks + User-Edit Protection)
// ============================================================================

export type AIDraftSlotRole =
  | 'visual'
  | 'overlay'
  | 'motion'
  | 'voice'
  | `sfx_${number}`
  | 'music_bed';

export interface UpsertAISceneDraftInput {
  generationSessionId: string;
  plan: CreativeProductionPlan;
  scene: CreativeScenePlan;
  compiledScene: CompiledSceneResult;
  sceneStatus?: HonestSceneReadinessStatus;
  aiSourceRevision?: number;
  projectId?: string;
  sceneStartSec?: number;
  sessionBaseStartSec?: number;
  insertionMode?: 'isolated_tracks' | 'append';
  resolvedAssets?: Record<string, ResolvedExternalAsset>;
  masterMusic?: {
    url: string;
    name?: string;
    content?: string;
    volume?: number;
    durationSec?: number;
  } | null;
  existingItems?: TimelineItem[];
  existingLayers?: TimelineLayer[];
  existingCards?: StudioBlock[];
  existingScenes?: VideoSceneDefinition[];
  existingSlots?: Record<string, AssetSlot>;
  existingStyleTokens?: SharedStyleTokens;
  activePresetId?: string;
  aiMetadata?: ProjectAIMetadata;
  isWritable?: boolean;
}

export interface UpsertAISceneDraftResult {
  status: 'upserted' | 'blocked' | 'forbidden';
  error?: string;
  generationSessionId: string;
  sceneId: string;
  sceneStatus: HonestSceneReadinessStatus;
  timelineItems: TimelineItem[];
  layers: TimelineLayer[];
  manualLayerCount: number;
  scenes: VideoSceneDefinition[];
  assetSlots: Record<string, AssetSlot>;
  cards: StudioBlock[];
  styleTokens?: SharedStyleTokens;
  activePresetId: string;
  aiMetadata: ProjectAIMetadata;
  upsertedItemIds: string[];
  deferredUserFields: Array<{ itemId: string; elementId?: string; fields: string[] }>;
  exportReadiness: CreativeBrainExportReadiness;
  warnings: string[];
}

interface PendingAiSuggestionRecord {
  value: unknown;
  aiSourceRevision: number;
  updatedAt: string;
  reason?: string;
}

function sanitizeDraftIdPart(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned || fallback;
}

/**
 * Generates a deterministic RFC-4122-shaped v4 UUID from an arbitrary string seed
 * so progressive voice cards remain idempotent across retries AND valid for Postgres `uuid` columns.
 */
function deterministicDraftUuid(seed: string): string {
  const mix = (init: number, salt: string): number => {
    let h = init >>> 0;
    const str = `${seed}::${salt}`;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  };
  const h1 = mix(0x811c9dc5, 'a').toString(16).padStart(8, '0');
  const h2 = mix(0x9e3779b1, 'b').toString(16).padStart(8, '0');
  const h3 = mix(0x85ebca6b, 'c').toString(16).padStart(8, '0');
  const h4 = mix(0xc2b2ae35, 'd').toString(16).padStart(8, '0');
  const variantByte = ((parseInt(h3.slice(0, 2), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0');
  return `${h1}-${h2.slice(0, 4)}-4${h2.slice(5, 8)}-${variantByte}${h3.slice(2, 4)}-${h3.slice(4, 8)}${h4}`.toLowerCase();
}

export function buildAIDraftItemId(
  generationSessionId: string,
  sceneId: string,
  slotRole: AIDraftSlotRole
): string {
  const sessionShort = sanitizeDraftIdPart(generationSessionId, 'sess').slice(0, 12);
  const safeScene = sanitizeDraftIdPart(sceneId, 'scene');
  if (slotRole === 'music_bed') {
    return `aidraft_${sessionShort}_music_bed`;
  }
  return `aidraft_${sessionShort}_${safeScene}_${slotRole}`;
}

function getModifiedFieldSet(rawFields: unknown): Set<string> {
  if (!Array.isArray(rawFields)) return new Set<string>();
  return new Set(rawFields.filter((f): f is string => typeof f === 'string' && f.trim().length > 0));
}

function isDeepEqualSimple(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

const PROTECTED_ITEM_FIELDS = [
  'name',
  'start',
  'duration',
  'url',
  'audioUrl',
  'content',
  'opacity',
  'volume',
  'fadeIn',
  'fadeOut',
  'playbackRate',
  'transform',
  'textStyle',
  'transition',
  'transitionIn',
  'transitionOut',
] as const;

const PROTECTED_ELEMENT_FIELDS = [
  'text',
  'content',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'scale',
  'opacity',
  'startTime',
  'duration',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'color',
  'textColor',
  'backgroundColor',
  'fillColor',
  'strokeColor',
  'highlightColor',
  'highlightWords',
  'src',
  'mediaUrl',
  'mediaFit',
  'animation',
  'keyframes',
] as const;

function mergeMotionElementRespectingUserEdits(
  existingEl: MotionElement,
  incomingEl: MotionElement,
  aiRevision: number,
  nowIso: string
): { merged: MotionElement; deferredFields: string[] } {
  const exAny = existingEl as any;
  if (exAny.isLocked === true || exAny.ownership === 'user') {
    return { merged: existingEl, deferredFields: ['*'] };
  }

  const modified = getModifiedFieldSet(exAny.userModifiedFields);
  if (modified.size === 0 && exAny.ownership !== 'hybrid') {
    return {
      merged: {
        ...incomingEl,
        ...({
          ownership: 'ai_draft',
          aiSourceRevision: aiRevision,
        } as Record<string, unknown>),
      },
      deferredFields: [],
    };
  }

  const mergedAny: Record<string, any> = {
    ...incomingEl,
    ownership: 'hybrid',
    aiSourceRevision: aiRevision,
    userModifiedFields: Array.from(modified),
    pendingAiSuggestions: { ...(exAny.pendingAiSuggestions || {}) } as Record<
      string,
      PendingAiSuggestionRecord
    >,
  };
  const deferredFields: string[] = [];

  for (const field of PROTECTED_ELEMENT_FIELDS) {
    if (!modified.has(field)) continue;
    const prevVal = exAny[field];
    const nextVal = (incomingEl as any)[field];
    mergedAny[field] = prevVal;
    if (nextVal !== undefined && !isDeepEqualSimple(prevVal, nextVal)) {
      mergedAny.pendingAiSuggestions[field] = {
        value: nextVal,
        aiSourceRevision: aiRevision,
        updatedAt: nowIso,
        reason: 'ai_progressive_update',
      };
      deferredFields.push(field);
    }
  }

  return { merged: mergedAny as MotionElement, deferredFields };
}

function mergeMotionDocumentRespectingUserEdits(
  existingDoc: MotionGraphicsDocument | undefined,
  incomingDoc: MotionGraphicsDocument,
  aiRevision: number,
  nowIso: string
): {
  mergedDoc: MotionGraphicsDocument;
  deferredElements: Array<{ elementId: string; fields: string[] }>;
} {
  if (!existingDoc) {
    return {
      mergedDoc: {
        ...incomingDoc,
        elements: incomingDoc.elements.map((el) => ({
          ...el,
          ...({ ownership: 'ai_draft', aiSourceRevision: aiRevision } as Record<string, unknown>),
        })),
      },
      deferredElements: [],
    };
  }

  const deletedIds = new Set<string>(
    Array.isArray((existingDoc.metadata as any)?.userDeletedElementIds)
      ? ((existingDoc.metadata as any).userDeletedElementIds as string[])
      : []
  );
  const existingById = new Map<string, MotionElement>(
    (existingDoc.elements || []).map((el) => [el.id, el])
  );
  const incomingIds = new Set<string>();
  const mergedElements: MotionElement[] = [];
  const deferredElements: Array<{ elementId: string; fields: string[] }> = [];

  for (const inEl of incomingDoc.elements || []) {
    if (deletedIds.has(inEl.id)) {
      continue; // Honor user deletion tombstone
    }
    incomingIds.add(inEl.id);
    const existingEl = existingById.get(inEl.id);
    if (!existingEl) {
      mergedElements.push({
        ...inEl,
        ...({ ownership: 'ai_draft', aiSourceRevision: aiRevision } as Record<string, unknown>),
      });
    } else {
      const { merged, deferredFields } = mergeMotionElementRespectingUserEdits(
        existingEl,
        inEl,
        aiRevision,
        nowIso
      );
      mergedElements.push(merged);
      if (deferredFields.length > 0) {
        deferredElements.push({ elementId: inEl.id, fields: deferredFields });
      }
    }
  }

  // Preserve purely user-added or user-locked elements that are not in incoming AI doc
  for (const exEl of existingDoc.elements || []) {
    if (incomingIds.has(exEl.id) || deletedIds.has(exEl.id)) continue;
    const exAny = exEl as any;
    if (
      exAny.ownership === 'user' ||
      exAny.isLocked === true ||
      getModifiedFieldSet(exAny.userModifiedFields).size > 0
    ) {
      mergedElements.push(exEl);
    }
  }

  const mergedDoc: MotionGraphicsDocument = {
    ...incomingDoc,
    elements: mergedElements,
    metadata: {
      ...(existingDoc.metadata || {}),
      ...(incomingDoc.metadata || {}),
      ...(deletedIds.size > 0 ? { userDeletedElementIds: Array.from(deletedIds) } : {}),
    },
    baseline: incomingDoc.baseline
      ? {
          ...incomingDoc.baseline,
          elements: structuredClone(incomingDoc.elements || []),
        }
      : existingDoc.baseline,
  };

  return { mergedDoc, deferredElements };
}

function mergeTimelineItemRespectingUserEdits(
  existingItem: TimelineItem | undefined,
  incomingItem: TimelineItem,
  aiRevision: number,
  nowIso: string
): {
  merged: TimelineItem;
  deferred: Array<{ itemId: string; elementId?: string; fields: string[] }>;
} {
  if (!existingItem) {
    return {
      merged: {
        ...incomingItem,
        metadata: {
          ...(incomingItem.metadata || {}),
          ownership: 'ai_draft',
          aiSourceRevision: aiRevision,
        },
      },
      deferred: [],
    };
  }

  const exMeta = (existingItem.metadata || {}) as Record<string, any>;
  if (existingItem.locked === true || exMeta.ownership === 'user') {
    return {
      merged: existingItem,
      deferred: [{ itemId: existingItem.id, fields: ['*'] }],
    };
  }

  const modified = getModifiedFieldSet(exMeta.userModifiedFields);
  const nextSuggestions: Record<string, PendingAiSuggestionRecord> = {
    ...(exMeta.pendingAiSuggestions || {}),
  };
  const deferred: Array<{ itemId: string; elementId?: string; fields: string[] }> = [];
  const deferredItemFields: string[] = [];

  const merged: Record<string, any> = {
    ...incomingItem,
    // Keep stable layer assignment if item already sits on an isolated AI Draft layer
    layerId: existingItem.layerId || incomingItem.layerId,
    layerIndex:
      typeof existingItem.layerIndex === 'number' ? existingItem.layerIndex : incomingItem.layerIndex,
  };

  for (const field of PROTECTED_ITEM_FIELDS) {
    if (!modified.has(field)) continue;
    const prevVal = (existingItem as any)[field];
    const nextVal = (incomingItem as any)[field];
    merged[field] = prevVal;
    if (nextVal !== undefined && !isDeepEqualSimple(prevVal, nextVal)) {
      nextSuggestions[field] = {
        value: nextVal,
        aiSourceRevision: aiRevision,
        updatedAt: nowIso,
        reason: 'ai_progressive_update',
      };
      deferredItemFields.push(field);
    }
  }

  if (deferredItemFields.length > 0) {
    deferred.push({ itemId: existingItem.id, fields: deferredItemFields });
  }

  // Merge nested MotionGraphicsDocument elements with element-level protection
  if (incomingItem.type === 'scene' && incomingItem.motionGraphics) {
    const { mergedDoc, deferredElements } = mergeMotionDocumentRespectingUserEdits(
      existingItem.motionGraphics,
      incomingItem.motionGraphics,
      aiRevision,
      nowIso
    );
    // Keep doc duration synced with final merged item duration
    mergedDoc.duration = merged.duration;
    merged.motionGraphics = mergedDoc;
    for (const de of deferredElements) {
      deferred.push({ itemId: existingItem.id, elementId: de.elementId, fields: de.fields });
    }
  }

  const hasAnyUserModification =
    modified.size > 0 ||
    exMeta.ownership === 'hybrid' ||
    deferred.length > 0 ||
    (merged.motionGraphics?.elements || []).some(
      (el: any) =>
        el.ownership === 'hybrid' ||
        el.ownership === 'user' ||
        el.isLocked === true ||
        getModifiedFieldSet(el.userModifiedFields).size > 0
    );

  merged.metadata = {
    ...exMeta,
    ...(incomingItem.metadata || {}),
    ownership: hasAnyUserModification ? 'hybrid' : 'ai_draft',
    aiSourceRevision: aiRevision,
    ...(modified.size > 0 ? { userModifiedFields: Array.from(modified) } : {}),
    ...(Object.keys(nextSuggestions).length > 0 ? { pendingAiSuggestions: nextSuggestions } : {}),
  };

  return { merged: merged as TimelineItem, deferred };
}

function ensureIsolatedAIDraftLayer(
  layers: TimelineLayer[],
  layerId: string,
  name: string,
  type: 'visual' | 'audio'
): TimelineLayer {
  const existing = layers.find((l) => l.id === layerId);
  if (existing) return existing;

  const sameTypeLayers = layers.filter((l) => (type === 'audio' ? l.type === 'audio' : l.type !== 'audio'));
  const maxOrder = sameTypeLayers.reduce((m, l) => Math.max(m, typeof l.order === 'number' ? l.order : 0), -1);
  const created: TimelineLayer = {
    id: layerId,
    name,
    type,
    order: maxOrder + 1,
    isLocked: false,
    isVisible: true,
    clips: [],
  };
  layers.push(created);
  return created;
}

function finalizeLayersPreservingUserTracks(
  layers: TimelineLayer[],
  allItems: TimelineItem[]
): { layers: TimelineLayer[]; visualLayerCount: number; itemLayerIndexMap: Map<string, number> } {
  const visualLayers = layers
    .filter((l) => l.type !== 'audio')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((l, idx) => ({
      ...l,
      order: idx,
      clips: allItems.filter((it) => !isAudioItemType(it.type) && it.layerId === l.id),
    }));
  const audioLayers = layers
    .filter((l) => l.type === 'audio')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((l, idx) => ({
      ...l,
      order: idx,
      clips: allItems.filter((it) => isAudioItemType(it.type) && it.layerId === l.id),
    }));
  const itemLayerIndexMap = new Map<string, number>();
  for (const vl of visualLayers) itemLayerIndexMap.set(vl.id, vl.order);
  for (const al of audioLayers) itemLayerIndexMap.set(al.id, al.order);

  return {
    layers: [...visualLayers, ...audioLayers],
    visualLayerCount: Math.max(1, visualLayers.length),
    itemLayerIndexMap,
  };
}

function relinkAIDraftPairedTransitions(
  items: TimelineItem[],
  scenes: VideoSceneDefinition[],
  generationSessionId: string,
  sessionShort: string
): TimelineItem[] {
  const sessionScenes = scenes
    .filter((s) => (s.metadata as any)?.generationSessionId === generationSessionId)
    .sort((a, b) => {
      const aNum = Number((a.metadata as any)?.sceneNumber ?? a.order ?? 0);
      const bNum = Number((b.metadata as any)?.sceneNumber ?? b.order ?? 0);
      if (aNum !== bNum) return aNum - bNum;
      return (a.start || 0) - (b.start || 0);
    });

  if (sessionScenes.length === 0) return items;

  const updated = items.map((it) => ({ ...it }));
  const byId = new Map<string, TimelineItem>(updated.map((it) => [it.id, it]));

  const isFieldUserProtected = (it: TimelineItem, field: string): boolean => {
    const meta = (it.metadata || {}) as Record<string, any>;
    if (it.locked || meta.ownership === 'user') return true;
    return getModifiedFieldSet(meta.userModifiedFields).has(field);
  };

  for (let i = 0; i < sessionScenes.length; i++) {
    const currScene = sessionScenes[i];
    const nextScene = i < sessionScenes.length - 1 ? sessionScenes[i + 1] : null;
    const currSourceId = String((currScene.metadata as any)?.sourceSceneId || currScene.sceneId);
    const currVisId = buildAIDraftItemId(generationSessionId, currSourceId, 'visual');
    const currMotId = buildAIDraftItemId(generationSessionId, currSourceId, 'motion');
    const currVis = byId.get(currVisId);
    const currMot = byId.get(currMotId);

    const isFirstScene = i === 0;
    if (isFirstScene) {
      for (const clip of [currVis, currMot]) {
        if (!clip) continue;
        if (!isFieldUserProtected(clip, 'transitionIn')) {
          clip.transitionIn = undefined;
        }
      }
    }

    const isContiguousWithNext =
      nextScene !== null &&
      Math.abs(currScene.start + currScene.duration - nextScene.start) <= 0.25;

    if (!isContiguousWithNext || !nextScene) {
      // Clear stale outgoing transitions on final / non-contiguous scene
      for (const clip of [currVis, currMot]) {
        if (!clip) continue;
        if (!isFieldUserProtected(clip, 'transitionOut')) {
          clip.transitionOut = undefined;
        }
        if (!isFieldUserProtected(clip, 'transition')) {
          clip.transition = undefined;
        }
      }
      continue;
    }

    const nextSourceId = String((nextScene.metadata as any)?.sourceSceneId || nextScene.sceneId);
    const nextVisId = buildAIDraftItemId(generationSessionId, nextSourceId, 'visual');
    const nextMotId = buildAIDraftItemId(generationSessionId, nextSourceId, 'motion');
    const nextVis = byId.get(nextVisId);
    const nextMot = byId.get(nextMotId);

    const transPresetId = currScene.transitionToNext?.presetId || 'cross_dissolve';
    const rawTransDur = currScene.transitionToNext?.duration || 0.4;
    const safeTransDur = Number(
      Math.min(0.5, rawTransDur, currScene.duration * 0.2, nextScene.duration * 0.2).toFixed(3)
    );
    const boundaryTime = Number(nextScene.start.toFixed(3));

    const pairClips = (
      fromClip: TimelineItem | undefined,
      toClip: TimelineItem | undefined,
      suffix: string
    ) => {
      if (!fromClip || !toClip) return;
      const transId = `aidraft_trans_${sessionShort}_${currSourceId}_to_${nextSourceId}_${suffix}`;
      const transOut = {
        id: transId,
        presetId: transPresetId,
        duration: safeTransDur,
        role: 'out' as const,
        fromClipId: fromClip.id,
        toClipId: toClip.id,
        boundaryTime,
      };
      const transIn = {
        id: transId,
        presetId: transPresetId,
        duration: safeTransDur,
        role: 'in' as const,
        fromClipId: fromClip.id,
        toClipId: toClip.id,
        boundaryTime,
      };
      if (!isFieldUserProtected(fromClip, 'transitionOut')) {
        fromClip.transitionOut = transOut;
      }
      if (!isFieldUserProtected(fromClip, 'transition')) {
        fromClip.transition = transOut;
      }
      if (!isFieldUserProtected(toClip, 'transitionIn')) {
        toClip.transitionIn = transIn;
      }
    };

    const clearOutgoing = (clip: TimelineItem | undefined) => {
      if (!clip) return;
      if (!isFieldUserProtected(clip, 'transitionOut')) clip.transitionOut = undefined;
      if (!isFieldUserProtected(clip, 'transition')) clip.transition = undefined;
    };

    // Pair same-track channels cleanly so transitionOut.toClipId === transitionIn.fromClipId
    // never collides across visual vs motion tracks.
    let pairedVisual = false;
    let pairedMotion = false;
    if (currVis && nextVis) {
      pairClips(currVis, nextVis, 'visual');
      pairedVisual = true;
    }
    if (currMot && nextMot) {
      pairClips(currMot, nextMot, 'motion');
      pairedMotion = true;
    }
    if (!pairedVisual && !pairedMotion) {
      if (currVis && nextMot) {
        pairClips(currVis, nextMot, 'cross');
        pairedVisual = true;
      } else if (currMot && nextVis) {
        pairClips(currMot, nextVis, 'cross');
        pairedMotion = true;
      }
    }
    if (currVis && !pairedVisual) clearOutgoing(currVis);
    if (currMot && !pairedMotion) clearOutgoing(currMot);
  }

  return updated;
}

/**
 * Evaluates honest export readiness directly from current timeline items and scenes,
 * blocking export ONLY on critical unresolved requirements (empty visual scenes,
 * invalid/broken URLs, or scenes explicitly tagged `blocked_critical`).
 */
export function evaluateCreativeBrainExportReadiness(params: {
  timelineItems: TimelineItem[];
  scenes: VideoSceneDefinition[];
  generationSessionId?: string;
}): CreativeBrainExportReadiness {
  const { timelineItems, scenes, generationSessionId } = params;
  const placedSessionIds = new Set(
    timelineItems
      .map((it) => (it.metadata as any)?.generationSessionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  );

  if (!generationSessionId && placedSessionIds.size > 0) {
    const hasMatchingScene = scenes.some((s) =>
      placedSessionIds.has(String((s.metadata as any)?.generationSessionId || ''))
    );
    if (hasMatchingScene) {
      const scopedScenes = scenes.filter((s) =>
        placedSessionIds.has(String((s.metadata as any)?.generationSessionId || ''))
      );
      const scopedItems = timelineItems.filter(
        (it) =>
          !((it.metadata as any)?.generationSessionId) ||
          placedSessionIds.has(String((it.metadata as any)?.generationSessionId || ''))
      );
      return evaluateCreativeBrainExportReadinessInner(scopedItems, scopedScenes);
    }
  }

  const targetScenes = generationSessionId
    ? scenes.filter((s) => (s.metadata as any)?.generationSessionId === generationSessionId)
    : scenes;

  const targetItems = generationSessionId
    ? timelineItems.filter((it) => (it.metadata as any)?.generationSessionId === generationSessionId)
    : timelineItems;

  return evaluateCreativeBrainExportReadinessInner(targetItems, targetScenes);
}

function evaluateCreativeBrainExportReadinessInner(
  targetItems: TimelineItem[],
  targetScenes: VideoSceneDefinition[]
): CreativeBrainExportReadiness {
  const criticalBlockers: ExportReadinessBlocker[] = [];
  const warnings: CreativeBrainUnsupportedWarning[] = [];

  if (targetItems.length === 0) {
    criticalBlockers.push({
      code: 'EMPTY_TIMELINE',
      sceneId: 'master',
      sceneNumber: 0,
      message: 'No placed timeline clips exist to export.',
    });
  }

  for (const sc of targetScenes) {
    const sourceSceneId = String((sc.metadata as any)?.sourceSceneId || sc.sceneId);
    const sceneNum = Number((sc.metadata as any)?.sceneNumber ?? sc.order + 1);
    const scStatus = (sc.metadata as any)?.readinessStatus as HonestSceneReadinessStatus | undefined;
    const scItems = targetItems.filter((it) => it.sceneId === sourceSceneId || it.sceneId === sc.sceneId);

    const hasRenderableVisual = scItems.some(
      (it) =>
        (it.type === 'video' && isValidTimelineMediaUrl(it.url || it.content)) ||
        (it.type === 'image' && isValidTimelineMediaUrl(it.url || it.content)) ||
        (it.type === 'scene' && (it.motionGraphics?.elements?.length || 0) > 0)
    );

    if (!hasRenderableVisual) {
      criticalBlockers.push({
        code: 'EMPTY_COMPILED_SCENE',
        sceneId: sourceSceneId,
        sceneNumber: sceneNum,
        message: `Scene #${sceneNum} has no renderable visual elements on the timeline.`,
      });
    }

    if (scStatus === 'blocked_critical') {
      criticalBlockers.push({
        code: 'SCENE_BLOCKED_CRITICAL',
        sceneId: sourceSceneId,
        sceneNumber: sceneNum,
        message: `Scene #${sceneNum} has an unresolved critical asset requirement.`,
      });
    } else if (scStatus === 'ready_with_optional_degradation' || scStatus === 'provisional') {
      warnings.push({
        code: scStatus === 'provisional' ? 'PROVISIONAL_SCENE_STILL_RESOLVING' : 'OPTIONAL_ASSET_DEGRADED',
        sceneId: sourceSceneId,
        sceneNumber: sceneNum,
        message:
          scStatus === 'provisional'
            ? `Scene #${sceneNum} is currently using its provisional procedural composition.`
            : `Scene #${sceneNum} degraded one or more optional assets cleanly.`,
      });
    }

    for (const it of scItems) {
      if (it.type === 'video' || it.type === 'image' || it.type === 'voice' || it.type === 'sfx' || it.type === 'music') {
        const mediaUrl = it.audioUrl || it.url || '';
        if (mediaUrl && !isValidTimelineMediaUrl(mediaUrl)) {
          criticalBlockers.push({
            code: 'INVALID_MEDIA_URL',
            sceneId: sourceSceneId,
            sceneNumber: sceneNum,
            message: `Item "${it.id}" has an invalid media URL "${mediaUrl}".`,
          });
        }
      }
    }
  }

  const status: ExportReadinessStatus =
    criticalBlockers.length > 0
      ? 'blocked_critical'
      : warnings.length > 0
        ? 'ready_with_warnings'
        : 'ready';

  return {
    status,
    ready: criticalBlockers.length === 0,
    criticalBlockers,
    warnings,
  };
}

/**
 * Progressively upserts a single AI Creative Brain scene onto isolated AI Draft tracks
 * (`AI Draft Visual`, `AI Draft Motion`, `AI Draft Voice`, `AI Draft SFX`, `AI Draft Music`)
 * keyed deterministically by `(generationSessionId, sceneId, slotRole)`.
 *
 * Guarantees:
 * - Zero duplicate items across repeated provisional -> asset_resolved -> ready upserts.
 * - Zero mutation of user-owned tracks or non-session clips.
 * - Strict protection of `userModifiedFields`, `ownership === 'user'`, `locked`/`isLocked`,
 *   and `userDeletedElementIds` (queuing conflicting AI updates into `pendingAiSuggestions`).
 * - Automatic paired `transitionOut`/`transitionIn` re-linking across contiguous AI Draft scenes.
 */
export function upsertCreativeBrainSceneToTimeline(
  input: UpsertAISceneDraftInput
): UpsertAISceneDraftResult {
  const {
    generationSessionId,
    plan,
    scene: sc,
    compiledScene,
    sceneStatus = 'provisional',
    aiSourceRevision = 1,
    projectId = '',
    insertionMode = 'isolated_tracks',
    existingItems = [],
    existingLayers = [],
    existingCards = [],
    existingScenes = [],
    existingSlots = {},
    existingStyleTokens,
    activePresetId = 'youtube',
    aiMetadata = {},
    isWritable = true,
  } = input;

  const sessionShort = sanitizeDraftIdPart(generationSessionId, 'sess').slice(0, 12);
  const nowIso = new Date().toISOString();

  const buildNoop = (
    status: 'blocked' | 'forbidden',
    error: string
  ): UpsertAISceneDraftResult => ({
    status,
    error,
    generationSessionId,
    sceneId: sc.sceneId,
    sceneStatus,
    timelineItems: existingItems,
    layers: existingLayers,
    manualLayerCount: Math.max(1, existingLayers.filter((l) => l.type !== 'audio').length),
    scenes: existingScenes,
    assetSlots: existingSlots,
    cards: existingCards,
    styleTokens: existingStyleTokens,
    activePresetId,
    aiMetadata,
    upsertedItemIds: [],
    deferredUserFields: [],
    exportReadiness: evaluateCreativeBrainExportReadiness({
      timelineItems: existingItems,
      scenes: existingScenes,
      generationSessionId,
    }),
    warnings: [error],
  });

  if (!isWritable) {
    return buildNoop('forbidden', 'Project is read-only or not writable.');
  }

  if (!compiledScene?.document) {
    return buildNoop('blocked', `Scene "${sc.sceneId}" has no compiled document to upsert.`);
  }

  const workingLayers = existingLayers.map((l) => ({ ...l, clips: [...(l.clips || [])] }));
  const workingItems = [...existingItems];
  const workingCards = [...existingCards];
  const workingScenes = [...existingScenes];
  const workingSlots = { ...existingSlots };
  const warnings: string[] = [];
  const upsertedItemIds: string[] = [];
  const deferredUserFields: Array<{ itemId: string; elementId?: string; fields: string[] }> = [];

  // Compute non-session placed content to preserve user preset/range cleanly
  const nonSessionItems = workingItems.filter(
    (it) => (it.metadata as any)?.generationSessionId !== generationSessionId
  );
  const nonSessionPlaced = hasPlacedTimelineContent(nonSessionItems, existingCards);
  const existingSessionItems = workingItems.filter(
    (it) => (it.metadata as any)?.generationSessionId === generationSessionId
  );
  const existingSessionScenes = workingScenes.filter(
    (s) => (s.metadata as any)?.generationSessionId === generationSessionId
  );
  const recordedSessionBase =
    existingSessionScenes
      .map((s) => (s.metadata as any)?.sessionBaseStartSec)
      .find((v): v is number => typeof v === 'number' && Number.isFinite(v)) ??
    existingSessionItems
      .map((it) => (it.metadata as any)?.sessionBaseStartSec)
      .find((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const existingSessionBase =
    recordedSessionBase !== undefined
      ? recordedSessionBase
      : existingSessionItems.length > 0
        ? Math.min(...existingSessionItems.map((it) => Math.max(0, it.start || 0)))
        : undefined;

  const baseStartSec =
    typeof input.sessionBaseStartSec === 'number'
      ? Math.max(0, input.sessionBaseStartSec)
      : existingSessionBase !== undefined
        ? existingSessionBase
        : insertionMode === 'append' && nonSessionPlaced.hasContent
          ? nonSessionPlaced.timelineEndSec
          : 0;

  const nextPresetId =
    nonSessionPlaced.hasContent
      ? activePresetId
      : mapCreativeAspectRatioToPresetId(plan.aspectRatio, activePresetId);

  const dims = {
    width: compiledScene.document.width || plan.resolution?.width || 1920,
    height: compiledScene.document.height || plan.resolution?.height || 1080,
  };

  const sceneDurationSec = Number(Math.max(0.5, compiledScene.durationSec || sc.durationSec).toFixed(3));
  // Standalone compiled scenes often have scene-local `startTimeSec === 0`;
  // never let local `0` shadow the global plan offset for scenes after Scene 1.
  let relativeSceneStartSec = 0;
  if (typeof sc.startTimeSec === 'number' && Number.isFinite(sc.startTimeSec) && sc.startTimeSec > 0) {
    relativeSceneStartSec = sc.startTimeSec;
  } else if (
    typeof compiledScene.startTimeSec === 'number' &&
    Number.isFinite(compiledScene.startTimeSec) &&
    compiledScene.startTimeSec > 0
  ) {
    relativeSceneStartSec = compiledScene.startTimeSec;
  } else if (sc.sceneNumber > 1 && Array.isArray(plan.scenes) && plan.scenes.length > 0) {
    relativeSceneStartSec = plan.scenes
      .filter((s) => s.sceneNumber < sc.sceneNumber)
      .reduce((sum, s) => sum + Math.max(0.5, Number(s.durationSec) || 0), 0);
  }
  const sceneStartSec = Number(
    (
      typeof input.sceneStartSec === 'number'
        ? Math.max(0, input.sceneStartSec)
        : baseStartSec + Math.max(0, relativeSceneStartSec)
    ).toFixed(3)
  );

  // Prepare deterministic isolated AI Draft layers (never mutating user tracks)
  const visualLayerId = `aidraft-layer-${sessionShort}-visual`;
  const overlayLayerId = `aidraft-layer-${sessionShort}-overlay`;
  const motionLayerId = `aidraft-layer-${sessionShort}-motion`;
  const voiceLayerId = `aidraft-layer-${sessionShort}-voice`;
  const sfxLayerId = `aidraft-layer-${sessionShort}-sfx`;
  const musicLayerId = `aidraft-layer-${sessionShort}-music`;

  const upsertItemInWorkingList = (incoming: TimelineItem): TimelineItem => {
    const idx = workingItems.findIndex((it) => it.id === incoming.id);
    const existing = idx >= 0 ? workingItems[idx] : undefined;
    const { merged, deferred } = mergeTimelineItemRespectingUserEdits(
      existing,
      incoming,
      aiSourceRevision,
      nowIso
    );
    if (deferred.length > 0) deferredUserFields.push(...deferred);
    if (idx >= 0) {
      workingItems[idx] = merged;
    } else {
      workingItems.push(merged);
    }
    upsertedItemIds.push(merged.id);
    return merged;
  };

  const { primaryEl, secondaryMotionVideoEl, primaryBinding } =
    resolvePrimaryExternalVisualElement(compiledScene);

  const rawDoc = structuredClone(compiledScene.document) as MotionGraphicsDocument;
  const minElStart = rawDoc.elements.reduce(
    (min, el) => (typeof el.startTime === 'number' ? Math.min(min, el.startTime) : min),
    Infinity
  );
  const normalizeShift =
    Number.isFinite(minElStart) && minElStart > sceneDurationSec ? minElStart : 0;

  const rawCameraRig = rawDoc.metadata?.cameraRig;
  const normalizedCameraRig = rawCameraRig
    ? {
        ...rawCameraRig,
        ...(Array.isArray(rawCameraRig.segments)
          ? {
              segments: rawCameraRig.segments.map((seg: any) => ({
                ...seg,
                startSec: Number(Math.max(0, seg.startSec - normalizeShift).toFixed(3)),
                endSec: Number(Math.max(0.05, seg.endSec - normalizeShift).toFixed(3)),
              })),
            }
          : {}),
        ...(Array.isArray(rawCameraRig.pulses)
          ? {
              pulses: rawCameraRig.pulses.map((p: any) => ({
                ...p,
                startSec: Number(Math.max(0, p.startSec - normalizeShift).toFixed(3)),
              })),
            }
          : {}),
      }
    : undefined;

  const extractedElementIds = new Set<string>();
  const linkedClipIds: string[] = [];
  const sceneSlotIds: string[] = [];
  let hasBaseExternalClip = false;

  // 1. Primary External Visual -> Isolated "AI Draft Visual" track
  const visualClipId = buildAIDraftItemId(generationSessionId, sc.sceneId, 'visual');
  if (primaryEl) {
    const rawUrl = String((primaryEl as any).src || (primaryEl as any).mediaUrl || '').trim();
    if (isValidTimelineMediaUrl(rawUrl)) {
      hasBaseExternalClip = true;
      extractedElementIds.add(primaryEl.id);
      const visualLayer = ensureIsolatedAIDraftLayer(
        workingLayers,
        visualLayerId,
        'AI Draft Visual',
        'visual'
      );
      const isVideo = primaryEl.type === 'video';
      const externalMatch =
        (primaryBinding?.assetRequirementId ? input.resolvedAssets?.[primaryBinding.assetRequirementId] : undefined) ||
        (primaryBinding?.matchedUserAssetId ? input.resolvedAssets?.[primaryBinding.matchedUserAssetId] : undefined);
      const trimBeforeRaw = Number((primaryEl as any).trimBefore ?? externalMatch?.trimBeforeSec ?? 0);
      const sourceStartSec = Number(
        (Number.isFinite(trimBeforeRaw) && trimBeforeRaw >= 0 ? trimBeforeRaw : 0).toFixed(3)
      );
      const playbackRate =
        Number((primaryEl as any).playbackRate) > 0 ? Number((primaryEl as any).playbackRate) : 1.0;
      const sourceEndSec = Number((sourceStartSec + sceneDurationSec * playbackRate).toFixed(3));
      const totalSourceDuration = Number(
        Math.max(sourceEndSec, externalMatch?.durationSec || 0, sceneDurationSec).toFixed(3)
      );
      const slotId = `aidraft_slot_${sessionShort}_${sanitizeDraftIdPart(sc.sceneId, 'scene')}`;
      const xPct =
        primaryEl.coordinateSpace === 'px'
          ? Number((((primaryEl.x + primaryEl.width / 2) / dims.width) * 100).toFixed(2))
          : 50;
      const yPct =
        primaryEl.coordinateSpace === 'px'
          ? Number((((primaryEl.y + primaryEl.height / 2) / dims.height) * 100).toFixed(2))
          : 50;
      const wPct =
        primaryEl.coordinateSpace === 'px'
          ? Number(((primaryEl.width / dims.width) * 100).toFixed(2))
          : 100;
      const hPct =
        primaryEl.coordinateSpace === 'px'
          ? Number(((primaryEl.height / dims.height) * 100).toFixed(2))
          : 100;
      const fit = primaryEl.mediaFit === 'contain' ? 'contain' : 'cover';

      upsertItemInWorkingList({
        id: visualClipId,
        name: `[AI #${sc.sceneNumber}] ${sc.title}`,
        type: isVideo ? 'video' : 'image',
        start: sceneStartSec,
        duration: sceneDurationSec,
        sourceDuration: totalSourceDuration,
        isDurationResolved: true,
        mediaStartOffset: sourceStartSec,
        trimStart: sourceStartSec,
        trimEnd: sourceEndSec,
        playbackRate,
        layerIndex: visualLayer.order,
        layerId: visualLayer.id,
        slotId,
        sceneId: sc.sceneId,
        url: rawUrl,
        content: rawUrl,
        visible: true,
        isBackground: wPct >= 95 && hPct >= 95,
        isMuted: true,
        volume: 0,
        opacity: typeof primaryEl.opacity === 'number' ? primaryEl.opacity : 1,
        transform: {
          x: xPct,
          y: yPct,
          baseWidthPercent: wPct,
          baseHeightPercent: hPct,
          scale: 1,
          rotation: 0,
          fit,
        },
        metadata: {
          source: 'creative_brain',
          generationSessionId,
          sessionBaseStartSec: baseStartSec,
          planId: plan.planId,
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          elementRole: 'visual',
          readinessStatus: sceneStatus,
          narrativeBeatId: `beat:${sc.sceneId}`,
          assetRequirementId: primaryBinding?.assetRequirementId || primaryEl.slotId,
          provider: primaryBinding?.provider || null,
          providerAssetId: primaryBinding?.providerAssetId || null,
          sourceReference: primaryBinding?.sourcePageUrl || primaryBinding?.resolvedUrl || rawUrl,
          cameraMovement: sc.cameraMovement,
          ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
          visualConcept: sc.visualConcept,
        },
      });
      linkedClipIds.push(visualClipId);
      sceneSlotIds.push(slotId);

      workingSlots[slotId] = {
        slotId,
        id: slotId,
        label: `${sc.title} (${isVideo ? 'Video' : 'Image'})`,
        description: primaryBinding?.description || sc.visualConcept,
        allowedTypes: ['video', 'image'],
        defaultAssetUrl: rawUrl,
        defaultContent: rawUrl,
        currentAssetUrl: rawUrl,
        assignedContent: rawUrl,
        targetClipId: visualClipId,
        timelineItemId: visualClipId,
        fit,
        aspectRatioPreference: dims.width / dims.height,
        requiredDuration: sceneDurationSec,
        isReplaced: Boolean(primaryBinding?.matchedUserAssetId),
        metadata: {
          source: 'creative_brain',
          generationSessionId,
          sceneId: sc.sceneId,
          assetRequirementId: primaryBinding?.assetRequirementId,
          provider: primaryBinding?.provider,
        },
      };
    }
  }

  // 2. Secondary Motion Video Overlay -> Isolated "AI Draft Overlay" track
  if (secondaryMotionVideoEl) {
    const motionSrc = String(
      (secondaryMotionVideoEl as any).src || (secondaryMotionVideoEl as any).mediaUrl || ''
    ).trim();
    if (isValidTimelineMediaUrl(motionSrc)) {
      extractedElementIds.add(secondaryMotionVideoEl.id);
      const overlayLayer = ensureIsolatedAIDraftLayer(
        workingLayers,
        overlayLayerId,
        'AI Draft Overlay',
        'visual'
      );
      const overlayClipId = buildAIDraftItemId(generationSessionId, sc.sceneId, 'overlay');
      const trimStart = Number((secondaryMotionVideoEl as any).trimBefore ?? 0) || 0;
      upsertItemInWorkingList({
        id: overlayClipId,
        name: `[AI #${sc.sceneNumber}] Motion Overlay`,
        type: 'video',
        start: sceneStartSec,
        duration: sceneDurationSec,
        sourceDuration: sceneDurationSec,
        isDurationResolved: true,
        mediaStartOffset: trimStart,
        trimStart,
        trimEnd: Number((trimStart + sceneDurationSec).toFixed(3)),
        playbackRate: Number((secondaryMotionVideoEl as any).playbackRate) || 1,
        layerIndex: overlayLayer.order,
        layerId: overlayLayer.id,
        sceneId: sc.sceneId,
        url: motionSrc,
        content: motionSrc,
        visible: true,
        isMuted: true,
        volume: 0,
        opacity: secondaryMotionVideoEl.opacity ?? 0.42,
        transform: {
          x: 50,
          y: 50,
          baseWidthPercent: 100,
          baseHeightPercent: 100,
          scale: 1,
          rotation: 0,
          fit: 'cover',
        },
        metadata: {
          source: 'creative_brain',
          generationSessionId,
          sessionBaseStartSec: baseStartSec,
          planId: plan.planId,
          sceneId: sc.sceneId,
          sceneNumber: sc.sceneNumber,
          elementRole: 'overlay',
          readinessStatus: sceneStatus,
        },
      });
      linkedClipIds.push(overlayClipId);
    }
  }

  // 3. Motion Graphics & Kinetic Typography Scene Item -> Isolated "AI Draft Motion" track
  const filteredElements = rawDoc.elements
    .filter((el) => {
      if (!SUPPORTED_MOTION_ELEMENT_TYPES.has(el.type)) return false;
      if (extractedElementIds.has(el.id)) return false;
      if (
        hasBaseExternalClip &&
        el.zIndex === 0 &&
        el.type === 'shape' &&
        (el.id.includes(`backdrop_${sc.sceneId}`) || el.name?.includes('Surface'))
      ) {
        return false;
      }
      return true;
    })
    .map((el) => {
      if (normalizeShift <= 0) return el;
      const shiftedKfs = Array.isArray(el.keyframes)
        ? el.keyframes.map((kf: MotionKeyframe) =>
            kf.timeSpace === 'local'
              ? kf
              : { ...kf, time: Number(Math.max(0, kf.time - normalizeShift).toFixed(3)) }
          )
        : el.keyframes;
      return {
        ...el,
        startTime:
          typeof el.startTime === 'number'
            ? Number(Math.max(0, el.startTime - normalizeShift).toFixed(3))
            : el.startTime,
        ...(shiftedKfs ? { keyframes: shiftedKfs } : {}),
      };
    });

  if (filteredElements.length > 0) {
    // Ensure AI Draft Visual exists below Motion if a visual will ever sit beneath it
    ensureIsolatedAIDraftLayer(workingLayers, visualLayerId, 'AI Draft Visual', 'visual');
    const motionLayer = ensureIsolatedAIDraftLayer(
      workingLayers,
      motionLayerId,
      'AI Draft Motion',
      'visual'
    );
    const {
      compiledHtml: _dropHtml,
      compiledCss: _dropCss,
      compiledJs: _dropJs,
      ...rawDocWithoutCompiledBlobs
    } = rawDoc;
    const motionClipId = buildAIDraftItemId(generationSessionId, sc.sceneId, 'motion');
    const overlayDoc: MotionGraphicsDocument = {
      ...rawDocWithoutCompiledBlobs,
      id: `aidraft_doc_${sessionShort}_${sanitizeDraftIdPart(sc.sceneId, 'scene')}`,
      duration: sceneDurationSec,
      elements: filteredElements,
      ...(hasBaseExternalClip
        ? {
            backgroundType: 'transparent' as const,
            backgroundColor: 'transparent',
            backgroundGradient: undefined,
          }
        : {}),
      metadata: {
        ...(rawDoc.metadata || {}),
        ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
        source: 'creative_brain',
        generationSessionId,
        aiSourceRevision,
        planId: plan.planId,
        sceneId: sc.sceneId,
        cameraMovement: sc.cameraMovement,
      },
      baseline: rawDoc.baseline
        ? {
            ...rawDoc.baseline,
            duration: sceneDurationSec,
            elements: structuredClone(filteredElements),
            ...(hasBaseExternalClip
              ? {
                  backgroundType: 'transparent' as const,
                  backgroundColor: 'transparent',
                  backgroundGradient: undefined,
                }
              : {}),
          }
        : undefined,
    };

    upsertItemInWorkingList({
      id: motionClipId,
      name: hasBaseExternalClip
        ? `[AI #${sc.sceneNumber}] Motion & Titles`
        : `[AI #${sc.sceneNumber}] ${sc.title}`,
      type: 'scene',
      start: sceneStartSec,
      duration: sceneDurationSec,
      sourceDuration: sceneDurationSec,
      isDurationResolved: true,
      mediaStartOffset: 0,
      trimStart: 0,
      trimEnd: sceneDurationSec,
      layerIndex: motionLayer.order,
      layerId: motionLayer.id,
      sceneId: sc.sceneId,
      url: '',
      content: '',
      motionGraphics: overlayDoc,
      visible: true,
      isBackground: !hasBaseExternalClip,
      isMuted: true,
      volume: 0,
      opacity: 1,
      transform: {
        x: 50,
        y: 50,
        baseWidthPercent: 100,
        baseHeightPercent: 100,
        scale: 1,
        rotation: 0,
        fit: 'contain',
      },
      metadata: {
        source: 'creative_brain',
        generationSessionId,
        planId: plan.planId,
        sceneId: sc.sceneId,
        sceneNumber: sc.sceneNumber,
        elementRole: 'motion',
        readinessStatus: sceneStatus,
        narrativeBeatId: `beat:${sc.sceneId}`,
        cameraMovement: sc.cameraMovement,
        ...(normalizedCameraRig ? { cameraRig: normalizedCameraRig } : {}),
        visualConcept: sc.visualConcept,
        scenePalette: rawDoc.metadata?.scenePalette || sc.scenePalette,
        visualExecutionMode: rawDoc.metadata?.visualExecutionMode || sc.visualExecutionMode,
        layoutArchetype: rawDoc.metadata?.layoutArchetype || sc.layoutArchetype,
        executableTypography: rawDoc.metadata?.executableTypography || sc.typography,
      },
    });
    linkedClipIds.push(motionClipId);
  }

  // 4. Voiceover -> Isolated "AI Draft Voice" track
  const narration = compiledScene.audioSpec?.narration;
  let voiceCardId: string | undefined;
  if (
    narration?.hasVoiceover &&
    narration.status === 'resolved' &&
    isValidTimelineMediaUrl(narration.resolvedAudioUrl)
  ) {
    const voiceLayer = ensureIsolatedAIDraftLayer(
      workingLayers,
      voiceLayerId,
      'AI Draft Audio (Voice)',
      'audio'
    );
    const compiledVoItem = (compiledScene.timelineItems || []).find((i) => i.type === 'voice');
    const voOffset = compiledVoItem ? Math.max(0, compiledVoItem.start || 0) : 0.03;
    const voDuration = compiledVoItem
      ? Math.max(0.4, compiledVoItem.duration)
      : Math.max(0.4, Math.min(sceneDurationSec - 0.05, narration.measuredDurationSec || sceneDurationSec));
    const voStartSec = Number((sceneStartSec + voOffset).toFixed(3));
    const voiceClipId = buildAIDraftItemId(generationSessionId, sc.sceneId, 'voice');
    const existingVoice = workingItems.find((it) => it.id === voiceClipId);
    const stableVoiceCardUuid = deterministicDraftUuid(`${generationSessionId}:${sc.sceneId}:voice_card`);
    const existingVoiceIsUuid =
      typeof existingVoice?.blockId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existingVoice.blockId);
    voiceCardId = existingVoiceIsUuid ? existingVoice!.blockId : stableVoiceCardUuid;

    upsertItemInWorkingList({
      id: voiceClipId,
      name: `[AI #${sc.sceneNumber}] Voiceover`,
      type: 'voice',
      start: voStartSec,
      duration: Number(voDuration.toFixed(3)),
      sourceDuration: narration.measuredDurationSec || voDuration,
      isDurationResolved: true,
      trimStart: 0,
      trimEnd: Number(voDuration.toFixed(3)),
      playbackRate: compiledVoItem?.playbackRate || 1.0,
      layerIndex: voiceLayer.order,
      layerId: voiceLayer.id,
      sceneId: sc.sceneId,
      blockId: voiceCardId,
      url: narration.resolvedAudioUrl!,
      audioUrl: narration.resolvedAudioUrl!,
      content: narration.spokenScript || '',
      volume: compiledVoItem?.volume ?? 1.0,
      fadeIn: compiledVoItem?.fadeIn ?? 0.02,
      fadeOut: compiledVoItem?.fadeOut ?? 0.04,
      isMuted: false,
      sourceType: 'ai_voice',
      provider: 'elevenlabs',
      visible: true,
      metadata: {
        source: 'creative_brain',
        generationSessionId,
        planId: plan.planId,
        sceneId: sc.sceneId,
        sceneNumber: sc.sceneNumber,
        elementRole: 'voice',
        voiceId: narration.voiceId,
      },
    });
    linkedClipIds.push(voiceClipId);

    const cardIdx = workingCards.findIndex((c) => c.id === voiceCardId);
    const nextCard: StudioBlock = {
      id: voiceCardId,
      project_id: projectId,
      block_index: String(cardIdx >= 0 ? cardIdx : workingCards.length),
      content: {
        time: Date.now(),
        blocks: [
          {
            id: `${voiceCardId}_p`,
            type: 'paragraph',
            data: { text: narration.spokenScript || sc.title },
          },
        ],
        version: '2.28.2',
      },
      s3_url: narration.resolvedAudioUrl,
      audioUrl: narration.resolvedAudioUrl,
      created_at: nowIso,
      duration: Number(voDuration.toFixed(3)),
      voice: narration.voiceId || 'default',
      speed: compiledVoItem?.playbackRate || 1.0,
      volume: compiledVoItem?.volume ?? 1.0,
      trimStart: 0,
      fadeIn: 0.02,
      fadeOut: 0.04,
      playbackRate: compiledVoItem?.playbackRate || 1.0,
    } as StudioBlock;
    if (cardIdx >= 0) workingCards[cardIdx] = nextCard;
    else workingCards.push(nextCard);
  }

  // 5. Sound Effects -> Isolated "AI Draft Audio (SFX)" track
  (compiledScene.audioSpec?.soundEffects || []).forEach((sfx, sfxIdx) => {
    if (!isValidTimelineMediaUrl(sfx.resolvedAudioUrl)) return;
    const sfxLayer = ensureIsolatedAIDraftLayer(
      workingLayers,
      sfxLayerId,
      'AI Draft Audio (SFX)',
      'audio'
    );
    const compiledSfxItem = (compiledScene.timelineItems || []).find(
      (i) => i.type === 'sfx' && (i.url === sfx.resolvedAudioUrl || i.name === sfx.title)
    );
    const localOffset = Math.max(0, Math.min(sceneDurationSec - 0.2, Number(sfx.cueTimeOffsetSec) || 0));
    const sfxStartSec = Number((sceneStartSec + localOffset).toFixed(3));
    const sfxDur = Number(
      Math.max(
        0.35,
        Math.min(
          sceneDurationSec - localOffset + 0.25,
          compiledSfxItem?.duration || sfx.matchedDurationSec || 1.2
        )
      ).toFixed(3)
    );
    const sfxClipId = buildAIDraftItemId(generationSessionId, sc.sceneId, `sfx_${sfxIdx + 1}`);
    upsertItemInWorkingList({
      id: sfxClipId,
      name: sfx.title || sfx.sfxDescription || `SFX ${sfxIdx + 1}`,
      type: 'sfx',
      start: sfxStartSec,
      duration: sfxDur,
      sourceDuration: sfx.matchedDurationSec || sfxDur,
      isDurationResolved: true,
      trimStart: 0,
      trimEnd: sfxDur,
      layerIndex: sfxLayer.order,
      layerId: sfxLayer.id,
      sceneId: sc.sceneId,
      url: sfx.resolvedAudioUrl!,
      audioUrl: sfx.resolvedAudioUrl!,
      content: sfx.sfxDescription,
      volume: compiledSfxItem?.volume ?? 0.34,
      fadeIn: 0.02,
      fadeOut: 0.12,
      isMuted: false,
      visible: true,
      metadata: {
        source: 'creative_brain',
        generationSessionId,
        planId: plan.planId,
        sceneId: sc.sceneId,
        sceneNumber: sc.sceneNumber,
        elementRole: `sfx_${sfxIdx + 1}`,
        provider: sfx.provider || 'sfxmint',
      },
    });
    linkedClipIds.push(sfxClipId);
  });

  // 6. Upsert VideoSceneDefinition keyed by (generationSessionId, sceneId)
  const transOut = mapTransitionPresetToNative(
    compiledScene.transitionOut?.originalType,
    compiledScene.transitionOut?.pattern
  );
  const existingSceneIdx = workingScenes.findIndex(
    (s) =>
      (s.metadata as any)?.generationSessionId === generationSessionId &&
      ((s.metadata as any)?.sourceSceneId === sc.sceneId || s.sceneId === sc.sceneId)
  );
  const hasNonSessionSceneWithSameId = workingScenes.some(
    (s, idx) => idx !== existingSceneIdx && s.sceneId === sc.sceneId
  );
  const sceneDefId =
    existingSceneIdx >= 0
      ? workingScenes[existingSceneIdx].sceneId
      : hasNonSessionSceneWithSameId
        ? `aidraft_${sessionShort}_${sc.sceneId}`
        : sc.sceneId;

  const nextSceneDef: VideoSceneDefinition = {
    sceneId: sceneDefId,
    id: sceneDefId,
    name: sc.title || `Scene ${sc.sceneNumber}`,
    order: existingSceneIdx >= 0 ? workingScenes[existingSceneIdx].order : sc.sceneNumber - 1,
    start: sceneStartSec,
    duration: sceneDurationSec,
    narrativeStage: mapNarrativeRoleToStage(sc.narrativeRole),
    linkedClipIds,
    timelineItemIds: linkedClipIds,
    clipIds: linkedClipIds,
    slotIds: sceneSlotIds.length > 0 ? sceneSlotIds : undefined,
    transitionToNext:
      sc.sceneNumber < (plan.scenes?.length || 0)
        ? {
            presetId: transOut.presetId,
            duration: Math.min(0.5, compiledScene.transitionOut?.durationSec || 0.4),
          }
        : undefined,
    metadata: {
      source: 'creative_brain',
      generationSessionId,
      sessionBaseStartSec: baseStartSec,
      sourceSceneId: sc.sceneId,
      sceneNumber: sc.sceneNumber,
      planId: plan.planId,
      readinessStatus: sceneStatus,
      aiSourceRevision,
      narrativeBeatId: `beat:${sc.sceneId}`,
      creativeRationale: sc.creativeRationale,
      visualConcept: sc.visualConcept,
      cameraMovement: sc.cameraMovement,
      blockId: voiceCardId,
      scenePalette: rawDoc.metadata?.scenePalette || sc.scenePalette,
      visualExecutionMode: rawDoc.metadata?.visualExecutionMode || sc.visualExecutionMode,
      layoutArchetype: rawDoc.metadata?.layoutArchetype || sc.layoutArchetype,
      executableTypography: rawDoc.metadata?.executableTypography || sc.typography,
    },
  };
  if (existingSceneIdx >= 0) {
    workingScenes[existingSceneIdx] = nextSceneDef;
  } else {
    workingScenes.push(nextSceneDef);
  }

  // 7. Optional session-wide Background Music Bed on isolated "AI Draft Audio (Music)" track
  if (input.masterMusic?.url && isValidTimelineMediaUrl(input.masterMusic.url)) {
    const sessionSceneList = workingScenes.filter(
      (s) => (s.metadata as any)?.generationSessionId === generationSessionId
    );
    const sessionSpanEnd = Math.max(
      sceneStartSec + sceneDurationSec,
      ...sessionSceneList.map((s) => (s.start || 0) + (s.duration || 0))
    );
    const musicSpan = Number(Math.max(0.5, sessionSpanEnd - baseStartSec).toFixed(3));
    const musicLayer = ensureIsolatedAIDraftLayer(
      workingLayers,
      musicLayerId,
      'AI Draft Audio (Music)',
      'audio'
    );
    const musicClipId = buildAIDraftItemId(generationSessionId, 'master', 'music_bed');
    upsertItemInWorkingList({
      id: musicClipId,
      name: input.masterMusic.name || 'Background Music',
      type: 'music',
      start: baseStartSec,
      duration: musicSpan,
      sourceDuration: input.masterMusic.durationSec || musicSpan,
      isDurationResolved: true,
      trimStart: 0,
      trimEnd: musicSpan,
      layerIndex: musicLayer.order,
      layerId: musicLayer.id,
      url: input.masterMusic.url,
      audioUrl: input.masterMusic.url,
      content: input.masterMusic.content || 'Background Music',
      volume: input.masterMusic.volume ?? 0.34,
      fadeIn: 0.4,
      fadeOut: 0.8,
      isMuted: false,
      visible: true,
      metadata: {
        source: 'creative_brain',
        generationSessionId,
        planId: plan.planId,
        elementRole: 'music_bed',
      },
    });
  }

  // 8. Re-link paired transitionOut / transitionIn across contiguous AI Draft scenes only
  const relinkedItems = relinkAIDraftPairedTransitions(
    workingItems,
    workingScenes,
    generationSessionId,
    sessionShort
  );

  // Finalize layers & synchronize layerIndex on AI Draft items without disturbing user layers
  const { layers: finalLayers, visualLayerCount, itemLayerIndexMap } =
    finalizeLayersPreservingUserTracks(workingLayers, relinkedItems);
  const finalItems = relinkedItems
    .map((it) => {
      const mappedIdx = it.layerId ? itemLayerIndexMap.get(it.layerId) : undefined;
      if (mappedIdx !== undefined && mappedIdx !== it.layerIndex) {
        return { ...it, layerIndex: mappedIdx };
      }
      return it;
    })
    .sort((a, b) => ((a.layerIndex ?? 0) - (b.layerIndex ?? 0)) || ((a.start ?? 0) - (b.start ?? 0)));

  const palette = plan.creativeDirection?.colorStrategy?.palette;
  const nextStyleTokens: SharedStyleTokens | undefined =
    nonSessionPlaced.hasContent && existingStyleTokens
      ? existingStyleTokens
      : palette
        ? {
            palette: {
              primary: palette.primary,
              accent: palette.accent,
              background: palette.background,
              brand: palette.secondary,
            },
            typography: {
              headlineFont: plan.textDirection === 'rtl' ? 'Cairo' : 'Inter',
              bodyFont: plan.textDirection === 'rtl' ? 'Cairo' : 'Inter',
              fontWeight: 800,
            },
            motion: {
              defaultEasing: 'easeOut',
              defaultTransitionDuration: 0.4,
            },
          }
        : existingStyleTokens;

  const exportReadiness = evaluateCreativeBrainExportReadiness({
    timelineItems: finalItems,
    scenes: workingScenes,
    generationSessionId,
  });

  const nextAiMetadata: ProjectAIMetadata = {
    ...aiMetadata,
    activeCreationEngine: 'creative_brain',
    creativeProductionPlan: plan,
  };

  return {
    status: 'upserted',
    generationSessionId,
    sceneId: sc.sceneId,
    sceneStatus,
    timelineItems: finalItems,
    layers: finalLayers,
    manualLayerCount: visualLayerCount,
    scenes: workingScenes,
    assetSlots: workingSlots,
    cards: workingCards,
    styleTokens: nextStyleTokens,
    activePresetId: nextPresetId,
    aiMetadata: nextAiMetadata,
    upsertedItemIds,
    deferredUserFields,
    exportReadiness,
    warnings,
  };
}
