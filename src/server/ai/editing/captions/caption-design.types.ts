import { TimelineItem } from '@/lib/types';

export type CaptionDesignPreset =
  | 'clean_professional'
  | 'dynamic_creator'
  | 'cinematic'
  | 'educational'
  | 'minimal_subtitle';

export type SemanticCaptionRole =
  | 'hook'
  | 'normal'
  | 'important_point'
  | 'technical_term'
  | 'statistic'
  | 'question'
  | 'conclusion'
  | 'call_to_action';

export interface CaptionInput {
  id: string;
  text: string;
  start: number;
  duration: number;
  layerId?: string;
  layerIndex?: number;
}

export interface CaptionEmphasis {
  words: string[];
  color?: string;
  backgroundColor?: string;
  fontWeight?: string | number;
}

export interface CaptionTypography {
  fontFamily: string;
  fontSize: number;
  fontWeight: string | number;
  color: string;
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  lineHeight?: number;
}

export interface CaptionBackground {
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderRadius?: number;
  padding?: string;
}

export interface CaptionShadowAndStroke {
  textShadow?: {
    enabled: boolean;
    color: string;
    blur: number;
    x: number;
    y: number;
  };
  textStroke?: {
    enabled: boolean;
    width: number;
    color: string;
  };
}

export interface CaptionAnimationSpec {
  in?: {
    type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
    direction?: 'up' | 'down' | 'left' | 'right';
    duration: number;
    easing?: 'easeOut' | 'easeIn' | 'linear';
  };
  out?: {
    type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
    direction?: 'up' | 'down' | 'left' | 'right';
    duration: number;
    easing?: 'easeOut' | 'easeIn' | 'linear';
  };
}

export interface CaptionPositionSpec {
  x: number; // percentage (0 - 100), default 50
  y: number; // percentage (0 - 100), default 82
  scale?: number;
}

export interface CaptionDesign {
  captionId: string;
  /** Cryptographic hash of the original text to guarantee strict content immutability */
  originalTextHash: string;
  start: number;
  duration: number;
  semanticRole: SemanticCaptionRole;
  design: {
    stylePreset: CaptionDesignPreset;
    textStyle: {
      fontFamily: string;
      fontSize: number;
      fontWeight: string | number;
      color: string;
      backgroundColor?: string;
      backgroundOpacity?: number;
      textAlign?: 'left' | 'center' | 'right';
      letterSpacing?: number;
      lineHeight?: number;
      textShadow?: {
        enabled: boolean;
        color: string;
        blur: number;
        x: number;
        y: number;
      };
      textStroke?: {
        enabled: boolean;
        width: number;
        color: string;
      };
      emphasis?: CaptionEmphasis[];
    };
    animation?: CaptionAnimationSpec;
    position?: CaptionPositionSpec;
    explanation: string;
    warnings?: string[];
  };
}

export interface CaptionDesignPlan {
  version: '1.0';
  projectId: string;
  preset: CaptionDesignPreset;
  captionDesigns: CaptionDesign[];
  summary: {
    totalCaptions: number;
    highlightedCaptions: number;
    animatedCaptions: number;
  };
}

export interface GenerateCaptionDesignPlanRequest {
  projectId: string;
  preset: CaptionDesignPreset;
  captions: CaptionInput[];
  userPreferences?: string;
  aspectRatio?: string;
  videoTopic?: string;
}

export interface ApplyCaptionDesignRequest {
  projectId: string;
  plan: CaptionDesignPlan;
  captionIds?: string[];
}
