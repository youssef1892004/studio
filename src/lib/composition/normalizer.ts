/**
 * Timeline to Canonical Composition Normalizer Adapter
 *
 * This adapter is a pure mathematical interpreter that converts mutable
 * legacy timeline items into an immutable Canonical Composition snapshot.
 *
 * Invariants:
 * - Pure function (zero side-effects)
 * - Zero mutation of source timeline items
 * - Deterministic output
 * - Semantic media type preservation (NO type drift)
 */

import { TimelineItem, StudioBlock, AspectRatioPreset } from '@/lib/types';
import {
  CanonicalComposition,
  CanonicalLayer,
  CanonicalLayerType,
  CanonicalTextData,
  CanonicalAudioData,
  MediaSourceRef,
} from './types';
import { FrameTime, FrameRoundingPolicy } from './frame-time';
import { TransformEngine } from './transform';
import { CompositionValidator } from './validator';
import { isActualMediaUrl } from '../media-streaming';

export interface TimelineNormalizationOptions {
  readonly projectId: string;
  readonly projectName?: string;
  readonly timelineItems: readonly TimelineItem[];
  readonly voiceBlocks?: readonly StudioBlock[];
  readonly preset?: AspectRatioPreset;
  readonly customDimensions?: { readonly width: number; readonly height: number };
  readonly canvasSettings?: {
    readonly bgColor?: string;
    readonly blur?: boolean;
    readonly padding?: string;
    readonly safeZone?: string;
  };
  readonly fps?: number;
}

export class TimelineNormalizer {
  public static readonly DEFAULT_FPS = 30;
  public static readonly DEFAULT_WIDTH = 1920;
  public static readonly DEFAULT_HEIGHT = 1080;

