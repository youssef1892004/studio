/**
 * Muejam Studio — AI Director Project Builder (Phase 4 Milestone 2)
 *
 * Converts a validated GeneratedDirectorPlan into native, fully editable
 * TimelineItems, TimelineLayers, VideoSceneDefinitions, AssetSlots, and StudioBlocks.
 *
 * Audio Invariants (Milestone 2):
 * 1. Strict mathematical monotonic timing: scenes and clips start at exactly cumulative offsets.
 * 2. Dedicated Layer Identities:
 *    - Layer 0: Visual Track ('visual')
 *    - Layer 1: Text & Titles ('text')
 *    - Layer 2: Voiceover Track ('audio')
 *    - Layer 3: Sound Effects Track ('audio')
 * 3. Prevention of Double Playback:
 *    - Background visuals on Layer 0 are muted (isMuted: true, volume: 0) to prevent embedded video audio from clashing with narration/music.
 * 4. Grounded Audio Materialization:
 *    - Real synthesized narration audio from ElevenLabs materialized on Voiceover Track (vol 0.85, fade in/out).
 *    - Real CC0 sound effects from SFXMint materialized at scene timestamp + offset (vol 0.10-0.35).
 *    - Music intent preserved declaratively (zero fake audio URLs or synthetic placeholder tracks).
 * 5. Full undo/redo and transactional persistence compatibility.
 */

import { v4 as uuidv4 } from 'uuid';
import {
  TimelineItem,
  TimelineLayer,
  StudioBlock,
  VideoSceneDefinition,
  AssetSlot,
  SharedStyleTokens,
  ProjectAIMetadata,
} from '../types';
import { GeneratedDirectorPlan, GeneratedDirectorScene } from '@/server/ai/director/SceneDirectorService';
import { validateScenesAndSlots } from '../asset-slots';

export interface BuiltDirectorProjectResult {
  readonly timelineItems: TimelineItem[];
  readonly layers: TimelineLayer[];
  readonly manualLayerCount: number;
  readonly scenes: VideoSceneDefinition[];
  readonly assetSlots: Record<string, AssetSlot>;
  readonly cards: StudioBlock[];
  readonly styleTokens: SharedStyleTokens;
  readonly aiMetadata: ProjectAIMetadata;
  readonly activePresetId: string;
}

export interface BuildDirectorProjectOptions {
  readonly plan: GeneratedDirectorPlan;
  readonly projectId?: string;
  readonly activePresetId?: string;
  readonly mode?: 'replace' | 'append';
  readonly existingItems?: TimelineItem[];
  readonly existingLayers?: TimelineLayer[];
  readonly existingCards?: StudioBlock[];
  readonly existingScenes?: VideoSceneDefinition[];
  readonly existingSlots?: Record<string, AssetSlot>;
}

