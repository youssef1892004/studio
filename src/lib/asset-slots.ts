/**
 * Muejam Studio — AI Video Creator & Smart Template System (Phase 1)
 *
 * Core domain logic for:
 * 1. Replaceable Asset Slots (AssetSlot)
 * 2. Structured Video Scenes (VideoSceneDefinition)
 * 3. Safe, Non-Destructive Asset Replacement Semantics
 * 4. Validation and Sanitization of Incoming Generative Data
 */

import {
  AssetSlot,
  AssetSlotFit,
  NarrativeStage,
  SharedStyleTokens,
  TimelineItem,
  VideoSceneDefinition,
  ProjectAIMetadata,
} from './types';

export interface ReplacementWarning {
  code: 'DURATION_SHORTER_THAN_CLIP' | 'TYPE_MISMATCH' | 'SLOT_NOT_FOUND' | 'ASPECT_RATIO_MISMATCH';
  message: string;
  details?: Record<string, any>;
}

export interface ReplaceAssetOptions {
  items: TimelineItem[];
  slots: Record<string, AssetSlot>;
  slotId: string;
  newAsset?: {
    url: string;
    mediaType: 'video' | 'image';
    width?: number;
    height?: number;
    sourceDuration?: number;
    title?: string;
  };
  // Flexible direct properties for convenience
  newAssetUrl?: string;
  newAssetType?: 'video' | 'image';
  newAssetDuration?: number;
  newAssetDimensions?: { width: number; height: number };
}

export interface ReplaceAssetResult {
  success: boolean;
  updatedItems: TimelineItem[];
  items: TimelineItem[]; // Compatibility alias for updatedItems
  updatedSlots: Record<string, AssetSlot>;
  slots: Record<string, AssetSlot>; // Compatibility alias for updatedSlots
  affectedItemIds: string[];
  warnings: ReplacementWarning[];
  error?: string;
}

/**
 * Safely replaces the media asset associated with a slot across all bound TimelineItems.
 *
 * Guarantees:
 * - Preserves item ID, layerId, layerIndex, timeline start and duration.
 * - Preserves transforms (scale, rotation, coordinates), opacity, and audio volume.
 * - Preserves entrance/exit animations, keyframes, transitions, and filters.
 * - Bounded video duration: if replacement video is shorter than clip duration,
 *   mediaStartOffset is safely clamped to 0 to prevent negative offsets, and a warning is emitted.
 * - No unrelated timeline clips or track positions are shifted or altered.
 */
