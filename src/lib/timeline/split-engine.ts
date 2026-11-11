import { v4 as uuidv4 } from 'uuid';
import { TimelineItem, StudioBlock } from '../types';
import { FrameTime, FrameRoundingPolicy } from '../composition/frame-time';

export interface SplitResult<T> {
  success: boolean;
  left?: T;
  right?: T;
  reason?: 'TOO_CLOSE_TO_EDGE' | 'NOT_WITHIN_CLIP' | 'INVALID_DURATION' | 'INVALID_INPUT';
  message?: string;
  splitTime?: number;
}

export interface SplitOptions {
  fps?: number;
  minDurationSeconds?: number;
}

export const DEFAULT_MIN_SPLIT_DURATION = 0.1; // 100ms minimum clip length

/**
 * Authoritative Canonical Split Engine for Muejam Studio.
 * Guarantees frame-accuracy, zero gap/overlap, media offset correctness,
 * transition/animation boundary hygiene, and layerId preservation.
 */
export class TimelineSplitEngine {
  /**
   * Quantizes a time in seconds to the nearest valid frame boundary.
   */
  public static quantizeToFrame(time: number, fps: number = 30): number {
    const frame = FrameTime.secondsToFrame(time, fps, FrameRoundingPolicy.ROUND_NEAREST);
    return FrameTime.frameToSeconds(frame, fps);
  }

  /**
   * Splits a TimelineItem into two continuous segments at the given splitTime.
   */
  public static splitTimelineItem(
    item: TimelineItem,
    rawSplitTime: number,
    options: SplitOptions = {}
  ): SplitResult<TimelineItem> {
    if (!item || !Number.isFinite(item.start) || !Number.isFinite(item.duration)) {
      return { success: false, reason: 'INVALID_INPUT', message: 'Invalid item data' };
    }

    const fps = options.fps && options.fps > 0 ? options.fps : 30;
    const minDur = Math.max(options.minDurationSeconds ?? DEFAULT_MIN_SPLIT_DURATION, 2 / fps);

    // Quantize splitTime to frame boundary
    const quantizedSplitTime = this.quantizeToFrame(rawSplitTime, fps);
    const itemStart = item.start;
    const itemEnd = itemStart + item.duration;

    // Check if playhead is strictly inside the clip
    if (quantizedSplitTime <= itemStart || quantizedSplitTime >= itemEnd) {
      return {
        success: false,
        reason: 'NOT_WITHIN_CLIP',
        message: 'Split position is outside clip boundaries',
        splitTime: quantizedSplitTime,
      };
    }

    const leftDuration = Number((quantizedSplitTime - itemStart).toFixed(6));
    const rightDuration = Number((itemEnd - quantizedSplitTime).toFixed(6));

    if (leftDuration < minDur || rightDuration < minDur) {
      return {
        success: false,
        reason: 'TOO_CLOSE_TO_EDGE',
        message: 'Split point is too close to the clip boundary',
        splitTime: quantizedSplitTime,
      };
    }

    const playbackRate = item.playbackRate || 1;
    const mediaTimeConsumed = leftDuration * playbackRate;
    const currentOffset = typeof item.mediaStartOffset === 'number' ? item.mediaStartOffset : 0;
    const newRightOffset = Number((currentOffset + mediaTimeConsumed).toFixed(6));

    // Handle captions / word sync splitting
    let leftWords = item.words;
    let rightWords = item.words;
    let leftTextStyle = item.textStyle ? { ...item.textStyle } : undefined;
    let rightTextStyle = item.textStyle ? { ...item.textStyle } : undefined;

    if (item.words && item.words.length > 0) {
      leftWords = item.words
        .filter((w) => w.start < leftDuration)
        .map((w) => ({ ...w, end: Math.min(w.end, leftDuration) }));

      rightWords = item.words
        .filter((w) => w.end > leftDuration)
        .map((w) => ({
          ...w,
          start: Math.max(0, Number((w.start - leftDuration).toFixed(4))),
          end: Math.max(0.01, Number((w.end - leftDuration).toFixed(4))),
        }));

      if (leftTextStyle) leftTextStyle.words = leftWords;
      if (rightTextStyle) rightTextStyle.words = rightWords;
    }

    // Handle transcript segments
    let leftTranscript = item.transcriptSegments;
    let rightTranscript = item.transcriptSegments;
    if (item.transcriptSegments && item.transcriptSegments.length > 0) {
      leftTranscript = item.transcriptSegments
        .filter((s) => s.start < leftDuration)
        .map((s) => ({ ...s, end: Math.min(s.end, leftDuration) }));

      rightTranscript = item.transcriptSegments
        .filter((s) => s.end > leftDuration)
        .map((s) => ({
          ...s,
          start: Math.max(0, Number((s.start - leftDuration).toFixed(4))),
          end: Math.max(0.01, Number((s.end - leftDuration).toFixed(4))),
        }));
    }

    // Construct Left Segment
    const leftItem: TimelineItem = {
      ...item,
      id: item.id, // Preserves original clip ID
      start: itemStart,
      duration: leftDuration,
      layerId: item.layerId,
      layerIndex: item.layerIndex,
      type: item.type, // Strictly preserved
      // Transitions: Keep entrance, clear exit
      transitionIn: item.transitionIn,
      transitionOut: undefined,
      transition: undefined, // Clear any legacy transition at split boundary
      // Animations: Keep in, clear out
      animation: item.animation
        ? {
            in: item.animation.in,
            out: undefined,
          }
        : undefined,
      // Audio Fades: Keep fadeIn, clear fadeOut
      fadeIn: item.fadeIn,
      fadeOut: undefined,
      // Metadata & Subtitles
      words: leftWords,
      textStyle: leftTextStyle,
      transcriptSegments: leftTranscript,
    };

    // Construct Right Segment
    const rightItem: TimelineItem = {
      ...item,
      id: uuidv4(), // Unique ID for right-hand segment
      start: quantizedSplitTime,
      duration: rightDuration,
      mediaStartOffset:
        item.type === 'video' ||
        item.type === 'scene' ||
        item.type === 'audio' ||
        item.type === 'voice' ||
        item.type === 'music' ||
        item.type === 'sfx'
          ? newRightOffset
          : undefined,
      layerId: item.layerId,
      layerIndex: item.layerIndex,
      type: item.type, // Strictly preserved
      // Transitions: Clear entrance at split, keep exit
      transitionIn: undefined,
      transitionOut: item.transitionOut,
      transition: undefined, // Clear cut-boundary transition
      // Animations: Clear in, keep out
      animation: item.animation
        ? {
            in: undefined,
            out: item.animation.out,
          }
        : undefined,
      // Audio Fades: Clear fadeIn, keep fadeOut
      fadeIn: undefined,
      fadeOut: item.fadeOut,
      // Metadata & Subtitles
      words: rightWords,
      textStyle: rightTextStyle,
      transcriptSegments: rightTranscript,
    };

    return {
      success: true,
      left: leftItem,
      right: rightItem,
      splitTime: quantizedSplitTime,
    };
  }