  /**
   * Normalizes a Timeline snapshot into an immutable Canonical Composition.
   */
  public static normalize(options: TimelineNormalizationOptions): CanonicalComposition {
    const fps = options.fps && Number.isFinite(options.fps) && options.fps > 0
      ? options.fps
      : this.DEFAULT_FPS;

    // 1. Resolve Composition Dimensions
    let width = options.customDimensions?.width || options.preset?.width || this.DEFAULT_WIDTH;
    let height = options.customDimensions?.height || options.preset?.height || this.DEFAULT_HEIGHT;

    // Dimensions must be positive even integers
    width = Math.max(2, Math.round(width / 2) * 2);
    height = Math.max(2, Math.round(height / 2) * 2);

    const timelineItems = options.timelineItems || [];
    const isAudioType = (t?: string) => t === 'music' || t === 'audio' || t === 'voice' || t === 'sfx';
    const visualItems = timelineItems.filter((i) => !isAudioType(i.type));
    const audioTimelineItems = timelineItems.filter((i) => isAudioType(i.type));

    // 2. Identify Lowest Visual Layer for Background Fill
    let minLayerIndex = Infinity;
    for (const item of visualItems) {
      if (item.type === 'video' || item.type === 'scene' || item.type === 'image' || (item.type as string) === 'motionGraphics' || Boolean(item.motionGraphics)) {
        const lIndex = item.layerIndex ?? 0;
        if (lIndex < minLayerIndex) minLayerIndex = lIndex;
      }
    }
    if (minLayerIndex === Infinity) minLayerIndex = 0;

    // 3. Normalize Visual Layers
    const canonicalLayers: CanonicalLayer[] = [];

    visualItems.forEach((item, index) => {
      const canonical = this.normalizeTimelineItem(item, index, width, height, fps, minLayerIndex);
      if (canonical) {
        canonicalLayers.push(canonical);
      }
    });

    // 4. Normalize Audio Layers (Music + Audio + Voice Cards)
    const canonicalAudioLayers: CanonicalLayer[] = [];

    // 4a. Timeline Music and Audio Items
    audioTimelineItems.forEach((item, index) => {
      const canonical = this.normalizeAudioTimelineItem(item, index, fps);
      if (canonical) {
        canonicalAudioLayers.push(canonical);
      }
    });

    // 4b. Voice Card Blocks (only if no timeline voice items exist to prevent duplicate voice layers and trailing duration)
    const hasTimelineVoice = audioTimelineItems.some(
      (item) => item.type === 'voice' || (item as any).blockId || ((item as any).name && (item as any).name.includes('تعليق'))
    );

    if (!hasTimelineVoice && options.voiceBlocks && options.voiceBlocks.length > 0) {
      let currentVoiceStartSec = 0;
      options.voiceBlocks.forEach((block, idx) => {
        if (!block.audioUrl && !block.content) return;

        const durSec = block.duration || 3.0;
        const startFrame = FrameTime.secondsToFrame(currentVoiceStartSec, fps, FrameRoundingPolicy.ROUND_FLOOR);
        const durationFrames = FrameTime.secondsToFrame(durSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
        const endFrame = startFrame + durationFrames;

        const audioData: CanonicalAudioData = {
          volume: block.isMuted ? 0 : (block.volume ?? 1.0),
          isMuted: !!block.isMuted,
          fadeInFrames: FrameTime.secondsToFrame(block.fadeIn || 0, fps),
          fadeOutFrames: FrameTime.secondsToFrame(block.fadeOut || 0, fps),
          playbackRate: block.playbackRate || 1.0,
        };

        const source: MediaSourceRef = {
          url: block.audioUrl || '',
          assetId: block.id,
          sourceDurationFrames: durationFrames,
        };

        const blockAny = block as any;
        const voiceName = blockAny.voiceName || block.voice || `Voice Block ${idx + 1}`;

        canonicalAudioLayers.push({
          id: `voice-${block.id || idx}`,
          name: typeof voiceName === 'string' ? `Voice: ${voiceName}` : `Voice Block ${idx + 1}`,
          type: 'voice',
          startFrame,
          endFrame,
          durationFrames,
          sourceStartFrame: FrameTime.secondsToFrame(block.trimStart || 0, fps),
          zIndex: 0,
          visible: true,
          transform: TransformEngine.createDefault(width, height),
          source,
          audioData,
        });

        currentVoiceStartSec += durSec;
      });
    }

    // 5. Calculate Total Duration
    let maxVisualFrame = 0;
    canonicalLayers.forEach((l) => {
      if (l.endFrame > maxVisualFrame) maxVisualFrame = l.endFrame;
    });

    let maxAudioFrame = 0;
    canonicalAudioLayers.forEach((l) => {
      if (l.endFrame > maxAudioFrame) maxAudioFrame = l.endFrame;
    });

    let durationFrames: number;
    if (maxVisualFrame > 0) {
      // If visual layers exist, video duration must be bounded by the visual content plus a safe audio tail (max 1.5s)
      // to strictly prevent 10-15 seconds of black trailing export!
      const maxAllowedAudioTailFrames = FrameTime.secondsToFrame(1.5, fps);
      if (maxAudioFrame > maxVisualFrame + maxAllowedAudioTailFrames) {
        // Detect unintended trailing duration caused by stray or unnecessarily extended items
        durationFrames = maxVisualFrame;
      } else {
        durationFrames = Math.max(maxVisualFrame, maxAudioFrame);
      }
    } else {
      // Audio-only project: preserve full audio duration
      durationFrames = maxAudioFrame;
    }

    const durationSeconds = FrameTime.frameToSeconds(durationFrames, fps);

    // 6. Background Settings
    const paddingSetting = options.canvasSettings?.padding || 'none';
    const bgPadding = {
      top: ['top', 'center'].includes(paddingSetting) ? 0.15 * height : 0,
      bottom: ['bottom', 'center'].includes(paddingSetting) ? 0.25 * height : 0,
      left: ['left', 'center'].includes(paddingSetting) ? 0.10 * width : 0,
      right: ['right', 'center'].includes(paddingSetting) ? 0.10 * width : 0,
    };

    const composition: CanonicalComposition = {
      id: options.projectId,
      name: options.projectName || 'Untitled Composition',
      width,
      height,
      fps,
      durationFrames,
      durationSeconds,
      pixelAspectRatio: 1.0,
      background: {
        color: options.canvasSettings?.bgColor || '#000000',
        blurBackground: !!options.canvasSettings?.blur,
        padding: bgPadding,
      },
      layers: Object.freeze(canonicalLayers),
      audioLayers: Object.freeze(canonicalAudioLayers),
      version: 1,
    };

    // 7. Validate Composition Snapshot
    const validation = CompositionValidator.validate(composition);
    if (!validation.isValid) {
      console.warn('[TimelineNormalizer] Composition produced validation errors:', validation.errors);
    }

    return Object.freeze(composition);
  }

  /**
   * Normalizes a visual TimelineItem into a CanonicalLayer.
   */
  private static normalizeTimelineItem(
    item: TimelineItem,
    index: number,
    compositionWidth: number,
    compositionHeight: number,
    fps: number,
    minLayerIndex: number
  ): CanonicalLayer | null {
    if (!item || !item.id) return null;

    const itemAny = item as any;

    // Strict semantic media type preservation
    const rawType = (item.type || 'video').toLowerCase();
    const type: CanonicalLayerType = this.mapSemanticType(rawType);

    const startSec = Math.max(0, item.start || 0);
    const durSec = Math.max(0, item.duration || 5.0);
    const trimSec = Math.max(0, item.mediaStartOffset ?? item.trimStart ?? 0);

    const startFrame = FrameTime.secondsToFrame(startSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const durationFrames = FrameTime.secondsToFrame(durSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const endFrame = startFrame + durationFrames;
    const sourceStartFrame = FrameTime.secondsToFrame(trimSec, fps, FrameRoundingPolicy.ROUND_NEAREST);

    // Programmatic scenes (Motion Graphics / Remotion) represent the complete 1920x1080 canvas
    const isProgrammaticScene = Boolean(item.motionGraphics || (item as any).remotionScene);
    const hasExplicitOverlaySlot =
      itemAny.slotRole === 'logo' ||
      itemAny.slotRole === 'product_image' ||
      itemAny.slotRole === 'ui_screenshot' ||
      typeof (item.transform as any)?.baseWidthPercent === 'number' ||
      typeof (item.transform as any)?.baseHeightPercent === 'number';

    // All standard timeline visual media clips (video, scene, image) span the canonical composition
    // frame at Scale = 100% unless explicitly configured as a bounded template overlay slot.
    const isBg =
      isProgrammaticScene ||
      (!hasExplicitOverlaySlot &&
        (type === 'video' || type === 'scene' || type === 'image' || !!itemAny.isBackground));

    const defaultFit = type === 'image' ? 'contain' : 'cover';
    const resolvedFit =
      (item.transform as any)?.fit ??
      itemAny.fit ??
      (hasExplicitOverlaySlot ? 'contain' : defaultFit);

    const legacyTransform = {
      ...(item.transform || {}),
      width: (item.transform as any)?.width ?? itemAny.width,
      height: (item.transform as any)?.height ?? itemAny.height,
      fit: resolvedFit,
      anchorX: (item.transform as any)?.anchorX ?? itemAny.anchorX,
      anchorY: (item.transform as any)?.anchorY ?? itemAny.anchorY,
      opacity:
        item.adjustments?.opacity ??
        item.opacity ??
        item.textStyle?.opacity ??
        (item.transform as any)?.opacity,
    };

    // Transform normalization: programmatic motion scenes always span the canonical composition canvas
    const transform = isProgrammaticScene
      ? {
          x: compositionWidth / 2,
          y: compositionHeight / 2,
          width: compositionWidth,
          height: compositionHeight,
          scaleX: 1.0,
          scaleY: 1.0,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1.0,
          fit: 'cover' as const,
          isBackground: true,
        }
      : TransformEngine.fromLegacy(
          legacyTransform as any,
          compositionWidth,
          compositionHeight,
          isBg,
          resolvedFit
        );

    // Media Source: Only treat content as URL if it has a valid media protocol or extension
    // Scene and Motion Graphics names (e.g. "Muejam Studio SaaS Ad") must NEVER be treated as S3 keys
    const isActual = typeof item.content === 'string' && isActualMediaUrl(item.content);

    const explicitUrl = (typeof item.url === 'string' && isActualMediaUrl(item.url) ? item.url : '') ||
      (typeof item.audioUrl === 'string' && isActualMediaUrl(item.audioUrl) ? item.audioUrl : '') ||
      (typeof itemAny.src === 'string' && isActualMediaUrl(itemAny.src) ? itemAny.src : '') ||
      (typeof itemAny.file === 'string' && isActualMediaUrl(itemAny.file) ? itemAny.file : '');

    const url = explicitUrl || (!isProgrammaticScene && type !== 'text' && type !== 'subtitle' && isActual ? item.content : '');

    const source: MediaSourceRef | undefined = url
      ? {
          url,
          assetId: item.id,
          sourceDurationFrames: item.sourceDuration
            ? FrameTime.secondsToFrame(item.sourceDuration, fps)
            : undefined,
        }
      : undefined;

    // Text Data
    let textData: CanonicalTextData | undefined = undefined;
    if (type === 'text' || type === 'subtitle') {
      const style = item.textStyle || (item as any).style || {};
      const baseFontSize = style.fontSize || 48;
      const isArabic = /[\u0600-\u06FF]/.test(item.content || '');

      textData = {
        content: item.content || '',
        fontFamily: style.fontFamily || 'Cairo',
        fontSize: baseFontSize,
        fontWeight: style.fontWeight || 700,
        fontStyle: style.fontStyle === 'italic' ? 'italic' : 'normal',
        textDecoration: style.textDecoration === 'underline' ? 'underline' : 'none',
        textTransform: (style.textTransform as any) || 'none',
        color: style.color || '#FFFFFF',
        backgroundColor: style.backgroundColor,
        backgroundOpacity: style.backgroundOpacity,
        textAlign: (style.textAlign as any) || 'center',
        direction: (style.direction as any) || (isArabic ? 'rtl' : 'auto'),
        lineHeight: style.lineHeight || 1.25,
        letterSpacing: style.letterSpacing || 0,
        textShadow: style.textShadow,
        textStroke: style.textStroke,
        emphasis: style.emphasis,
        captionTemplate: style.captionTemplate,
        templateConfig: style.templateConfig,
        borderRadius: style.borderRadius,
        padding: style.padding,
        words: item.words || style.words,
      };
    }

    // Audio Data: Do not assign audioData to programmatic Motion Graphics / Remotion scenes.
    // A scene with motionGraphics and no actual media URL must remain strictly visual-only.
    // Only media-backed visual items (video or media-backed scene) with a legitimate source URL may participate in audio extraction.
    let audioData: CanonicalAudioData | undefined = undefined;
    if (!isProgrammaticScene && Boolean(source?.url) && (type === 'video' || type === 'scene')) {
      audioData = {
        volume: item.isMuted ? 0 : (item.volume ?? 1.0),
        isMuted: !!item.isMuted,
        fadeInFrames: FrameTime.secondsToFrame(item.fadeIn || 0, fps),
        fadeOutFrames: FrameTime.secondsToFrame(item.fadeOut || 0, fps),
        playbackRate: item.playbackRate || 1.0,
      };
    }

    const displayName = itemAny.name || (typeof item.content === 'string' && item.content && !item.content.startsWith('http') ? item.content.slice(0, 24) : `${type.charAt(0).toUpperCase() + type.slice(1)} Clip ${index + 1}`);

    const isHidden = (item as any).hidden === true || item.visible === false;
    const isLocked = (item as any).locked === true;

    // Resolve Transition and Centered Transition Intervals
    let layerStartFrame = startFrame;
    let layerEndFrame = endFrame;
    let layerSourceStartFrame = sourceStartFrame;

    const rawTrans = (item as any).transition;
    const transitionIn = (item as any).transitionIn || (rawTrans?.role === 'in' ? rawTrans : !rawTrans?.role && !(item as any).transitionOut ? rawTrans : undefined);
    const transitionOut = (item as any).transitionOut || (rawTrans?.role === 'out' ? rawTrans : undefined);

    let canonicalTransIn: any = undefined;
    let canonicalTransOut: any = undefined;

    if (transitionIn && transitionIn.duration > 0) {
      const dur = transitionIn.duration || 0.5;
      const halfDFrames = FrameTime.secondsToFrame(dur / 2, fps, FrameRoundingPolicy.ROUND_NEAREST);
      const boundaryFrame = startFrame;
      const transStartFrame = Math.max(0, boundaryFrame - halfDFrames);
      const transEndFrame = boundaryFrame + halfDFrames;

      // Extend incoming clip backward so both outgoing and incoming are rendered during transition
      layerStartFrame = transStartFrame;
      const playbackRate = item.playbackRate || 1.0;
      layerSourceStartFrame = Math.max(0, sourceStartFrame - Math.round(halfDFrames * playbackRate));

      canonicalTransIn = {
        id: transitionIn.id || `trans_in_${item.id}`,
        presetId: transitionIn.presetId || 'cross_dissolve',
        duration: dur,
        fromClipId: transitionIn.fromClipId,
        toClipId: transitionIn.toClipId || item.id,
        direction: transitionIn.direction,
        params: transitionIn.params,
        role: 'in' as const,
        boundaryFrame,
        transitionStartFrame: transStartFrame,
        transitionEndFrame: transEndFrame,
      };
    }

    if (transitionOut && transitionOut.duration > 0) {
      const dur = transitionOut.duration || 0.5;
      const halfDFrames = FrameTime.secondsToFrame(dur / 2, fps, FrameRoundingPolicy.ROUND_NEAREST);
      const boundaryFrame = endFrame;
      const transStartFrame = Math.max(0, boundaryFrame - halfDFrames);
      const transEndFrame = boundaryFrame + halfDFrames;

      // Extend outgoing clip forward so it remains rendered beneath incoming clip during transition
      layerEndFrame = transEndFrame;

      canonicalTransOut = {
        id: transitionOut.id || `trans_out_${item.id}`,
        presetId: transitionOut.presetId || 'cross_dissolve',
        duration: dur,
        fromClipId: transitionOut.fromClipId || item.id,
        toClipId: transitionOut.toClipId,
        direction: transitionOut.direction,
        params: transitionOut.params,
        role: 'out' as const,
        boundaryFrame,
        transitionStartFrame: transStartFrame,
        transitionEndFrame: transEndFrame,
      };
    }

    const zBase = item.layerIndex ?? (index + 10);
    const zIndex = canonicalTransIn ? zBase + 0.1 : zBase;

    return {
      id: item.id,
      name: displayName,
      type,
      startFrame: layerStartFrame,
      endFrame: layerEndFrame,
      durationFrames: layerEndFrame - layerStartFrame,
      sourceStartFrame: layerSourceStartFrame,
      zIndex,
      visible: !isHidden,
      hidden: isHidden,
      locked: isLocked,
      transform,
      source,
      textData,
      audioData,
      transition: canonicalTransIn || canonicalTransOut,
      transitions: {
        in: canonicalTransIn,
        out: canonicalTransOut,
      },
      adjustments: item.adjustments ? {
        brightness: item.adjustments.brightness,
        contrast: item.adjustments.contrast,
        saturation: item.adjustments.saturation,
        blur: (item.adjustments as any).blur,
        opacity: item.adjustments.opacity,
      } : undefined,
      crop: item.crop ? {
        x: Number(item.crop.x) || 0,
        y: Number(item.crop.y) || 0,
        width: item.crop.width !== undefined ? Number(item.crop.width) : 100,
        height: item.crop.height !== undefined ? Number(item.crop.height) : 100,
      } : undefined,
      animation: item.animation ? {
        in: item.animation.in ? {
          type: item.animation.in.type || 'none',
          direction: item.animation.in.direction,
          duration: typeof item.animation.in.duration === 'number' ? item.animation.in.duration : 0.5,
          easing: item.animation.in.easing,
        } : undefined,
        out: item.animation.out ? {
          type: item.animation.out.type || 'none',
          direction: item.animation.out.direction,
          duration: typeof item.animation.out.duration === 'number' ? item.animation.out.duration : 0.5,
          easing: item.animation.out.easing,
        } : undefined,
      } : undefined,
      cameraRig: (item.metadata as any)?.cameraRig ?? (item as any).cameraRig,
      motionGraphics: item.motionGraphics,
      remotionScene: (item as any).remotionScene,
    };
  }

  /**
   * Normalizes an audio-only TimelineItem into a CanonicalLayer.
   */
  private static normalizeAudioTimelineItem(
    item: TimelineItem,
    index: number,
    fps: number
  ): CanonicalLayer | null {
    if (!item || !item.id) return null;

    const itemAny = item as any;

    const startSec = Math.max(0, item.start || 0);
    const durSec = Math.max(0, item.duration || 5.0);
    const trimSec = Math.max(0, item.mediaStartOffset ?? item.trimStart ?? 0);

    const startFrame = FrameTime.secondsToFrame(startSec, fps, FrameRoundingPolicy.ROUND_FLOOR);
    const durationFrames = FrameTime.secondsToFrame(durSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const endFrame = startFrame + durationFrames;
    const sourceStartFrame = FrameTime.secondsToFrame(trimSec, fps, FrameRoundingPolicy.ROUND_FLOOR);

    const url = (typeof item.audioUrl === 'string' && isActualMediaUrl(item.audioUrl) ? item.audioUrl : '') ||
      (typeof item.url === 'string' && isActualMediaUrl(item.url) ? item.url : '') ||
      (typeof item.content === 'string' && isActualMediaUrl(item.content) ? item.content : '');

    if (!url) return null;

    const isHidden = itemAny.hidden === true || item.visible === false;

    const audioData: CanonicalAudioData = {
      volume: item.isMuted ? 0 : (item.volume ?? 1.0),
      isMuted: !!item.isMuted,
      fadeInFrames: FrameTime.secondsToFrame(item.fadeIn || 0, fps),
      fadeOutFrames: FrameTime.secondsToFrame(item.fadeOut || 0, fps),
      playbackRate: item.playbackRate || 1.0,
    };

    const rawType = item.type === 'voice' ? 'voice' : item.type === 'music' ? 'music' : 'audio';
    const typeTitle = item.type === 'sfx' ? 'SFX' : (rawType.charAt(0).toUpperCase() + rawType.slice(1));

    return {
      id: item.id,
      name: itemAny.name || `${typeTitle} Track ${index + 1}`,
      type: rawType as CanonicalLayerType,
      startFrame,
      endFrame,
      durationFrames,
      sourceStartFrame,
      zIndex: item.layerIndex ?? index,
      visible: !isHidden,
      hidden: isHidden,
      transform: TransformEngine.createDefault(1920, 1080),
      source: { url, assetId: item.id },
      audioData,
    };
  }

  /**
   * Preserves semantic media type without silent type drift.
   */
  private static mapSemanticType(rawType: string): CanonicalLayerType {
    switch (rawType) {
      case 'video':
        return 'video';
      case 'scene':
        return 'scene';
      case 'image':
        return 'image';
      case 'text':
        return 'text';
      case 'subtitle':
        return 'subtitle';
      case 'voice':
        return 'voice';
      case 'music':
        return 'music';
      case 'audio':
      case 'sfx':
        return 'audio';
      default:
        return 'video';
    }
  }
}