export function replaceSlotAsset(options: ReplaceAssetOptions): ReplaceAssetResult {
  const { items, slots, slotId } = options;

  const newAsset = options.newAsset || {
    url: options.newAssetUrl || '',
    mediaType: options.newAssetType || 'video',
    sourceDuration: options.newAssetDuration,
    width: options.newAssetDimensions?.width,
    height: options.newAssetDimensions?.height,
  };

  const targetSlot = slots[slotId];
  if (!targetSlot) {
    return {
      success: false,
      updatedItems: items,
      items,
      updatedSlots: slots,
      slots,
      affectedItemIds: [],
      warnings: [
        {
          code: 'SLOT_NOT_FOUND',
          message: `Asset slot "${slotId}" was not found in project slots.`,
        },
      ],
      error: `Asset slot "${slotId}" not found.`,
    };
  }

  const warnings: ReplacementWarning[] = [];

  // Validate allowed media types
  if (!targetSlot.allowedTypes.includes(newAsset.mediaType)) {
    return {
      success: false,
      updatedItems: items,
      items,
      updatedSlots: slots,
      slots,
      affectedItemIds: [],
      warnings: [
        {
          code: 'TYPE_MISMATCH',
          message: `Media type "${newAsset.mediaType}" is not allowed for slot "${slotId}" (allowed: ${targetSlot.allowedTypes.join(', ')}).`,
        },
      ],
      error: `Media type "${newAsset.mediaType}" is not permitted for slot "${slotId}".`,
    };
  }

  // Check aspect ratio divergence if preferred ratio is declared
  if (targetSlot.aspectRatioPreference && newAsset.width && newAsset.height) {
    const assetRatio = newAsset.width / newAsset.height;
    const preferredRatio = targetSlot.aspectRatioPreference;
    const ratioDelta = Math.abs(assetRatio - preferredRatio) / preferredRatio;

    if (ratioDelta > 0.2) {
      warnings.push({
        code: 'ASPECT_RATIO_MISMATCH',
        message: `Asset aspect ratio (${assetRatio.toFixed(2)}) diverges from slot preference (${preferredRatio.toFixed(2)}). Applied fit mode "${targetSlot.fit}".`,
        details: { assetRatio, preferredRatio, fit: targetSlot.fit },
      });
    }
  }

  // 1. Update the slot definition immutably
  const updatedSlots: Record<string, AssetSlot> = {
    ...slots,
    [slotId]: {
      ...targetSlot,
      currentAssetUrl: newAsset.url,
      assignedContent: newAsset.url,
      isReplaced: true,
    },
  };

  const affectedItemIds: string[] = [];

  // 2. Update bound timeline items while strictly preserving layout and editorial properties
  const updatedItems = items.map((item) => {
    // Check if this clip belongs to the target slot (via slotId or targetClipId / timelineItemId)
    const isTarget =
      item.slotId === slotId ||
      (targetSlot.targetClipId && item.id === targetSlot.targetClipId) ||
      (targetSlot.timelineItemId && item.id === targetSlot.timelineItemId);

    if (!isTarget) {
      return item;
    }

    affectedItemIds.push(item.id);

    // Deep-preserve transform object
    const existingTransform = item.transform
      ? { ...item.transform }
      : { x: 50, y: 50, scale: 1, rotation: 0 };

    // Apply slot fit preference
    const slotFit = targetSlot.fit === 'crop' ? 'cover' : (targetSlot.fit as 'cover' | 'contain' | 'fill' | 'native' | undefined);
    const updatedTransform = {
      ...existingTransform,
      fit: slotFit,
    };

    let mediaStartOffset = item.mediaStartOffset ?? 0;
    let sourceDuration = newAsset.sourceDuration ?? item.sourceDuration;

    // Handle video duration boundary checks
    if (newAsset.mediaType === 'video' && typeof newAsset.sourceDuration === 'number') {
      if (newAsset.sourceDuration < item.duration) {
        warnings.push({
          code: 'DURATION_SHORTER_THAN_CLIP',
          message: `Replacement video duration (${newAsset.sourceDuration.toFixed(1)}s) is shorter than clip duration (${item.duration.toFixed(1)}s). Start offset reset to 0 to prevent negative offsets.`,
          details: {
            clipId: item.id,
            clipDuration: item.duration,
            sourceDuration: newAsset.sourceDuration,
          },
        });
        mediaStartOffset = 0; // Prevent out-of-range source seeking
      } else {
        // Clamp offset if offset + duration exceeds new source duration
        if (mediaStartOffset + item.duration > newAsset.sourceDuration) {
          mediaStartOffset = Math.max(0, newAsset.sourceDuration - item.duration);
        }
      }
    }

    const updatedItem: TimelineItem = {
      ...item,
      type: newAsset.mediaType,
      content: newAsset.url,
      url: newAsset.url,
      transform: updatedTransform,
      mediaStartOffset,
      sourceDuration,
      isDurationResolved: typeof sourceDuration === 'number',
    };

    return updatedItem;
  });

  return {
    success: true,
    updatedItems,
    items: updatedItems,
    updatedSlots,
    slots: updatedSlots,
    affectedItemIds,
    warnings,
  };
}

export interface SceneSchemaValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  sanitizedScenes?: VideoSceneDefinition[];
  sanitizedSlots?: Record<string, AssetSlot>;
  sanitizedTokens?: SharedStyleTokens;
}