export class DirectorProjectBuilder {
  /**
   * Transforms an approved GeneratedDirectorPlan into native project timeline structures.
   */
  public static buildProject(options: BuildDirectorProjectOptions): BuiltDirectorProjectResult {
    const { plan, mode = 'replace' } = options;
    const isAppend = mode === 'append';

    // 1. Resolve timeline start offset
    let baseTime = 0;
    if (isAppend && options.existingItems && options.existingItems.length > 0) {
      baseTime = options.existingItems.reduce(
        (max, item) => Math.max(max, (item.start || 0) + (item.duration || 0)),
        0
      );
    }

    // 2. Resolve Preset: Replace mode applies requested ratio; Append mode preserves existing ratio
    let activePresetId = options.activePresetId || 'youtube';
    if (!isAppend) {
      if (plan.aspectRatio === '9:16') {
        activePresetId = 'tiktok';
      } else if (plan.aspectRatio === '1:1') {
        activePresetId = 'instagram';
      } else if (plan.aspectRatio === '16:9') {
        activePresetId = 'youtube';
      }
    }

    // 3. Resolve Layer Identities
    const visualLayerId = isAppend && options.existingLayers?.find(l => l.order === 0)
      ? options.existingLayers.find(l => l.order === 0)!.id
      : `visual-layer-0-${uuidv4().slice(0, 6)}`;

    const textLayerId = isAppend && options.existingLayers?.find(l => l.order === 1)
      ? options.existingLayers.find(l => l.order === 1)!.id
      : `visual-layer-1-${uuidv4().slice(0, 6)}`;

    const voiceLayerId = isAppend && options.existingLayers?.find(l => l.order === 2 && l.type === 'audio')
      ? options.existingLayers.find(l => l.order === 2 && l.type === 'audio')!.id
      : `audio-layer-voice-${uuidv4().slice(0, 6)}`;

    const sfxLayerId = isAppend && options.existingLayers?.find(l => l.order === 3 && l.type === 'audio')
      ? options.existingLayers.find(l => l.order === 3 && l.type === 'audio')!.id
      : `audio-layer-sfx-${uuidv4().slice(0, 6)}`;

    const newItems: TimelineItem[] = [];
    const newScenes: VideoSceneDefinition[] = [];
    const newSlots: Record<string, AssetSlot> = {};
    const newCards: StudioBlock[] = [];

    let currentTime = baseTime;
    const initialOrder = isAppend && options.existingScenes ? options.existingScenes.length : 0;

    // 4. Build each scene and its bound clips
    plan.scenes.forEach((scene: GeneratedDirectorScene, idx: number) => {
      const sceneOrder = initialOrder + idx;
      const sceneStart = currentTime;
      const sceneDuration = Math.max(1.5, Number(scene.duration) || 5.0);

      const sceneId = scene.sceneId || `scene_${sceneOrder + 1}_${uuidv4().slice(0, 6)}`;
      const slotId = scene.assetSlot?.slotId || `slot_${sceneId}_media`;

      const visualClipId = `clip_${sceneId}_visual_${uuidv4().slice(0, 6)}`;
      const textClipId = scene.headlineText ? `clip_${sceneId}_text_${uuidv4().slice(0, 6)}` : undefined;

      const linkedClipIds: string[] = [visualClipId];
      if (textClipId) linkedClipIds.push(textClipId);

      // 4a. Visual Timeline Item (Layer 0)
      // Muted (isMuted: true, volume: 0) to prevent embedded stock video audio from clashing with voiceover/music
      const slotRole = scene.assetSlot?.userAssetRole;
      const isForegroundRole = slotRole === 'product_image' || slotRole === 'ui_screenshot';
      const isFitContain = scene.assetSlot?.fit === 'contain';
      const isBg = !(isForegroundRole || isFitContain);

      const baseWidth = isForegroundRole ? (slotRole === 'ui_screenshot' ? 80 : 60) : 100;
      const baseHeight = isForegroundRole ? (slotRole === 'ui_screenshot' ? 80 : 60) : 100;

      const visualItem: TimelineItem = {
        id: visualClipId,
        name: `${scene.name} (Visual)`,
        type: scene.visualAssetType === 'image' ? 'image' : 'video',
        start: sceneStart,
        duration: sceneDuration,
        layerIndex: 0,
        layerId: visualLayerId,
        slotId,
        sceneId,
        url: scene.assetSlot?.defaultAssetUrl || '',
        content: scene.assetSlot?.defaultAssetUrl || '',
        visible: true,
        isBackground: isBg,
        isMuted: true, // Prevents unintended double playback between background video sound & narration
        volume: 0,
        transform: {
          x: 50, // 50% = horizontal center of composition canvas
          y: 50, // 50% = vertical center of composition canvas
          baseWidthPercent: baseWidth,
          baseHeightPercent: baseHeight,
          scale: 1,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          opacity: 1,
          anchorX: 0.5,
          anchorY: 0.5,
          fit: isBg ? 'cover' : 'contain',
        },
        animation: scene.animation ? {
          in: scene.animation.in ? {
            type: scene.animation.in.type || 'slide',
            direction: scene.animation.in.direction || 'up',
            duration: scene.animation.in.duration || 0.5,
          } : undefined,
          out: scene.animation.out ? {
            type: scene.animation.out.type || 'fade',
            direction: scene.animation.out.direction,
            duration: scene.animation.out.duration || 0.4,
          } : undefined,
        } : {
          in: { type: 'slide', direction: 'up', duration: 0.5 },
          out: { type: 'fade', duration: 0.4 },
        },
        transition: scene.transitionToNext ? {
          presetId: scene.transitionToNext.presetId || 'cross_dissolve',
          duration: scene.transitionToNext.duration || 0.5,
          direction: scene.transitionToNext.direction,
        } : undefined,
      };
      newItems.push(visualItem);

      // 4b. Text / Headline Overlay Timeline Item (Layer 1)
      if (textClipId && scene.headlineText) {
        const textDuration = Math.min(sceneDuration, 4.5);
        const textItem: TimelineItem = {
          id: textClipId,
          name: scene.headlineText,
          type: 'text',
          start: sceneStart,
          duration: textDuration,
          layerIndex: 1,
          layerId: textLayerId,
          sceneId,
          content: scene.headlineText,
          visible: true,
          textStyle: {
            fontFamily: plan.styleTokens.typography?.headlineFont || 'Cairo',
            fontSize: plan.aspectRatio === '9:16' ? 34 : 44,
            fontWeight: 'bold',
            color: plan.styleTokens.palette?.primary || '#FFFFFF',
            backgroundColor: 'rgba(0, 0, 0, 0.40)',
            padding: 10,
            borderRadius: 8,
            textAlign: 'center',
            lineHeight: 1.25,
            xPosition: 50,
            yPosition: plan.aspectRatio === '9:16' ? 35 : 30,
            textShadow: {
              enabled: true,
              color: 'rgba(0, 0, 0, 0.95)',
              blur: 12,
              x: 2,
              y: 3,
            },
          },
          transform: {
            x: 50, // 50% = horizontal center of composition canvas
            y: plan.aspectRatio === '9:16' ? 35 : 30, // vertical position percent
            baseWidthPercent: 85, // allow 85% width so text doesn't overflow or clip canvas
            scale: 1,
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            opacity: 1,
            anchorX: 0.5,
            anchorY: 0.5,
          },
          animation: {
            in: { type: 'slide', direction: 'up', duration: 0.4 },
            out: { type: 'fade', duration: 0.3 },
          },
        };
        newItems.push(textItem);
      }

      // 4c. Voiceover Audio Timeline Item (Layer 2)
      // Materialized when narration audio is generated via ElevenLabs
      const narrationIntent = scene.audioIntent?.narration;
      const cardId = scene.scriptSegment ? uuidv4() : undefined;

      if (narrationIntent?.audioUrl) {
        const voiceClipId = `clip_${sceneId}_voice_${uuidv4().slice(0, 6)}`;
        const voiceDuration = sceneDuration;
        const voiceItem: TimelineItem = {
          id: voiceClipId,
          name: `${scene.name} (تعليق صوتي)`,
          type: 'voice',
          start: sceneStart,
          duration: voiceDuration,
          sourceDuration: narrationIntent.targetDuration || voiceDuration,
          layerIndex: 2,
          layerId: voiceLayerId,
          sceneId,
          blockId: cardId,
          url: narrationIntent.audioUrl,
          audioUrl: narrationIntent.audioUrl,
          content: scene.scriptSegment,
          volume: 0.85,
          fadeIn: 0.05,
          fadeOut: 0.1,
          isMuted: false,
          sourceType: 'ai_voice',
          provider: 'elevenlabs',
          generationId: narrationIntent.generationId,
          visible: true,
        };
        newItems.push(voiceItem);
        linkedClipIds.push(voiceClipId);
      }

      // 4d. Sound Effects Timeline Items (Layer 3)
      // Materialized from real CC0 SFXMint assets at specified scene offsets
      if (scene.audioIntent?.soundEffects && scene.audioIntent.soundEffects.length > 0) {
        scene.audioIntent.soundEffects.forEach((sfx, sfxIdx) => {
          if (sfx.audioUrl && sfx.status === 'resolved') {
            const sfxClipId = `clip_${sceneId}_sfx_${sfxIdx + 1}_${uuidv4().slice(0, 6)}`;
            const sfxStart = sceneStart + (sfx.startOffsetSec || 0);
            const sfxDuration = Math.max(
              0.5,
              Math.min(sceneDuration - (sfx.startOffsetSec || 0), sfx.durationSec || 1.5)
            );

            const sfxItem: TimelineItem = {
              id: sfxClipId,
              name: sfx.title || sfx.description || `${scene.name} (SFX)`,
              type: 'sfx',
              start: sfxStart,
              duration: sfxDuration,
              sourceDuration: sfx.durationSec || 1.5,
              layerIndex: 3,
              layerId: sfxLayerId,
              sceneId,
              url: sfx.audioUrl,
              audioUrl: sfx.audioUrl,
              content: sfx.title || sfx.description,
              volume: Math.max(0.10, Math.min(0.35, sfx.volume || 0.25)),
              fadeIn: 0.05,
              fadeOut: 0.1,
              isMuted: false,
              visible: true,
            };
            newItems.push(sfxItem);
            linkedClipIds.push(sfxClipId);
          }
        });
      }

      // 4e. AssetSlot Definition (for replaceable visual media)
      newSlots[slotId] = {
        slotId,
        id: slotId,
        label: scene.assetSlot?.label || `${scene.name} (مرئي)`,
        description: scene.assetSlot?.description || scene.visualPrompt,
        allowedTypes: ['video', 'image'],
        defaultAssetUrl: scene.assetSlot?.defaultAssetUrl,
        defaultContent: scene.assetSlot?.defaultAssetUrl,
        currentAssetUrl: scene.assetSlot?.defaultAssetUrl,
        assignedContent: scene.assetSlot?.defaultAssetUrl,
        targetClipId: visualClipId,
        timelineItemId: visualClipId,
        fit: scene.assetSlot?.fit || 'cover',
        aspectRatioPreference: plan.aspectRatio === '9:16' ? 0.5625 : (plan.aspectRatio === '1:1' ? 1.0 : 1.777),
        requiredDuration: sceneDuration,
        isReplaced: Boolean(scene.assetSlot?.defaultAssetUrl),
        metadata: {
          sceneId,
          visualPrompt: scene.visualPrompt,
          searchKeywords: scene.searchKeywords,
        },
      };

      // 4f. VideoSceneDefinition
      newScenes.push({
        sceneId,
        id: sceneId,
        name: scene.name || `المشهد ${sceneOrder + 1}`,
        order: sceneOrder,
        start: sceneStart,
        duration: sceneDuration,
        narrativeStage: scene.narrativeStage,
        linkedClipIds,
        timelineItemIds: linkedClipIds,
        clipIds: linkedClipIds,
        slotIds: [slotId],
        transitionToNext: scene.transitionToNext ? {
          presetId: scene.transitionToNext.presetId || 'cross_dissolve',
          duration: scene.transitionToNext.duration || 0.5,
          direction: scene.transitionToNext.direction,
        } : undefined,
        metadata: {
          scriptSegment: scene.scriptSegment,
          headlineText: scene.headlineText,
          visualPrompt: scene.visualPrompt,
          blockId: cardId,
          audioIntent: scene.audioIntent,
        },
      });

      // 4g. Voice Block (StudioBlock) - Uses pure UUID for PostgreSQL primary key
      if (scene.scriptSegment && cardId) {
        newCards.push({
          id: cardId,
          project_id: options.projectId || '',
          block_index: String(sceneOrder),
          content: {
            time: Date.now(),
            blocks: [
              {
                id: uuidv4(),
                type: 'paragraph',
                data: { text: scene.scriptSegment },
              },
            ],
            version: '2.28.2',
          },
          s3_url: narrationIntent?.audioUrl || '',
          created_at: new Date().toISOString(),
          duration: sceneDuration,
          voice: narrationIntent?.voiceId || 'default',
          speed: 1.0,
          volume: 0.85,
          trimStart: 0,
          fadeIn: 0.05,
          fadeOut: 0.1,
          playbackRate: 1.0,
        } as any);
      }

      currentTime += sceneDuration;
    });

    // 4h. Persistent Brand Logo Overlay Item (Layer 4)
    const logoAsset = plan.brandAssets?.find(a => a.role === 'logo');
    const logoLayerId = isAppend && options.existingLayers?.find(l => l.name.includes('Logo') || l.order === 4)
      ? options.existingLayers.find(l => l.name.includes('Logo') || l.order === 4)!.id
      : `visual-layer-logo-${uuidv4().slice(0, 6)}`;

    if (logoAsset && logoAsset.url) {
      const totalPlanDuration = Math.max(1.5, currentTime - baseTime);
      const placement = logoAsset.logoPlacement || { position: 'top-right', sizePercent: 14, marginPercent: 4 };
      const margin = placement.marginPercent ?? 4;
      const size = placement.sizePercent ?? 14;
      let logoX = 100 - margin;
      let logoY = margin;
      let logoAnchorX = 1.0;
      let logoAnchorY = 0.0;

      if (placement.position === 'top-left') {
        logoX = margin;
        logoY = margin;
        logoAnchorX = 0.0;
        logoAnchorY = 0.0;
      } else if (placement.position === 'bottom-right') {
        logoX = 100 - margin;
        logoY = 100 - margin;
        logoAnchorX = 1.0;
        logoAnchorY = 1.0;
      } else if (placement.position === 'bottom-left') {
        logoX = margin;
        logoY = 100 - margin;
        logoAnchorX = 0.0;
        logoAnchorY = 1.0;
      } else if (placement.position === 'custom') {
        logoX = placement.customX ?? 50;
        logoY = placement.customY ?? 50;
        logoAnchorX = 0.5;
        logoAnchorY = 0.5;
      }

      const logoClipId = `clip_logo_${uuidv4().slice(0, 6)}`;
      const logoItem: TimelineItem = {
        id: logoClipId,
        name: `${logoAsset.name || 'Logo'} (شعار العلامة)`,
        type: 'image',
        start: baseTime,
        duration: totalPlanDuration,
        layerIndex: 4,
        layerId: logoLayerId,
        url: logoAsset.url,
        content: logoAsset.url,
        visible: true,
        isBackground: false,
        transform: {
          x: logoX,
          y: logoY,
          baseWidthPercent: size,
          baseHeightPercent: size,
          scale: 1,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          opacity: placement.opacity ?? 1.0,
          anchorX: logoAnchorX,
          anchorY: logoAnchorY,
          fit: 'contain',
        },
      };
      newItems.push(logoItem);
    }

    // 5. Construct layers (Visual, Text, Voiceover, Sound Effects, Logo)
    let finalLayers: TimelineLayer[] = [];
    if (isAppend && options.existingLayers && options.existingLayers.length > 0) {
      // Map existing layers and append clips
      const updatedExisting = options.existingLayers.map(l => {
        const addedClips = newItems.filter(item => item.layerId === l.id);
        return {
          ...l,
          clips: [...l.clips, ...addedClips],
        };
      });

      // Ensure voice and sfx layers exist if clips were created for them
      const hasVoiceLayer = updatedExisting.some(l => l.id === voiceLayerId);
      if (!hasVoiceLayer) {
        const voiceClips = newItems.filter(i => i.layerId === voiceLayerId);
        updatedExisting.push({
          id: voiceLayerId,
          name: 'التعليق الصوتي (Voiceover)',
          type: 'audio',
          order: 2,
          isLocked: false,
          isVisible: true,
          clips: voiceClips,
        });
      }

      const hasSfxLayer = updatedExisting.some(l => l.id === sfxLayerId);
      if (!hasSfxLayer) {
        const sfxClips = newItems.filter(i => i.layerId === sfxLayerId);
        updatedExisting.push({
          id: sfxLayerId,
          name: 'المؤثرات الصوتية (Sound Effects)',
          type: 'audio',
          order: 3,
          isLocked: false,
          isVisible: true,
          clips: sfxClips,
        });
      }

      if (logoAsset && logoAsset.url && !updatedExisting.some(l => l.id === logoLayerId)) {
        const logoClips = newItems.filter(i => i.layerId === logoLayerId);
        updatedExisting.push({
          id: logoLayerId,
          name: 'شعار العلامة التجارية (Brand Logo)',
          type: 'visual',
          order: 4,
          isLocked: false,
          isVisible: true,
          clips: logoClips,
        });
      }

      finalLayers = updatedExisting;
    } else {
      finalLayers = [
        {
          id: visualLayerId,
          name: 'المسار المرئي (Visual Track)',
          type: 'visual',
          order: 0,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === visualLayerId),
        },
        {
          id: textLayerId,
          name: 'النصوص والعناوين (Text & Titles)',
          type: 'text',
          order: 1,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === textLayerId),
        },
        {
          id: voiceLayerId,
          name: 'التعليق الصوتي (Voiceover)',
          type: 'audio',
          order: 2,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === voiceLayerId),
        },
        {
          id: sfxLayerId,
          name: 'المؤثرات الصوتية (Sound Effects)',
          type: 'audio',
          order: 3,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === sfxLayerId),
        },
      ];

      if (logoAsset && logoAsset.url) {
        finalLayers.push({
          id: logoLayerId,
          name: 'شعار العلامة التجارية (Brand Logo)',
          type: 'visual',
          order: 4,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === logoLayerId),
        });
      }
    }

    // 6. Merge with existing collections if appending
    const finalItems = isAppend && options.existingItems
      ? [...options.existingItems, ...newItems]
      : newItems;

    const finalScenes = isAppend && options.existingScenes
      ? [...options.existingScenes, ...newScenes]
      : newScenes;

    const finalSlots = isAppend && options.existingSlots
      ? { ...options.existingSlots, ...newSlots }
      : newSlots;

    const finalCards = isAppend && options.existingCards
      ? [...options.existingCards, ...newCards]
      : newCards;

    // 7. Schema Validation Gate
    const validation = validateScenesAndSlots({
      scenes: finalScenes,
      assetSlots: finalSlots,
      styleTokens: plan.styleTokens,
      timelineItems: finalItems,
    });

    if (!validation.isValid && validation.errors.length > 0) {
      console.warn('[DirectorProjectBuilder] Schema warnings:', validation.warnings);
      throw new Error(`Director plan validation failed: ${validation.errors.join('; ')}`);
    }

    return {
      timelineItems: finalItems,
      layers: finalLayers,
      manualLayerCount: Math.max(finalLayers.length, 4),
      scenes: validation.sanitizedScenes || finalScenes,
      assetSlots: validation.sanitizedSlots || finalSlots,
      cards: finalCards,
      styleTokens: validation.sanitizedTokens || plan.styleTokens,
      aiMetadata: plan.aiMetadata,
      activePresetId,
    };
  }
}
