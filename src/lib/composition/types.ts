/**
 * Canonical Composition & Frame Contract (Phase 1 Foundation)
 *
 * This module defines the deterministic, renderer-independent source of truth
 * for the Muejam Studio video rendering architecture.
 *
 * It is consumed by both the future WebGL/WebGPU Live Preview Engine
 * and the FFmpeg/WebCodecs Export Engine.
 */

export type CanonicalLayerType =
  | 'video'
  | 'image'
  | 'text'
  | 'subtitle'
  | 'audio'
  | 'voice'
  | 'music'
  | 'scene';

export type LayerFitMode = 'contain' | 'cover' | 'fill' | 'native';

export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

export type TextDirection = 'ltr' | 'rtl' | 'auto';

export interface PixelDimensions {
  readonly width: number;
  readonly height: number;
}

/**
 * Canonical 2D Transform operating strictly in Composition World Coordinates.
 * Origin (0, 0) is top-left of the composition.
 * Position (x, y) is the composition pixel coordinate where the anchor point sits.
 */
export interface CanonicalTransform {
  /** X coordinate in composition pixels from the left edge */
  readonly x: number;
  /** Y coordinate in composition pixels from the top edge */
  readonly y: number;
  /** Base width in composition pixels */
  readonly width: number;
  /** Base height in composition pixels */
  readonly height: number;
  /** Horizontal scale multiplier (1.0 = 100%) */
  readonly scaleX: number;
  /** Vertical scale multiplier (1.0 = 100%) */
  readonly scaleY: number;
  /** Rotation in degrees clockwise (0 - 360) */
  readonly rotation: number;
  /** Anchor point horizontal position normalized [0.0 = left, 0.5 = center, 1.0 = right] */
  readonly anchorX: number;
  /** Anchor point vertical position normalized [0.0 = top, 0.5 = center, 1.0 = bottom] */
  readonly anchorY: number;
  /** Layer opacity clamped [0.0 - 1.0] */
  readonly opacity: number;
  /** Fit mode for media layers */
  readonly fit: LayerFitMode;
  /** Flag for background fill layer */
  readonly isBackground?: boolean;
}

/**
 * Text styling and typographical layout properties
 */
export interface CanonicalTextData {
  readonly content: string;
  readonly fontFamily: string;
  readonly fontSize: number; // Base font size in composition pixels
  readonly fontWeight: number | string;
  readonly fontStyle: 'normal' | 'italic';
  readonly textDecoration?: 'none' | 'underline';
  readonly textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  readonly color: string;
  readonly backgroundColor?: string;
  readonly backgroundOpacity?: number;
  readonly textAlign: TextAlignment;
  readonly direction: TextDirection;
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly lines?: readonly string[];
  readonly textShadow?: {
    readonly enabled: boolean;
    readonly color: string;
    readonly blur: number;
    readonly x: number;
    readonly y: number;
  };
  readonly textStroke?: {
    readonly enabled: boolean;
    readonly color: string;
    readonly width: number;
  };
  readonly emphasis?: readonly {
    readonly words: readonly string[];
    readonly color?: string;
    readonly backgroundColor?: string;
    readonly fontWeight?: number | string;
  }[];
  readonly captionTemplate?: string;
  readonly templateConfig?: any;
  readonly borderRadius?: number;
  readonly padding?: string | { readonly x: number; readonly y: number };
  readonly words?: readonly {
    readonly word: string;
    readonly start: number;
    readonly end: number;
  }[];
}

/**
 * Audio mixing, volume curves, and playback speed
 */
export interface CanonicalAudioData {
  /** Master volume multiplier [0.0 - 2.0], default 1.0 */
  readonly volume: number;
  /** Mute state */
  readonly isMuted: boolean;
  /** Fade in duration in frames */
  readonly fadeInFrames: number;
  /** Fade out duration in frames */
  readonly fadeOutFrames: number;
  /** Playback speed rate multiplier (e.g. 1.0, 1.5) */
  readonly playbackRate: number;
}

/**
 * External Media Asset Reference
 */
export interface MediaSourceRef {
  readonly url: string;
  readonly assetId?: string;
  readonly mimeType?: string;
  readonly intrinsicWidth?: number;
  readonly intrinsicHeight?: number;
  readonly sourceDurationFrames?: number;
}