/**
 * Validates and sanitizes incoming scene, slot, and style-token metadata.
 * Guarantees that AI-generated responses adhere to strict domain rules:
 * - Data only (no executable javascript or script injections)
 * - Positive non-negative numbers
 * - Unique IDs
 * - Valid narrative stages and asset types
 */
export function validateScenesAndSlots(data: {
  scenes?: any[];
  assetSlots?: any;
  styleTokens?: any;
  timelineItems?: TimelineItem[];
}): SceneSchemaValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sanitizedScenes: VideoSceneDefinition[] = [];
  const sanitizedSlots: Record<string, AssetSlot> = {};
  let sanitizedTokens: SharedStyleTokens | undefined = undefined;

  const validNarrativeStages: NarrativeStage[] = [
    'hook',
    'setup',
    'core_explanation',
    'climax',
    'payoff',
    'sponsor',
    'cta',
    'problem',
    'solution',
    'proof',
    'custom',
  ];

  const validFits: AssetSlotFit[] = ['cover', 'contain', 'crop', 'fill'];

  // Helper to sanitize text strings (strip script tags, dangerous HTML)
  const sanitizeText = (str: any): string => {
    if (typeof str !== 'string') return '';
    return str
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/javascript:/gi, '')
      .trim();
  };

  // 1. Validate Asset Slots
  if (data.assetSlots && typeof data.assetSlots === 'object' && !Array.isArray(data.assetSlots)) {
    const slotKeys = Object.keys(data.assetSlots);

    for (const key of slotKeys) {
      const rawSlot = data.assetSlots[key];
      if (!rawSlot || typeof rawSlot !== 'object') {
        warnings.push(`Slot "${key}" is not a valid object and was skipped.`);
        continue;
      }

      const slotId = sanitizeText(rawSlot.slotId || rawSlot.id || key);
      if (!slotId) {
        errors.push(`Slot with key "${key}" has an empty slotId.`);
        continue;
      }

      const label = sanitizeText(rawSlot.label) || slotId;

      let allowedTypes: ('video' | 'image')[] = [];
      if (Array.isArray(rawSlot.allowedTypes)) {
        allowedTypes = rawSlot.allowedTypes.filter((t: any) => t === 'video' || t === 'image');
      }
      if (allowedTypes.length === 0) {
        allowedTypes = ['video', 'image'];
      }

      const fit: AssetSlotFit = validFits.includes(rawSlot.fit) ? rawSlot.fit : 'cover';

      const defaultUrl = typeof rawSlot.defaultAssetUrl === 'string'
        ? sanitizeText(rawSlot.defaultAssetUrl)
        : typeof rawSlot.defaultContent === 'string'
        ? sanitizeText(rawSlot.defaultContent)
        : undefined;

      const currentUrl = typeof rawSlot.currentAssetUrl === 'string'
        ? sanitizeText(rawSlot.currentAssetUrl)
        : typeof rawSlot.assignedContent === 'string'
        ? sanitizeText(rawSlot.assignedContent)
        : undefined;

      const targetClipId = typeof rawSlot.targetClipId === 'string'
        ? sanitizeText(rawSlot.targetClipId)
        : typeof rawSlot.timelineItemId === 'string'
        ? sanitizeText(rawSlot.timelineItemId)
        : undefined;

      sanitizedSlots[slotId] = {
        slotId,
        id: slotId,
        label,
        allowedTypes,
        defaultAssetUrl: defaultUrl,
        defaultContent: defaultUrl,
        currentAssetUrl: currentUrl,
        assignedContent: currentUrl,
        targetClipId,
        timelineItemId: targetClipId,
        fit,
        aspectRatioPreference: typeof rawSlot.aspectRatioPreference === 'number' && rawSlot.aspectRatioPreference > 0
          ? rawSlot.aspectRatioPreference
          : undefined,
        requiredDuration: typeof rawSlot.requiredDuration === 'number' && rawSlot.requiredDuration > 0
          ? rawSlot.requiredDuration
          : undefined,
        isReplaced: Boolean(rawSlot.isReplaced),
        description: typeof rawSlot.description === 'string' ? sanitizeText(rawSlot.description) : undefined,
        metadata: typeof rawSlot.metadata === 'object' && rawSlot.metadata !== null ? rawSlot.metadata : undefined,
      };
    }
  }

  // 2. Validate Scenes
  if (Array.isArray(data.scenes)) {
    const seenSceneIds = new Set<string>();

    for (let i = 0; i < data.scenes.length; i++) {
      const rawScene = data.scenes[i];
      if (!rawScene || typeof rawScene !== 'object') {
        warnings.push(`Scene at index ${i} is not a valid object and was skipped.`);
        continue;
      }

      const sceneId = sanitizeText(rawScene.sceneId || rawScene.id || `scene_${i + 1}`);
      if (seenSceneIds.has(sceneId)) {
        errors.push(`Duplicate sceneId "${sceneId}" detected at index ${i}. Scene IDs must be unique.`);
        continue;
      }
      seenSceneIds.add(sceneId);

      const name = sanitizeText(rawScene.name) || `Scene ${i + 1}`;
      const order = typeof rawScene.order === 'number' && rawScene.order >= 0 ? Math.floor(rawScene.order) : i;
      const start = typeof rawScene.start === 'number' && rawScene.start >= 0 ? rawScene.start : 0;
      const duration = typeof rawScene.duration === 'number' && rawScene.duration > 0 ? rawScene.duration : 3.0;

      const stage: NarrativeStage = validNarrativeStages.includes(rawScene.narrativeStage)
        ? rawScene.narrativeStage
        : 'core_explanation';

      const rawClipIds = rawScene.linkedClipIds || rawScene.timelineItemIds || rawScene.clipIds;
      const linkedClipIds = Array.isArray(rawClipIds)
        ? rawClipIds.map((id: any) => sanitizeText(id)).filter(Boolean)
        : [];

      const slotIds = Array.isArray(rawScene.slotIds)
        ? rawScene.slotIds.map((sId: any) => sanitizeText(sId)).filter(Boolean)
        : [];

      let transitionToNext = undefined;
      if (rawScene.transitionToNext && typeof rawScene.transitionToNext === 'object') {
        const trans = rawScene.transitionToNext;
        transitionToNext = {
          presetId: sanitizeText(trans.presetId) || 'cross_dissolve',
          duration: typeof trans.duration === 'number' && trans.duration > 0 ? Math.min(2.5, trans.duration) : 0.5,
          direction: trans.direction,
          params: typeof trans.params === 'object' ? trans.params : undefined,
        };
      }

      let transitionIn = undefined;
      if (rawScene.transitionIn && typeof rawScene.transitionIn === 'object') {
        const trans = rawScene.transitionIn;
        transitionIn = {
          presetId: sanitizeText(trans.presetId) || 'cross_dissolve',
          duration: typeof trans.duration === 'number' && trans.duration > 0 ? Math.min(2.5, trans.duration) : 0.5,
          direction: trans.direction,
          params: typeof trans.params === 'object' ? trans.params : undefined,
        };
      }

      let transitionOut = undefined;
      if (rawScene.transitionOut && typeof rawScene.transitionOut === 'object') {
        const trans = rawScene.transitionOut;
        transitionOut = {
          presetId: sanitizeText(trans.presetId) || 'cross_dissolve',
          duration: typeof trans.duration === 'number' && trans.duration > 0 ? Math.min(2.5, trans.duration) : 0.5,
          direction: trans.direction,
          params: typeof trans.params === 'object' ? trans.params : undefined,
        };
      }

      sanitizedScenes.push({
        sceneId,
        id: sceneId,
        name,
        order,
        start,
        duration,
        narrativeStage: stage,
        linkedClipIds,
        timelineItemIds: linkedClipIds,
        clipIds: linkedClipIds,
        slotIds: slotIds.length > 0 ? slotIds : undefined,
        styleTokenOverrides: rawScene.styleTokenOverrides,
        transitionToNext,
        transitionIn,
        transitionOut,
        metadata: typeof rawScene.metadata === 'object' && rawScene.metadata !== null ? rawScene.metadata : undefined,
      });
    }

    // Sort sanitized scenes by order ascending
    sanitizedScenes.sort((a, b) => a.order - b.order);
  }

  // 3. Validate Shared Style Tokens
  if (data.styleTokens && typeof data.styleTokens === 'object') {
    const rawTokens = data.styleTokens;
    sanitizedTokens = {};

    if (rawTokens.palette && typeof rawTokens.palette === 'object') {
      sanitizedTokens.palette = {
        primary: sanitizeText(rawTokens.palette.primary) || undefined,
        accent: sanitizeText(rawTokens.palette.accent) || undefined,
        background: sanitizeText(rawTokens.palette.background) || undefined,
        brand: sanitizeText(rawTokens.palette.brand) || undefined,
      };
    }

    if (rawTokens.typography && typeof rawTokens.typography === 'object') {
      sanitizedTokens.typography = {
        headlineFont: sanitizeText(rawTokens.typography.headlineFont) || undefined,
        bodyFont: sanitizeText(rawTokens.typography.bodyFont) || undefined,
        fontWeight: typeof rawTokens.typography.fontWeight === 'number' ? rawTokens.typography.fontWeight : undefined,
      };
    }

    if (rawTokens.motion && typeof rawTokens.motion === 'object') {
      const allowedEasings = ['easeOut', 'easeInOut', 'linear'];
      sanitizedTokens.motion = {
        defaultEasing: allowedEasings.includes(rawTokens.motion.defaultEasing)
          ? rawTokens.motion.defaultEasing
          : 'easeOut',
        defaultTransitionDuration: typeof rawTokens.motion.defaultTransitionDuration === 'number'
          ? Math.max(0.1, Math.min(3.0, rawTokens.motion.defaultTransitionDuration))
          : 0.5,
      };
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    sanitizedScenes: sanitizedScenes.length > 0 ? sanitizedScenes : undefined,
    sanitizedSlots: Object.keys(sanitizedSlots).length > 0 ? sanitizedSlots : undefined,
    sanitizedTokens,
  };
}

