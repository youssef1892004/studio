/**
 * Muejam Studio — AI Thumbnail Studio Types
 * Layer-based, serializable scene model for 1280x720 YouTube thumbnails.
 */

export type ThumbnailLayerType = 'text' | 'graphic' | 'lighting' | 'image';

export interface BaseThumbnailLayer {
  id: string;
  type: ThumbnailLayerType;
  name: string;
  x: number;      // 0 to 1280 coordinate space
  y: number;      // 0 to 720 coordinate space
  width: number;
  height: number;
  rotation?: number; // degrees
  opacity?: number;  // 0 to 1
  visible: boolean;
  locked?: boolean;
  zIndex: number;
}

export interface ThumbnailTextLayer extends BaseThumbnailLayer {
  type: 'text';
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number | string;
  fillColor?: string;
  color?: string; // Compatibility alias
  gradientFill?: {
    start: string;
    end: string;
    angle?: number;
    from?: string; // Compatibility
    to?: string;   // Compatibility
    direction?: string;
  };
  strokeColor?: string;
  strokeWidth?: number;
  stroke?: {
    color: string;
    width: number;
  };
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadow?: {
    color: string;
    blur: number;
    offsetX: number;
    offsetY: number;
  };
  glowColor?: string;
  glowRadius?: number;
  glow?: {
    color: string;
    blur: number;
  };
  backgroundColor?: string;
  backgroundPaddingX?: number;
  backgroundPaddingY?: number;
  backgroundRadius?: number;
  textAlign?: 'right' | 'center' | 'left';
  direction?: 'rtl' | 'ltr';
  lineHeight?: number;
  letterSpacing?: number;
}

export interface ThumbnailGraphicLayer extends BaseThumbnailLayer {
  type: 'graphic';
  shape?: 'rectangle' | 'badge' | 'circle' | 'accent_line' | 'glow_dot' | 'gradient_backdrop';
  graphicType?: string; // Compatibility alias
  fillColor?: string;
  fill?: string;        // Compatibility alias
  gradient?: {
    start: string;
    end: string;
    from?: string;
    to?: string;
    direction?: string;
  };
  cornerRadius?: number;
  borderRadius?: number; // Compatibility alias
  strokeColor?: string;
  strokeWidth?: number;
  border?: {
    color: string;
    width: number;
  };
  shadowColor?: string;
  shadowBlur?: number;
  shadow?: {
    color: string;
    blur: number;
    offsetX: number;
    offsetY: number;
  };
  label?: string;
  labelColor?: string;
  labelSize?: number;
}

export interface ThumbnailLightingLayer extends BaseThumbnailLayer {
  type: 'lighting';
  effectType: 'radial_glow' | 'light_beam' | 'color_wash' | 'bloom' | 'vignette';
  color: string;
  intensity?: number; // 0 to 1
  blendMode: 'screen' | 'overlay' | 'lighter' | 'hard-light' | 'normal' | string;
}

export interface ThumbnailImageLayer extends BaseThumbnailLayer {
  type: 'image';
  imageUrl?: string;
  url?: string; // Compatibility alias
  scale?: number;
  rimLightColor?: string;
  rimLightBlur?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  stroke?: {
    color: string;
    width: number;
  };
  glow?: {
    color: string;
    blur: number;
  };
}

export type ThumbnailLayer =
  | ThumbnailTextLayer
  | ThumbnailGraphicLayer
  | ThumbnailLightingLayer
  | ThumbnailImageLayer;

export interface ThumbnailBackground {
  imageUrl?: string;
  url?: string; // Compatibility alias
  brightness?: number;  // 0 - 200 (100 = default)
  contrast?: number;    // 0 - 200 (100 = default)
  saturation?: number;  // 0 - 200 (100 = default)
  blur?: number;        // 0 - 20 px
  vignette?: number;    // 0 - 100 % or 0 - 1
  colorOverlay?: string; // hex / rgba
  colorOverlayOpacity?: number; // 0 - 1
  gradientOverlay?: {
    enabled?: boolean;
    startColor?: string;
    endColor?: string;
    direction?: 'to-right' | 'to-left';
  };
  darkenBehindText?: boolean;
  zoom?: number;
  posX?: number;
  posY?: number;
  filters?: {
    brightness: number;
    contrast: number;
    saturation: number;
    blur: number;
    vignette: number;
    colorOverlay: string;
    colorOverlayOpacity: number;
    darkenBehindText: boolean;
  };
  transform?: {
    scale: number;
    x: number;
    y: number;
  };
}

export interface ThumbnailScene {
  id: string;
  projectId: string;
  width: number;  // 1280
  height: number; // 720
  background: ThumbnailBackground;
  layers: ThumbnailLayer[];
  updatedAt: string;
}

export type CompositionLayout = 'subject_right_text_left' | 'subject_left_text_right' | 'subject_center';
export type ThumbnailStyleCategory = 'cinematic' | 'technology' | 'gaming' | 'dramatic_vlog' | 'educational' | 'reaction' | 'business';

export interface ThumbnailArtDirection {
  styleCategory: ThumbnailStyleCategory;
  headline: string;
  secondaryText?: string;
  badgeText?: string;
  typographyPresetId: string;
  primaryColor: string;
  accentColor: string;
  strokeColor: string;
  strokeWidth: number;
  glowColor: string;
  lightingIntensity?: number;
  composition: CompositionLayout;
  rationale?: string;
}

export interface ThumbnailCreativeConcept {
  id: string;
  title: string;
  description: string;
  styleCategory: ThumbnailStyleCategory;
  composition: CompositionLayout;
  headline: string;
  secondaryText?: string;
  typographyPresetId: string;
  colorPalette: string[];
  imagePrompt: string;
  rationale: string;
  imageUrl?: string;
}

export interface ThumbnailCreativeBrief {
  mainSubject?: string;
  topic?: string;
  videoTopic?: string;
  audience?: string;
  targetAudience?: string;
  hook?: string;
  visualHook?: string;
  suggestedHeadlines?: string[];
  suggestedHeadline?: string;
  suggestedSecondaryText?: string;
  recommendedComposition?: string;
  composition?: CompositionLayout;
  lightingMood?: string;
  colorPalette?: string[];
  styleCategory?: ThumbnailStyleCategory;
  textFreeArtworkPrompt?: string;
  imagePrompt?: string;
  artDirection?: ThumbnailArtDirection;
  concepts?: ThumbnailCreativeConcept[];
}

export interface ThumbnailTypographyPreset {
  id: string;
  name: string;
  description: string;
  style: Partial<ThumbnailTextLayer>;
}

export interface AIFeedbackSuggestion {
  id: string;
  type?: 'contrast' | 'length' | 'composition' | 'lighting' | 'hierarchy' | 'warning' | 'improvement';
  title: string;
  description: string;
  severity?: 'info' | 'warning' | 'tip';
  actionLabel?: string;
  autoFixAction?: () => void;
  applyAction?: (scene: ThumbnailScene) => ThumbnailScene;
}
