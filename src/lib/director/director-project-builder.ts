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
import { resolvePresetStyles, CAPTION_PRESET_CONFIGS } from '@/server/ai/editing/captions/CaptionDesignPresets';
import { CaptionDesignPreset, SemanticCaptionRole } from '@/server/ai/editing/captions/caption-design.types';
import { compileMotionGraphicsDocument } from '@/lib/motion-graphics/compiler';
import { BrandIdentityResolver } from './brand-identity-resolver';
import { BrandConsistencyGuard } from './brand-consistency-guard';
import { AudioContinuityValidator } from '@/server/ai/director/AudioContinuityValidator';
import { normalizeSceneDirectorPlan } from '@/lib/creative-plan-contract';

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
    }    // 3. Resolve Layer Identities & Roles
    // Visual layers (0: Visual, 1: Text, 2: Logo)
    const visualLayerId = isAppend && options.existingLayers?.find(l => l.order === 0 && l.type !== 'audio')
      ? options.existingLayers.find(l => l.order === 0 && l.type !== 'audio')!.id
      : `visual-layer-0-${uuidv4().slice(0, 6)}`;

    const textLayerId = isAppend && options.existingLayers?.find(l => l.order === 1 && l.type !== 'audio')
      ? options.existingLayers.find(l => l.order === 1 && l.type !== 'audio')!.id
      : `visual-layer-1-${uuidv4().slice(0, 6)}`;

    const logoLayerId = isAppend && options.existingLayers?.find(l => l.type !== 'audio' && (l.order === 2 || l.name?.includes('Logo') || l.name?.includes('شعار')))
      ? options.existingLayers.find(l => l.type !== 'audio' && (l.order === 2 || l.name?.includes('Logo') || l.name?.includes('شعار')))!.id
      : `visual-layer-logo-${uuidv4().slice(0, 6)}`;

    // Check if background music is configured/provided
    const musicSource = plan.musicPlan?.audioUrl
      ? { url: plan.musicPlan.audioUrl, title: plan.musicPlan.prompt || 'Background Music Bed' }
      : plan.brandAssets?.find(a => (a.role === 'background_music' || a.mediaType === 'audio') && a.url);
    const hasMusic = Boolean(musicSource?.url);

    // Audio layers (0: Voiceover, 1: Music, 2: SFX)
    const voiceLayerId = isAppend && options.existingLayers?.find(l => l.type === 'audio' && (l.order === 0 || l.name?.includes('Voice') || l.name?.includes('تعليق')))
      ? options.existingLayers.find(l => l.type === 'audio' && (l.order === 0 || l.name?.includes('Voice') || l.name?.includes('تعليق')))!.id
      : `audio-layer-voice-${uuidv4().slice(0, 6)}`;

    const musicLayerId = isAppend && options.existingLayers?.find(l => l.type === 'audio' && (l.order === 1 || l.name?.includes('Music') || l.name?.includes('موسيقى')))
      ? options.existingLayers.find(l => l.type === 'audio' && (l.order === 1 || l.name?.includes('Music') || l.name?.includes('موسيقى')))!.id
      : `audio-layer-music-${uuidv4().slice(0, 6)}`;

    const sfxLayerId = isAppend && options.existingLayers?.find(l => l.type === 'audio' && (l.name?.includes('SFX') || l.name?.includes('مؤثرات') || (hasMusic ? l.order === 2 : l.order === 1)))
      ? options.existingLayers.find(l => l.type === 'audio' && (l.name?.includes('SFX') || l.name?.includes('مؤثرات') || (hasMusic ? l.order === 2 : l.order === 1)))!.id
      : `audio-layer-sfx-${uuidv4().slice(0, 6)}`;

    const sfxLayerIndex = hasMusic ? 2 : 1;

    const newItems: TimelineItem[] = [];
    const newScenes: VideoSceneDefinition[] = [];
    const newSlots: Record<string, AssetSlot> = {};
    const newCards: StudioBlock[] = [];

    // Resolve authoritative project brand identity (Brand-Aware Isolation)
    const resolvedBrand = (plan as any).resolvedBrandIdentity || BrandIdentityResolver.resolve({
      creativeBrief: plan.aiMetadata?.generationPrompt,
      brandAssets: plan.brandAssets,
    });

    let currentTime = baseTime;
    const initialOrder = isAppend && options.existingScenes ? options.existingScenes.length : 0;

    // 4. Build each scene and its bound clips
    plan.scenes.forEach((scene: GeneratedDirectorScene, idx: number) => {
      const sceneOrder = initialOrder + idx;
      const sceneStart = currentTime;
      const rawSceneDuration = Math.max(1.5, Number(scene.duration) || 5.0);
      const narrationDur =
        scene.audioIntent?.narration?.audioUrl &&
          typeof scene.audioIntent?.narration?.targetDuration === 'number' &&
          scene.audioIntent.narration.targetDuration > 0
          ? scene.audioIntent.narration.targetDuration
          : 0;
      // Keep visual scene duration independent from narration duration where possible.
      // Preserves user's requested target duration (e.g. 30s or 60s) without visual collapse.
      // If narration duration exceeds the planned scene duration, expand to prevent speech cutoff.
      const sceneDuration =
        narrationDur > 0
          ? Math.max(rawSceneDuration, Number((0.10 + narrationDur + 0.20).toFixed(2)))
          : rawSceneDuration;

      if ((scene as any).motionGraphics && Math.abs(((scene as any).motionGraphics.duration || 0) - sceneDuration) > 0.05) {
        try {
          const updatedDoc = {
            ...(scene as any).motionGraphics,
            duration: sceneDuration,
          };
          const compiled = compileMotionGraphicsDocument(updatedDoc);
          updatedDoc.compiledHtml = compiled.fullHtml;
          updatedDoc.compiledCss = compiled.css;
          updatedDoc.compiledJs = compiled.js;
          (scene as any).motionGraphics = updatedDoc;
        } catch {
          (scene as any).motionGraphics.duration = sceneDuration;
        }
      }

      const sceneId = scene.sceneId || `scene_${sceneOrder + 1}_${uuidv4().slice(0, 6)}`;
      const slotId = scene.assetSlot?.slotId || `slot_${sceneId}_media`;

      const visualClipId = `clip_${sceneId}_visual_${uuidv4().slice(0, 6)}`;

      const hasTextOrCaption = Boolean(scene.headlineText || scene.scriptSegment || scene.captionText);
      const textClipId = hasTextOrCaption ? `clip_${sceneId}_text_${uuidv4().slice(0, 6)}` : undefined;

      const linkedClipIds: string[] = [visualClipId];
      if (textClipId) linkedClipIds.push(textClipId);

      // 4a. Visual Timeline Item (Layer 0)
      // Muted (isMuted: true, volume: 0) to prevent embedded stock video audio from clashing with voiceover/music
      const slotRole = scene.assetSlot?.userAssetRole;
      const isScreenshot = slotRole === 'ui_screenshot';
      const isProduct = slotRole === 'product_image';
      const isLogoAsset = slotRole === 'logo' || (scene.narrativeStage === 'cta' && (scene.assetSlot?.defaultAssetUrl?.includes('logo') || scene.assetSlot?.label?.includes('شعار')));
      const isProductDemo = isScreenshot || (isProduct && (scene.narrativeStage === 'core_explanation' || scene.narrativeStage === 'solution' || scene.narrativeStage === 'setup' || scene.narrativeStage === 'problem'));
      const isForegroundRole = isScreenshot || isProduct || isLogoAsset;
      const isFitContain = scene.assetSlot?.fit === 'contain' || isForegroundRole;
      const isBg = !isForegroundRole;

      const isMotionScene = scene.visualAssetType === 'motion' || scene.visualAssetType === 'scene' || Boolean((scene as any).motionGraphics);

      let baseWidth = 100;
      let baseHeight = 100;
      let visualY = 50;

      if (isMotionScene) {
        // Full composition canvas contract: Motion graphics documents manage their own internal layout,
        // margins, badges, and card bounds. They must always occupy 100% of the canvas at (50, 50).
        // Scaling a motion scene down to 42% causes the entire scene to render in a shrunken box with black borders!
        baseWidth = 100;
        baseHeight = 100;
        visualY = 50;
      } else if (isProductDemo) {
        // High-readability product UI framing: maximize width and height to fill canvas cleanly without massive black voids
        baseWidth = plan.aspectRatio === '9:16' ? 96 : 96;
        baseHeight = plan.aspectRatio === '9:16' ? 82 : 92;
        visualY = plan.aspectRatio === '9:16' ? 50 : 52;
      } else if (isLogoAsset) {
        // Dedicated centered brand card presentation for raw logo image clips (non-motion)
        baseWidth = plan.aspectRatio === '9:16' ? 52 : 42;
        baseHeight = plan.aspectRatio === '9:16' ? 52 : 42;
        visualY = plan.aspectRatio === '9:16' ? 36 : 38;
      } else if (isProduct) {
        baseWidth = 80;
        baseHeight = 80;
        visualY = 50;
      }

      // ANIMATION & TRANSITION CONTINUITY:
      // 1. Scene 1 (idx === 0) MUST have in: undefined so frame 0 renders at 100% full opacity immediately!
      // 2. The closing outro card must not have an entrance opacity delay that creates a black gap!
      // 3. Outro card must remain fully visible through the final frame of the 30s project (animOut: undefined).
      // 4. If a scene has a transition to the next scene, mark role: 'out' and calculate explicit frame boundaries at the end of the scene.
      const isFirstScene = idx === 0;
      const isOutroScene = idx === plan.scenes.length - 1;
      const hasTransitionNext = Boolean(scene.transitionToNext) && idx < plan.scenes.length - 1;

      let animIn: any = undefined;
      if (!isFirstScene) {
        if (isProductDemo) {
          // Subtle, supported motion: gentle scale entrance so interface feels dynamic without being disorienting
          animIn = {
            type: 'scale',
            duration: 0.5,
            easing: 'easeOut',
          };
        } else if (isOutroScene) {
          animIn = {
            type: 'fade',
            duration: 0.4,
          };
        } else {
          animIn = scene.animation?.in ? {
            type: scene.animation.in.type || 'slide',
            direction: scene.animation.in.direction || 'up',
            duration: scene.animation.in.duration || 0.4,
          } : undefined;
        }
      }

      let animOut: any = undefined;
      if (!hasTransitionNext && !isOutroScene && scene.animation?.out) {
        animOut = {
          type: scene.animation.out.type || 'fade',
          direction: scene.animation.out.direction,
          duration: scene.animation.out.duration || 0.3,
        };
      }

      // TRANSITION CONTINUITY:
      // Ensure outgoing transitions are correctly bounded to the scene exit and never trigger at frame 0.
      const transDuration = Math.min(0.5, sceneDuration * 0.2);
      const nextScene = plan.scenes[idx + 1];
      const isNextMotion = nextScene && (nextScene.visualAssetType === 'motion' || nextScene.visualAssetType === 'scene' || Boolean((nextScene as any).motionGraphics));
      const transNext = (scene.transitionToNext && idx < plan.scenes.length - 1) ? {
        presetId: ((idx === plan.scenes.length - 2 || isNextMotion) && scene.transitionToNext.presetId === 'fade_black')
          ? 'cross_dissolve'
          : (scene.transitionToNext.presetId || 'cross_dissolve'),
        duration: transDuration,
        direction: scene.transitionToNext.direction,
        role: 'out' as const,
        transitionStartFrame: Math.max(0, Math.round((sceneStart + sceneDuration - transDuration) * ((plan as any).fps || 30))),
        transitionEndFrame: Math.round((sceneStart + sceneDuration) * ((plan as any).fps || 30)),
      } : undefined;

      const visualItemType = isMotionScene
        ? 'scene'
        : (scene.visualAssetType === 'image' ? 'image' : 'video');

      const visualItem: TimelineItem = {
        id: visualClipId,
        type: visualItemType,
        start: sceneStart,
        duration: sceneDuration,
        sourceDuration: sceneDuration,
        isDurationResolved: true,
        mediaStartOffset: 0,
        trimStart: 0,
        trimEnd: sceneDuration,
        layerIndex: 0,
        layerId: visualLayerId,
        slotId,
        sceneId,
        name: scene.name || scene.headlineText,
        url: isMotionScene ? '' : (scene.assetSlot?.defaultAssetUrl || ''),
        content: isMotionScene ? '' : (scene.assetSlot?.defaultAssetUrl || ''),
        motionGraphics: isMotionScene ? (scene as any).motionGraphics : undefined,
        remotionScene: (scene as any).remotionScene,
        visible: true,
        isBackground: isBg,
        isMuted: true, // Prevents unintended double playback between background video sound & narration
        volume: 0,
        opacity: 1,
        transform: {
          x: 50, // 50% = horizontal center of composition canvas
          y: visualY,
          baseWidthPercent: baseWidth,
          baseHeightPercent: baseHeight,
          scale: 1,
          rotation: 0,
        },
        animation: (animIn || animOut) ? {
          in: animIn,
          out: animOut,
        } : undefined,
        transition: transNext,
      };
      newItems.push(visualItem);

      // 4b. Subtitle / Caption Overlay Timeline Item (Layer 1)
      // Uses the native Caption Design System (CaptionDesignPresets) with full Arabic RTL support,
      // contrasting background plate, emphasis words, text shadow, and narrative-aligned styling.
      if (textClipId) {
        // Content determination:
        // In a motion scene, the motion graphics document already renders its kinetic headline in the upper/center area.
        // Therefore, Layer 1 displays the spoken narration (scene.scriptSegment) or captionText to provide synchronized subtitles without duplicating the headline!
        // In a non-motion scene (b-roll footage or screenshot), Layer 1 displays the narration (or headlineText if no narration).
        let captionContent = '';
        if (isMotionScene) {
          if (scene.scriptSegment && scene.scriptSegment !== scene.headlineText) {
            captionContent = scene.scriptSegment;
          } else if (scene.captionText && scene.captionText !== scene.headlineText) {
            captionContent = scene.captionText;
          }
        } else {
          captionContent = scene.scriptSegment || scene.captionText || scene.headlineText || '';
        }

        // Outro CTA branding overrides (Brand-Aware Isolation)
        if (isOutroScene && isMotionScene) {
          // Dedicated motion outro card already renders all brand elements (logo, headline, CTA button, URL).
          // Suppress redundant Layer 1 subtitle to guarantee zero double branding or text collision!
          captionContent = '';
        } else if (isOutroScene && (!captionContent || !isMotionScene)) {
          captionContent = `${resolvedBrand.ctaHeadlineAr} | ${resolvedBrand.websiteUrl}`;
        }

        if (captionContent) {
          // Resolve Caption Design Preset & Semantic Role
          const visualSpec = (scene as any).visualDesign;
          const captionSpec = visualSpec?.captionSpec;

          const preset: CaptionDesignPreset = captionSpec?.preset || (
            isOutroScene ? 'clean_professional' :
              isFirstScene ? 'dynamic_creator' :
                (scene.narrativeStage === 'proof' || (scene.headlineText || '').includes('%')) ? 'educational' :
                  plan.stylePreset === 'cinematic' ? 'cinematic' :
                    'clean_professional'
          );

          const semanticRole: SemanticCaptionRole = captionSpec?.semanticRole || (
            isOutroScene ? 'call_to_action' :
              isFirstScene ? 'hook' :
                (scene.narrativeStage === 'proof' || (scene.headlineText || '').includes('%')) ? 'statistic' :
                  'normal'
          );

          const resolvedStyles = resolvePresetStyles(preset, semanticRole, isFirstScene);

          // Positioning:
          // Keep captions in lower perimeter to guarantee ZERO overlap with interface controls,
          // timelines, center cards, counters, and outro brand buttons.
          let captionY = plan.aspectRatio === '9:16' ? 86 : 82;
          if (isProductDemo) {
            captionY = plan.aspectRatio === '9:16' ? 90 : 92;
          } else if (isOutroScene) {
            captionY = plan.aspectRatio === '9:16' ? 90 : 92;
          }

          // Timing:
          // Keep active throughout scene, or up through final project frame on outro
          const captionDuration = isOutroScene ? sceneDuration : Math.max(2.0, sceneDuration - 0.3);

          const isArabicText = plan.language === 'ar' || /[\u0600-\u06FF]/.test(captionContent);

          // Emphasis words:
          const emphasisList: Array<{ words: string[]; color?: string; fontWeight?: string | number }> = [];
          if (Array.isArray(captionSpec?.emphasisWords) && captionSpec.emphasisWords.length > 0) {
            emphasisList.push({
              words: captionSpec.emphasisWords,
              color: resolvedStyles.accentColor || '#FBBF24',
              fontWeight: '800',
            });
          }

          const textItem: TimelineItem = {
            id: textClipId,
            type: 'subtitle',
            start: sceneStart,
            duration: captionDuration,
            sourceDuration: captionDuration,
            isDurationResolved: true,
            layerIndex: 1,
            layerId: textLayerId,
            sceneId,
            content: captionContent,
            visible: true,
            opacity: 1,
            textStyle: {
              fontFamily: resolvedStyles.fontFamily || plan.styleTokens.typography?.headlineFont || 'Cairo, sans-serif',
              fontSize: plan.aspectRatio === '9:16'
                ? Math.round((resolvedStyles.fontSize || 28) * 1.15)
                : Math.max(32, Math.round((resolvedStyles.fontSize || 26) * 1.25)),
              fontWeight: '800',
              color: '#FFFFFF',
              backgroundColor: 'rgba(7, 21, 45, 0.88)',
              backgroundOpacity: 0.90,
              padding: '10px 24px',
              borderRadius: 12,
              textAlign: 'center',
              direction: isArabicText ? 'rtl' : 'ltr',
              lineHeight: 1.4,
              xPosition: 50,
              yPosition: captionY,
              textShadow: resolvedStyles.textShadow || {
                enabled: true,
                color: 'rgba(0, 0, 0, 0.95)',
                blur: 10,
                x: 0,
                y: 2,
              },
              textStroke: resolvedStyles.textStroke,
              emphasis: emphasisList.length > 0 ? emphasisList : undefined,
            },
            transform: {
              x: 50,
              y: captionY,
              baseWidthPercent: 88,
              scale: 1,
              rotation: 0,
            },
            animation: resolvedStyles.animation || {
              in: { type: 'slide', direction: 'up', duration: 0.35 },
              out: isOutroScene ? undefined : { type: 'fade', duration: 0.25 },
            },
          };
          newItems.push(textItem);
        }
      }

      // 4c. Voiceover Audio Timeline Item (Audio Track 0)
      // Materialized when narration audio is generated via ElevenLabs
      const narrationIntent = scene.audioIntent?.narration;
      const cardId = scene.scriptSegment ? uuidv4() : undefined;

      if (narrationIntent?.audioUrl) {
        const voiceClipId = `clip_${sceneId}_voice_${uuidv4().slice(0, 6)}`;
        // Natural 100ms breathing offset after scene entrance cut; never clamp below full spoken duration
        const voiceStart = sceneStart + 0.10;
        const actualSpeechDuration = narrationIntent.targetDuration && narrationIntent.targetDuration > 0
          ? Number(narrationIntent.targetDuration.toFixed(2))
          : Math.max(1.5, Number((sceneDuration - 0.55).toFixed(2)));
        const voiceDuration = actualSpeechDuration;

        const voiceItem: TimelineItem = {
          id: voiceClipId,
          type: 'voice',
          start: voiceStart,
          duration: voiceDuration,
          sourceDuration: actualSpeechDuration,
          isDurationResolved: true,
          trimStart: 0,
          trimEnd: voiceDuration,
          layerIndex: 0, // Audio Track 0: Voiceover
          layerId: voiceLayerId,
          sceneId,
          blockId: cardId,
          url: narrationIntent.audioUrl,
          audioUrl: narrationIntent.audioUrl,
          content: scene.scriptSegment,
          volume: 0.85,
          fadeIn: 0.03,
          fadeOut: 0.04,
          isMuted: false,
          sourceType: 'ai_voice',
          provider: 'elevenlabs',
          generationId: narrationIntent.generationId,
          visible: true,
        };
        newItems.push(voiceItem);
        linkedClipIds.push(voiceClipId);
      }

      // 4d. Sound Effects Timeline Items (Audio Track 2 or 1)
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
              type: 'sfx',
              start: sfxStart,
              duration: sfxDuration,
              sourceDuration: sfx.durationSec || sfxDuration,
              isDurationResolved: true,
              trimStart: 0,
              trimEnd: sfxDuration,
              layerIndex: sfxLayerIndex, // Audio Track (1 or 2): Sound Effects
              layerId: sfxLayerId,
              sceneId,
              url: sfx.audioUrl,
              audioUrl: sfx.audioUrl,
              content: sfx.title || sfx.description,
              volume: Math.max(0.10, Math.min(0.25, sfx.volume || 0.20)), // Kept subordinate to voiceover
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

      // Validate that any userAssetId or assetManifest entry references an existing project brandAsset
      const validProjectAssetMap = new Map(
        (plan.brandAssets || []).filter((a) => a && a.id && a.url).map((a) => [a.id, a])
      );
      const verifiedUserAsset =
        scene.assetSlot?.userAssetId && validProjectAssetMap.has(scene.assetSlot.userAssetId)
          ? validProjectAssetMap.get(scene.assetSlot.userAssetId)
          : undefined;
      const verifiedAssetUrl = verifiedUserAsset
        ? verifiedUserAsset.url
        : scene.assetSlot?.sourceType === 'user_provided' && scene.assetSlot?.userAssetId
          ? undefined
          : scene.assetSlot?.defaultAssetUrl;

      const verifiedManifest = scene.assetManifest
        ? {
          ...scene.assetManifest,
          selectedAssets: (scene.assetManifest.selectedAssets || []).filter((item) =>
            validProjectAssetMap.has(item.assetId)
          ),
        }
        : undefined;

      // 4e. AssetSlot Definition (for replaceable visual media)
      newSlots[slotId] = {
        slotId,
        id: slotId,
        label: scene.assetSlot?.label || `${scene.name} (مرئي)`,
        description: scene.assetSlot?.description || scene.visualPrompt,
        allowedTypes: ['video', 'image'],
        defaultAssetUrl: verifiedAssetUrl,
        defaultContent: verifiedAssetUrl,
        currentAssetUrl: verifiedAssetUrl,
        assignedContent: verifiedAssetUrl,
        targetClipId: visualClipId,
        timelineItemId: visualClipId,
        fit: isFitContain ? 'contain' : 'cover',
        aspectRatioPreference: plan.aspectRatio === '9:16' ? 0.5625 : (plan.aspectRatio === '1:1' ? 1.0 : 1.777),
        requiredDuration: sceneDuration,
        isReplaced: Boolean(verifiedAssetUrl),
        metadata: {
          sceneId,
          visualPrompt: scene.visualPrompt,
          searchKeywords: scene.searchKeywords,
          userAssetId: verifiedUserAsset?.id,
          userAssetName: verifiedUserAsset?.name,
          selectionReason: scene.assetSlot?.selectionReason,
          selectionConfidence: scene.assetSlot?.selectionConfidence,
          assetManifest: verifiedManifest,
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
          assetManifest: verifiedManifest,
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

    // 4h. Persistent Brand Logo Overlay Item (Visual Layer 2)
    // Uses the disambiguated selectedBrandLogoId when multiple logos exist in the project
    const logoCandidates = (plan.brandAssets || []).filter(
      (a) =>
        a.mediaType === 'image' &&
        (a.role === 'logo' ||
          a.visionAnalysis?.canonicalRole === 'logo' ||
          a.visionAnalysis?.categories?.includes('company_logo'))
    );
    const logoAsset = plan.selectedBrandLogoId
      ? logoCandidates.find((a) => a.id === plan.selectedBrandLogoId)
      : logoCandidates.length === 1
        ? logoCandidates[0]
        : logoCandidates.find((a) => {
          const brief = (plan.aiMetadata?.generationPrompt || '').toLowerCase();
          const brand = (a.visionAnalysis?.brandName || a.name || '').toLowerCase();
          return brand.length >= 2 && brief.includes(brand);
        });

    // 4h. Brand Logo Placement (Intentional & Unobtrusive)
    // Per acceptance criteria: Show brand logo intentionally during brand introduction (Scene 1)
    // and in the final brand outro card, NOT as a giant static overlay blocking every scene.
    if (logoAsset && logoAsset.url) {
      const firstScene = newScenes[0];
      const introLogoDuration = firstScene ? Number(firstScene.duration) || 5.0 : 5.0;

      const placement = logoAsset.logoPlacement || { position: 'top-right', sizePercent: 8, marginPercent: 4 };
      const margin = placement.marginPercent ?? 4;
      const size = Math.min(10, placement.sizePercent ?? 8); // Keep small and unobtrusive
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
      }

      const logoClipId = `clip_logo_intro_${uuidv4().slice(0, 6)}`;
      const logoItem: TimelineItem = {
        id: logoClipId,
        type: 'image',
        start: baseTime,
        duration: introLogoDuration,
        sourceDuration: introLogoDuration,
        isDurationResolved: true,
        layerIndex: 2, // Visual Layer 2: Brand Logo (Intro only)
        layerId: logoLayerId,
        name: `${logoAsset.name || 'شعار العلامة التجارية'} (مقدمة)`,
        url: logoAsset.url,
        content: logoAsset.url,
        visible: true,
        isBackground: false,
        opacity: Math.min(0.85, placement.opacity ?? 0.85),
        transform: {
          x: logoX,
          y: logoY,
          baseWidthPercent: size,
          baseHeightPercent: size,
          scale: 1,
          rotation: 0,
          fit: 'contain',
        },
      };
      newItems.push(logoItem);
    }

    // 4i. Background Music Bed Timeline Item (Audio Track 1)
    // Continuous soundtrack spanning the complete project duration
    if (musicSource && musicSource.url) {
      const musicDuration = Math.max(5.0, currentTime - baseTime);
      const musicClipId = `clip_music_bed_${uuidv4().slice(0, 6)}`;
      const musicItem: TimelineItem = {
        id: musicClipId,
        type: 'music',
        start: baseTime,
        duration: musicDuration,
        sourceDuration: musicDuration,
        isDurationResolved: true,
        trimStart: 0,
        trimEnd: musicDuration,
        layerIndex: 1, // Audio Track 1: Background Music
        layerId: musicLayerId,
        url: musicSource.url,
        audioUrl: musicSource.url,
        content: musicSource.url,
        volume: 0.14, // Ducked clearly under voiceover (0.85)
        fadeIn: 0.6, // Smooth 0.6s entrance fade
        fadeOut: 1.2, // Smooth 1.2s exit fade
        isMuted: false,
        visible: true,
      };
      newItems.push(musicItem);
    }

    // 4j. Audio Continuity Tightening & Safeguards
    // Guarantees contiguous audio flow with natural 250ms breathing room and exact targetDuration alignment (e.g. 30.0s)
    AudioContinuityValidator.tightenVoiceoverPacing(newItems, newScenes, 0.25, plan.targetDuration || 30);

    // 5. Construct layers (Contiguous order with zero empty tracks)
    let finalLayers: TimelineLayer[] = [];
    if (isAppend && options.existingLayers && options.existingLayers.length > 0) {
      const updatedExisting = options.existingLayers.map(l => {
        const addedClips = newItems.filter(item => item.layerId === l.id);
        return {
          ...l,
          clips: [...l.clips, ...addedClips],
        };
      });

      if (!updatedExisting.some(l => l.id === voiceLayerId)) {
        const voiceClips = newItems.filter(i => i.layerId === voiceLayerId);
        updatedExisting.push({
          id: voiceLayerId,
          name: 'التعليق الصوتي (Voiceover)',
          type: 'audio',
          order: 0,
          isLocked: false,
          isVisible: true,
          clips: voiceClips,
        });
      }

      if (hasMusic && !updatedExisting.some(l => l.id === musicLayerId)) {
        const musicClips = newItems.filter(i => i.layerId === musicLayerId);
        updatedExisting.push({
          id: musicLayerId,
          name: 'الموسيقى التصويرية (Background Music)',
          type: 'audio',
          order: 1,
          isLocked: false,
          isVisible: true,
          clips: musicClips,
        });
      }

      if (!updatedExisting.some(l => l.id === sfxLayerId)) {
        const sfxClips = newItems.filter(i => i.layerId === sfxLayerId);
        updatedExisting.push({
          id: sfxLayerId,
          name: 'المؤثرات الصوتية (Sound Effects)',
          type: 'audio',
          order: sfxLayerIndex,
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
          order: 2,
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
          type: 'visual',
          order: 1,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === textLayerId),
        },
      ];

      if (logoAsset && logoAsset.url) {
        finalLayers.push({
          id: logoLayerId,
          name: 'شعار العلامة التجارية (Brand Logo)',
          type: 'visual',
          order: 2,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === logoLayerId),
        });
      }

      // Audio layers
      finalLayers.push({
        id: voiceLayerId,
        name: 'التعليق الصوتي (Voiceover)',
        type: 'audio',
        order: 0,
        isLocked: false,
        isVisible: true,
        clips: newItems.filter(i => i.layerId === voiceLayerId),
      });

      if (hasMusic) {
        finalLayers.push({
          id: musicLayerId,
          name: 'الموسيقى التصويرية (Background Music)',
          type: 'audio',
          order: 1,
          isLocked: false,
          isVisible: true,
          clips: newItems.filter(i => i.layerId === musicLayerId),
        });
      }

      finalLayers.push({
        id: sfxLayerId,
        name: 'المؤثرات الصوتية (Sound Effects)',
        type: 'audio',
        order: sfxLayerIndex,
        isLocked: false,
        isVisible: true,
        clips: newItems.filter(i => i.layerId === sfxLayerId),
      });
    }

    // 5b. Authoritative Timeline End Guard
    // Respects actual accumulated scene durations (including voiceover-driven scene expansion)
    // and never truncates spoken voice clips.
    const targetDurationBudget = Math.max(10, Number(plan.targetDuration) || 30);
    const maxAllowedTimelineEnd = Math.max(
      isAppend ? (baseTime + targetDurationBudget) : targetDurationBudget,
      Number(currentTime.toFixed(2))
    );

    newItems.forEach((item) => {
      item.isDurationResolved = true;
      if (!Number.isFinite(item.sourceDuration) || (item.sourceDuration ?? 0) <= 0) {
        item.sourceDuration = item.duration;
      }
      if (item.type === 'voice') {
        return;
      }
      const itemStart = Number(item.start) || 0;
      if (itemStart + item.duration > maxAllowedTimelineEnd + 0.05) {
        const clampedDur = Math.max(0.5, Number((maxAllowedTimelineEnd - itemStart).toFixed(2)));
        (item as any).duration = clampedDur;
        (item as any).sourceDuration = clampedDur;
        (item as any).trimEnd = clampedDur;
      }
    });

    // 6. Merge with existing collections if appending
    const mergedItems = isAppend && options.existingItems
      ? [...options.existingItems, ...newItems]
      : newItems;

    const mergedScenes = isAppend && options.existingScenes
      ? [...options.existingScenes, ...newScenes]
      : newScenes;

    // Apply Brand Consistency Guard across all generated timeline items and scenes
    const finalItems = BrandConsistencyGuard.sanitizeTimelineItems(mergedItems, resolvedBrand);
    const finalScenes = BrandConsistencyGuard.sanitizeScenes(mergedScenes, resolvedBrand);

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

    const validatedScenes = validation.sanitizedScenes || finalScenes;
    const creativePlanContract = normalizeSceneDirectorPlan(plan, {
      timelineItems: finalItems,
      timelineScenes: validatedScenes.map((scene) => ({
        sceneId: scene.sceneId,
        timelineItemIds: scene.timelineItemIds || scene.linkedClipIds,
        start: scene.start,
        duration: scene.duration,
      })),
    });

    return {
      timelineItems: finalItems,
      layers: finalLayers,
      manualLayerCount: Math.max(finalLayers.length, 4),
      scenes: validatedScenes,
      assetSlots: validation.sanitizedSlots || finalSlots,
      cards: finalCards,
      styleTokens: validation.sanitizedTokens || plan.styleTokens,
      aiMetadata: {
        ...plan.aiMetadata,
        creativePlanContract,
      },
      activePresetId,
    };
  }
}