  /**
   * Splits a StudioBlock (Voice Card) into two continuous segments.
   */
  public static splitStudioBlock(
    block: StudioBlock,
    blockStartTime: number,
    rawSplitTime: number,
    options: SplitOptions = {}
  ): SplitResult<StudioBlock> {
    if (!block || !Number.isFinite(block.duration)) {
      return { success: false, reason: 'INVALID_INPUT', message: 'Invalid block data' };
    }

    const fps = options.fps && options.fps > 0 ? options.fps : 30;
    const minDur = Math.max(options.minDurationSeconds ?? DEFAULT_MIN_SPLIT_DURATION, 2 / fps);

    const quantizedSplitTime = this.quantizeToFrame(rawSplitTime, fps);
    const blockDuration = block.duration || 0;
    const blockEnd = blockStartTime + blockDuration;

    if (quantizedSplitTime <= blockStartTime || quantizedSplitTime >= blockEnd) {
      return {
        success: false,
        reason: 'NOT_WITHIN_CLIP',
        message: 'Split position is outside voice block boundaries',
        splitTime: quantizedSplitTime,
      };
    }

    const leftDuration = Number((quantizedSplitTime - blockStartTime).toFixed(6));
    const rightDuration = Number((blockEnd - quantizedSplitTime).toFixed(6));

    if (leftDuration < minDur || rightDuration < minDur) {
      return {
        success: false,
        reason: 'TOO_CLOSE_TO_EDGE',
        message: 'Split point is too close to the voice block boundary',
        splitTime: quantizedSplitTime,
      };
    }

    const playbackRate = block.playbackRate || 1;
    const mediaTimeConsumed = leftDuration * playbackRate;
    const currentTrim = block.trimStart || 0;
    const newRightTrim = Number((currentTrim + mediaTimeConsumed).toFixed(6));

    const firstPart: StudioBlock = {
      ...block,
      duration: leftDuration,
      fadeOut: undefined,
    };

    const secondPart: StudioBlock = {
      ...block,
      id: uuidv4(),
      created_at: new Date().toISOString(),
      duration: rightDuration,
      trimStart: newRightTrim,
      fadeIn: undefined,
    };

    return {
      success: true,
      left: firstPart,
      right: secondPart,
      splitTime: quantizedSplitTime,
    };
  }
}