/**
 * Canonical Layer representation.
 * Timing is strictly represented in integer frame numbers.
 */
export interface CanonicalLayer {
  readonly id: string;
  readonly name: string;
  readonly type: CanonicalLayerType;
  /** Start frame on timeline (inclusive) */
  readonly startFrame: number;
  /** End frame on timeline (exclusive: startFrame + durationFrames) */
  readonly endFrame: number;
  /** Duration in frames (endFrame - startFrame) */
  readonly durationFrames: number;
  /** Source trim start offset in frames */
  readonly sourceStartFrame: number;
  /** Rendering order / stack index (higher = rendered on top) */
  readonly zIndex: number;
  /** Visibility toggle */
  readonly visible: boolean;
  /** Hidden flag */
  readonly hidden?: boolean;
  /** Locked from interaction flag */
  readonly locked?: boolean;
  /** Spatial transform */
  readonly transform: CanonicalTransform;
  /** Media source reference if applicable */
  readonly source?: MediaSourceRef;
  /** Text properties if type === 'text' | 'subtitle' */
  readonly textData?: CanonicalTextData;
  /** Audio properties if layer contains audio */
  readonly audioData?: CanonicalAudioData;
  /** Visual adjustments (brightness, contrast, saturation, blur, opacity) */
  readonly adjustments?: CanonicalAdjustments;
  /** Crop rectangle in percentages (x, y, width, height in 0..100) */
  readonly crop?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** Entrance and exit animations */
  readonly animation?: {
    readonly in?: {
      readonly type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
      readonly easing?: 'easeOut' | 'easeIn' | 'linear';
    };
    readonly out?: {
      readonly type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
      readonly easing?: 'easeOut' | 'easeIn' | 'linear';
    };
  };
  /** Transition template configuration */
  readonly transition?: {
    readonly id: string;
    readonly presetId: string;
    readonly duration: number;
    readonly fromClipId?: string;
    readonly toClipId?: string;
    readonly direction?: any;
    readonly params?: Record<string, any>;
    readonly role?: 'in' | 'out';
    readonly boundaryFrame?: number;
    readonly transitionStartFrame?: number;
    readonly transitionEndFrame?: number;
  };
  /** Transitions for dual in/out boundary handling */
  readonly transitions?: {
    readonly in?: CanonicalLayer['transition'];
    readonly out?: CanonicalLayer['transition'];
  };
  /** Optional scene-level 2D/2.5D camera rig applied to base video/image layers for parallax parity */
  readonly cameraRig?: import('../motion-graphics/evaluator').SceneCameraRig2D;
  /** Motion Graphics Engine document if type === 'scene' */
  readonly motionGraphics?: import('../motion-graphics/types').MotionGraphicsDocument;
  /** Remotion Scene Document if type === 'scene' (Phase 7A PoC) */
  readonly remotionScene?: import('../remotion/types').RemotionSceneDocument;
}

export interface CanonicalAdjustments {
  readonly brightness?: number;
  readonly contrast?: number;
  readonly saturation?: number;
  readonly blur?: number;
  readonly opacity?: number;
}

/**
 * Canvas Background Settings
 */
export interface CanonicalBackgroundSettings {
  readonly color: string;
  readonly blurBackground: boolean;
  readonly padding: {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
  };
}

/**
 * Immutable Canonical Composition Snapshot
 */
export interface CanonicalComposition {
  /** Unique snapshot / project identifier */
  readonly id: string;
  /** Human-readable title */
  readonly name: string;
  /** Output width in exact integer pixels */
  readonly width: number;
  /** Output height in exact integer pixels */
  readonly height: number;
  /** Frame rate (frames per second), e.g. 30, 60 */
  readonly fps: number;
  /** Total timeline duration in integer frames */
  readonly durationFrames: number;
  /** Total timeline duration in seconds (computed: durationFrames / fps) */
  readonly durationSeconds: number;
  /** Pixel aspect ratio (default 1.0 for square pixels) */
  readonly pixelAspectRatio: number;
  /** Canvas background configuration */
  readonly background: CanonicalBackgroundSettings;
  /** Ordered list of canonical layers */
  readonly layers: readonly CanonicalLayer[];
  /** Audio-only tracks (music, voiceover) */
  readonly audioLayers: readonly CanonicalLayer[];
  /** Creation timestamp for determinism audit */
  readonly version: number;
}
