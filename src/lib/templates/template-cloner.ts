import { v4 as uuidv4 } from 'uuid';
import { AssetSlot, ProjectDataV2, StudioBlock, TimelineItem, TimelineLayer, VideoSceneDefinition } from '../types';
import { PersonalTemplate, SlotRoleType } from './types';

export interface ClonedProjectStructure {
  projectData: ProjectDataV2;
  voiceBlocks: StudioBlock[];
  timelineItems: TimelineItem[];
  layers: TimelineLayer[];
  scenes: VideoSceneDefinition[];
  assetSlots: Record<string, AssetSlot>;
  idRemappings: {
    layers: Record<string, string>;
    clips: Record<string, string>;
    scenes: Record<string, string>;
    slots: Record<string, string>;
  };
}

/**
 * Creates an independent, deep-cloned native project data structure from a template.
 *
 * Guarantees:
 * - Original template object and internal structures remain completely untouched.
 * - Brand-new UUIDs generated for all layers, clips, scenes, and asset slots.
 * - All internal cross-references (layerId, sceneId, slotId, targetClipId, linkedClipIds) rewired consistently.
 * - Never relies on layerIndex as a persistent identifier.
 * - Preserves transforms, animations, keyframes, transitions, durations, and audio settings.
 */
export function instantiateNativeProjectFromTemplate(
  template: PersonalTemplate,
  options?: {
    preserveBrandAssetsOverride?: boolean;
  }
): ClonedProjectStructure {
  // Deep clone source objects to avoid any shared mutation
  const sourceProjectData: ProjectDataV2 = JSON.parse(JSON.stringify(template.projectData));
  const sourceVoiceBlocks: StudioBlock[] = template.voiceBlocks
    ? JSON.parse(JSON.stringify(template.voiceBlocks))
    : [];

  const shouldPreserveBrand = options?.preserveBrandAssetsOverride ?? template.preserveBrandAssets ?? true;

  // Build ID remapping tables (oldId -> newId)
  const layerMap: Record<string, string> = {};
  const clipMap: Record<string, string> = {};
  const sceneMap: Record<string, string> = {};
  const slotMap: Record<string, string> = {};

  // 1. Generate new Layer IDs
  const rawLayers = Array.isArray(sourceProjectData.layers) ? sourceProjectData.layers : [];
  for (const layer of rawLayers) {
    if (layer && layer.id) {
      layerMap[layer.id] = uuidv4();
    }
  }

  // 2. Generate new Clip IDs across all layers
  for (const layer of rawLayers) {
    if (Array.isArray(layer.clips)) {
      for (const clip of layer.clips) {
        if (clip && clip.id) {
          clipMap[clip.id] = uuidv4();
        }
      }
    }
  }

  // 3. Generate new Scene IDs
  const rawScenes = Array.isArray(sourceProjectData.scenes) ? sourceProjectData.scenes : [];
  for (const scene of rawScenes) {
    const rawSceneId = scene.sceneId || scene.id;
    if (rawSceneId) {
      const newSceneId = `scene_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      sceneMap[rawSceneId] = newSceneId;
      if (scene.id) sceneMap[scene.id] = newSceneId;
      if (scene.sceneId) sceneMap[scene.sceneId] = newSceneId;
    }
  }

  // 4. Generate new Asset Slot IDs
  const rawSlots = sourceProjectData.assetSlots || template.assetSlots || {};
  for (const slotKey of Object.keys(rawSlots)) {
    const slot = rawSlots[slotKey];
    const rawSlotId = slot.slotId || slot.id || slotKey;
    if (rawSlotId) {
      const newSlotId = `slot_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      slotMap[rawSlotId] = newSlotId;
      if (slot.id) slotMap[slot.id] = newSlotId;
      if (slot.slotId) slotMap[slot.slotId] = newSlotId;
      slotMap[slotKey] = newSlotId;
    }
  }

  // 5. Clone and remap Layers & Clips
  const clonedLayers: TimelineLayer[] = rawLayers.map((layer) => {
    const newLayerId = layerMap[layer.id] || uuidv4();
    const clonedClips: TimelineItem[] = (layer.clips || []).map((clip) => {
      const newClipId = clipMap[clip.id] || uuidv4();
      const updatedClip: TimelineItem = {
        ...clip,
        id: newClipId,
        layerId: newLayerId,
        sceneId: clip.sceneId ? (sceneMap[clip.sceneId] || clip.sceneId) : undefined,
        slotId: clip.slotId ? (slotMap[clip.slotId] || clip.slotId) : undefined,
        // Deep copy nested objects
        transform: clip.transform ? { ...clip.transform } : undefined,
        animation: clip.animation ? { ...clip.animation } : undefined,
        crop: clip.crop ? { ...clip.crop } : undefined,
        motionGraphics: clip.motionGraphics ? JSON.parse(JSON.stringify(clip.motionGraphics)) : undefined,
      };

      // Check if this clip was associated with a brand slot that should not be preserved
      if (!shouldPreserveBrand && clip.slotId) {
        const slotConfig = (template.slotsConfig || []).find((sc) => sc.targetClipId === clip.id || sc.slotId === clip.slotId);
        const slotRole: SlotRoleType = (slotConfig?.slotRole || 'custom') as SlotRoleType;
        if (slotRole === 'logo' || slotRole === 'product_image') {
          // Clear current content, mark as awaiting user replacement
          updatedClip.content = '';
          updatedClip.url = undefined;
          (updatedClip as any).needsReplacement = true;
        }
      }

      return updatedClip;
    });

    return {
      ...layer,
      id: newLayerId,
      clips: clonedClips,
    };
  });

  // Flatten cloned clips for convenience
  const allClonedClips: TimelineItem[] = [];
  for (const l of clonedLayers) {
    allClonedClips.push(...l.clips);
  }

  // 6. Clone and remap Scenes
  const clonedScenes: VideoSceneDefinition[] = rawScenes.map((scene) => {
    const rawSceneId = scene.sceneId || scene.id || '';
    const newSceneId = (rawSceneId ? sceneMap[rawSceneId] : undefined) || `scene_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

    // Remap linked clips
    const remappedLinkedClips = (scene.linkedClipIds || scene.clipIds || scene.timelineItemIds || []).map(
      (cId) => clipMap[cId] || cId
    );

    // Remap slot IDs
    const remappedSlotIds = (scene.slotIds || []).map((sId) => slotMap[sId] || sId);

    return {
      ...scene,
      id: newSceneId,
      sceneId: newSceneId,
      linkedClipIds: remappedLinkedClips,
      clipIds: remappedLinkedClips,
      timelineItemIds: remappedLinkedClips,
      slotIds: remappedSlotIds.length > 0 ? remappedSlotIds : undefined,
      // Deep copy transition
      transitionToNext: scene.transitionToNext ? { ...scene.transitionToNext } : undefined,
      transitionIn: scene.transitionIn ? { ...scene.transitionIn } : undefined,
      transitionOut: scene.transitionOut ? { ...scene.transitionOut } : undefined,
      metadata: scene.metadata
        ? {
            ...scene.metadata,
            templateSourceSceneId: rawSceneId,
          }
        : { templateSourceSceneId: rawSceneId },
    };
  });

  // 7. Clone and remap Asset Slots
  const clonedSlots: Record<string, AssetSlot> = {};
  for (const oldKey of Object.keys(rawSlots)) {
    const oldSlot = rawSlots[oldKey];
    const fallbackSlotKey = oldSlot.slotId || oldSlot.id || oldKey;
    const newSlotId = slotMap[oldKey] || (fallbackSlotKey ? slotMap[fallbackSlotKey] : undefined) || `slot_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

    const targetClipId = oldSlot.targetClipId ? (clipMap[oldSlot.targetClipId] || oldSlot.targetClipId) : undefined;
    const timelineItemId = oldSlot.timelineItemId ? (clipMap[oldSlot.timelineItemId] || oldSlot.timelineItemId) : targetClipId;

    let currentAssetUrl = oldSlot.currentAssetUrl || oldSlot.assignedContent;
    let isReplaced = Boolean(oldSlot.isReplaced);

    // If brand assets should not be preserved and slot is brand-related, reset slot asset
    const slotConfig = (template.slotsConfig || []).find((sc) => sc.slotId === oldSlot.slotId || sc.slotId === oldKey);
    const slotRole = slotConfig?.slotRole || 'custom';
    if (!shouldPreserveBrand && (slotRole === 'logo' || slotRole === 'product_image')) {
      currentAssetUrl = undefined;
      isReplaced = false;
    }

    clonedSlots[newSlotId] = {
      ...oldSlot,
      id: newSlotId,
      slotId: newSlotId,
      targetClipId,
      timelineItemId,
      currentAssetUrl,
      assignedContent: currentAssetUrl,
      isReplaced,
      metadata: {
        ...(oldSlot.metadata || {}),
        templateSourceSlotId: oldSlot.slotId || oldKey,
        slotRole,
        sceneId: oldSlot.metadata?.sceneId ? (sceneMap[String(oldSlot.metadata.sceneId)] || String(oldSlot.metadata.sceneId)) : undefined,
      },
    };
  }

  // 8. Clone Voice Blocks
  const clonedVoiceBlocks: StudioBlock[] = sourceVoiceBlocks.map((block) => ({
    ...block,
    id: uuidv4(),
    // Preserve durable audio URLs and text content
  }));

  // 9. Reconstruct final ProjectDataV2
  const finalProjectData: ProjectDataV2 = {
    ...sourceProjectData,
    version: 2,
    kind: 'projectData',
    layers: clonedLayers,
    scenes: clonedScenes,
    assetSlots: clonedSlots,
    styleTokens: sourceProjectData.styleTokens ? JSON.parse(JSON.stringify(sourceProjectData.styleTokens)) : undefined,
    aiMetadata: sourceProjectData.aiMetadata
      ? {
          ...sourceProjectData.aiMetadata,
          templateId: template.id,
          templateName: template.name,
          instantiatedAt: new Date().toISOString(),
        }
      : {
          templateId: template.id,
          templateName: template.name,
          instantiatedAt: new Date().toISOString(),
        },
  };

  return {
    projectData: finalProjectData,
    voiceBlocks: clonedVoiceBlocks,
    timelineItems: allClonedClips,
    layers: clonedLayers,
    scenes: clonedScenes,
    assetSlots: clonedSlots,
    idRemappings: {
      layers: layerMap,
      clips: clipMap,
      scenes: sceneMap,
      slots: slotMap,
    },
  };
}
