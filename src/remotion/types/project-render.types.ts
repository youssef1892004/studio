/**
 * Muejam Studio — Project Render Snapshot Types for Remotion
 *
 * Defines the unified normalized render model bridging the Native Timeline,
 * Media Assets, and MotionGraphicsDocuments to Remotion's frame composition engine.
 */

import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';

export interface RemotionVisualItem {
  readonly id: string;
  readonly type: 'video' | 'image' | 'text' | 'motion';
  readonly startFrame: number;
  readonly durationInFrames: number;
  readonly zIndex: number;
  readonly layerIndex: number;
  readonly opacity: number;
  readonly transform: {
    readonly xPercent: number;
    readonly yPercent: number;
    readonly scale: number;
    readonly rotation: number;
    readonly fit: 'cover' | 'contain' | 'fill' | 'native';
  };
  readonly src?: string;
  readonly startFromFrame?: number; // Video trimming offset in frames
  readonly startFromSec?: number; // Video trimming offset in seconds for @remotion/media trimBefore
  readonly playbackRate?: number;
  readonly textContent?: string;
  readonly textStyle?: {
    readonly fontSize: number;
    readonly color: string;
    readonly backgroundColor: string;
    readonly fontFamily?: string;
    readonly fontWeight: string;
    readonly textAlign?: string;
    readonly lineHeight?: number;
    readonly letterSpacing?: number;
    readonly textShadow?: {
      readonly color: string;
      readonly blur: number;
      readonly x: number;
      readonly y: number;
    };
    readonly textStroke?: {
      readonly width: number;
      readonly color: string;
    };
  };
  readonly motionDoc?: MotionGraphicsDocument;
}

export interface RemotionAudioItem {
  readonly id: string;
  readonly type: 'voice' | 'music' | 'sfx' | 'audio';
  readonly src: string;
  readonly startFrame: number;
  readonly durationInFrames: number;
  readonly startFromFrame: number; // Audio trimming offset in frames
  readonly startFromSec?: number; // Audio trimming offset in seconds for @remotion/media trimBefore
  readonly baseVolume: number; // 0..1
  readonly fadeInFrames: number;
  readonly fadeOutFrames: number;
  readonly isMuted: boolean;
  readonly playbackRate: number;
}

export interface RemotionProjectCompositionProps extends Record<string, unknown> {
  readonly projectId: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
  readonly background: string;
  readonly visualItems: RemotionVisualItem[];
  readonly audioItems: RemotionAudioItem[];
  readonly audioDuckingEnabled?: boolean;
}