/**
 * Creates a standard AssetSlot definition.
 */
export function createAssetSlot(
  slotId: string,
  label: string,
  allowedTypes: ('video' | 'image')[] = ['video', 'image'],
  options: Partial<Omit<AssetSlot, 'slotId' | 'label' | 'allowedTypes'>> = {}
): AssetSlot {
  const defaultUrl = options.defaultAssetUrl || options.defaultContent;
  const currentUrl = options.currentAssetUrl || options.assignedContent;
  const targetClipId = options.targetClipId || options.timelineItemId;

  return {
    slotId,
    id: slotId,
    label,
    allowedTypes,
    fit: options.fit || 'cover',
    isReplaced: options.isReplaced || false,
    defaultAssetUrl: defaultUrl,
    defaultContent: defaultUrl,
    currentAssetUrl: currentUrl,
    assignedContent: currentUrl,
    targetClipId,
    timelineItemId: targetClipId,
    aspectRatioPreference: options.aspectRatioPreference,
    requiredDuration: options.requiredDuration,
    description: options.description,
    ...options,
  };
}

/**
 * Creates a standard VideoSceneDefinition.
 */
export function createVideoSceneDefinition(
  sceneId: string,
  name: string,
  order: number,
  start: number,
  duration: number,
  narrativeStage: NarrativeStage = 'core_explanation',
  options: Partial<Omit<VideoSceneDefinition, 'sceneId' | 'name' | 'order' | 'start' | 'duration' | 'narrativeStage'>> = {}
): VideoSceneDefinition {
  const linkedClipIds = options.linkedClipIds || options.timelineItemIds || options.clipIds || [];
  return {
    sceneId,
    id: sceneId,
    name,
    order,
    start,
    duration,
    narrativeStage,
    linkedClipIds,
    timelineItemIds: linkedClipIds,
    clipIds: linkedClipIds,
    ...options,
  };
}
