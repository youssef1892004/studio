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
    const visualItems = timelineItems.filter((i) => i.type !== 'music' && i.type !== 'audio' && i.type !== 'voice');
    const audioTimelineItems = timelineItems.filter((i) => i.type === 'music' || i.type === 'audio' || i.type === 'voice');

    // 2. Identify Lowest Visual Layer for Background Fill
    let minLayerIndex = Infinity;
    for (const item of visualItems) {
      if (item.type === 'video' || item.type === 'scene' || item.type === 'image') {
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

    // 4b. Voice Card Blocks (if provided)
    if (options.voiceBlocks && options.voiceBlocks.length > 0) {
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
    let maxFrame = 0;
    canonicalLayers.forEach((l) => {
      if (l.endFrame > maxFrame) maxFrame = l.endFrame;
    });
    canonicalAudioLayers.forEach((l) => {
      if (l.endFrame > maxFrame) maxFrame = l.endFrame;
    });

    const durationFrames = Math.max(0, maxFrame);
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
    const trimSec = Math.max(0, item.mediaStartOffset || 0);

    const startFrame = FrameTime.secondsToFrame(startSec, fps, FrameRoundingPolicy.ROUND_FLOOR);
    const durationFrames = FrameTime.secondsToFrame(durSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const endFrame = startFrame + durationFrames;
    const sourceStartFrame = FrameTime.secondsToFrame(trimSec, fps, FrameRoundingPolicy.ROUND_FLOOR);

    const isBg = !!itemAny.isBackground || (
      (item.layerIndex ?? 0) === minLayerIndex && (type === 'video' || type === 'scene')
    );

    // Transform normalization
    const transform = TransformEngine.fromLegacy(
      item.transform as any,
      compositionWidth,
      compositionHeight,
      isBg,
      itemAny.fit || (isBg ? 'cover' : 'contain')
    );

    // Media Source
    const url =
      item.url ||
      item.audioUrl ||
      itemAny.src ||
      itemAny.file ||
      (typeof item.content === 'string' &&
      (item.content.startsWith('http') ||
        item.content.startsWith('blob:') ||
        item.content.startsWith('/') ||
        item.content.startsWith('data:') ||
        item.content.startsWith('wasabi:'))
        ? item.content
        : type !== 'text' && type !== 'subtitle' && typeof item.content === 'string'
        ? item.content
        : '');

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
        color: style.color || '#FFFFFF',
        backgroundColor: style.backgroundColor,
        backgroundOpacity: style.backgroundOpacity,
        textAlign: (style.textAlign as any) || 'center',
        direction: (style.direction as any) || (isArabic ? 'rtl' : 'auto'),
        lineHeight: style.lineHeight || 1.25,
        letterSpacing: style.letterSpacing || 0,
        textShadow: style.textShadow,
        textStroke: style.textStroke,
      };
    }

    // Audio Data
    let audioData: CanonicalAudioData | undefined = undefined;
    if (type === 'video' || type === 'scene' || item.volume !== undefined) {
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

    return {
      id: item.id,
      name: displayName,
      type,
      startFrame,
      endFrame,
      durationFrames,
      sourceStartFrame,
      zIndex: item.layerIndex ?? (index + 10),
      visible: !isHidden,
      hidden: isHidden,
      locked: isLocked,
      transform,
      source,
      textData,
      audioData,
      adjustments: item.adjustments ? {
        brightness: item.adjustments.brightness,
        contrast: item.adjustments.contrast,
        saturation: item.adjustments.saturation,
        opacity: item.adjustments.opacity,
      } : undefined,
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
    const trimSec = Math.max(0, item.mediaStartOffset || 0);

    const startFrame = FrameTime.secondsToFrame(startSec, fps, FrameRoundingPolicy.ROUND_FLOOR);
    const durationFrames = FrameTime.secondsToFrame(durSec, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const endFrame = startFrame + durationFrames;
    const sourceStartFrame = FrameTime.secondsToFrame(trimSec, fps, FrameRoundingPolicy.ROUND_FLOOR);

    const url = item.audioUrl || item.url || (typeof item.content === 'string' && item.content.startsWith('http') ? item.content : '');

    const audioData: CanonicalAudioData = {
      volume: item.isMuted ? 0 : (item.volume ?? 1.0),
      isMuted: !!item.isMuted,
      fadeInFrames: FrameTime.secondsToFrame(item.fadeIn || 0, fps),
      fadeOutFrames: FrameTime.secondsToFrame(item.fadeOut || 0, fps),
      playbackRate: item.playbackRate || 1.0,
    };

    const rawType = item.type === 'voice' ? 'voice' : item.type === 'audio' ? 'audio' : 'music';
    const typeTitle = rawType.charAt(0).toUpperCase() + rawType.slice(1);

    return {
      id: item.id,
      name: itemAny.name || `${typeTitle} Track ${index + 1}`,
      type: rawType as CanonicalLayerType,
      startFrame,
      endFrame,
      durationFrames,
      sourceStartFrame,
      zIndex: item.layerIndex ?? index,
      visible: true,
      transform: TransformEngine.createDefault(1920, 1080),
      source: url ? { url, assetId: item.id } : undefined,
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
        return 'audio';
      default:
        return 'video';
    }
  }
}
