import { SlotRoleType } from '../templates/types';

export type MotionElementType =
  | 'text'
  | 'shape'
  | 'card'
  | 'image'
  | 'video'
  | 'counter'
  | 'progress_bar'
  | 'progressBar'
  | 'badge'
  | 'divider'
  | 'region'
  | 'container'
  | 'icon'
  | 'waveform'
  | 'procedural_fx';

export type ShapeKind = 'rectangle' | 'circle' | 'pill' | 'line';

export type AnimationType =
  | 'fade'
  | 'pop'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'scaleX'
  | 'scaleY'
  | 'pulse'
  | 'float'
  | 'count_up'
  | 'progress_fill';

export type EasingType =
  | 'linear'
  | 'easeInOut'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeOutBack'
  | 'easeOutElastic'
  | 'easeOutExpo'
  | 'easeInOutExpo'
  | 'easeOutQuint'
  | 'spring';

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
}

/**
 * Explicit coordinate space contract for Motion Graphics geometry:
 * - 'px': Design-space pixels relative to (doc.width || 1920) x (doc.height || 1080)
 * - 'percent': Normalized percentage [0..100] of composition width/height
 */
export type CoordinateSpace = 'px' | 'percent';

/**
 * Explicit time space contract for animation start times:
 * - 'scene': Absolute timestamp in seconds from scene start (0..doc.duration)
 * - 'local': Offset in seconds from the parent element's appearance time (0..el.duration)
 */
export type AnimationTimeSpace = 'scene' | 'local';

export type MotionAnimationPreset =
  | 'fade_in'
  | 'fade_out'
  | 'slide_in_left'
  | 'slide_in_right'
  | 'slide_in_up'
  | 'slide_in_down'
  | 'slide_out_left'
  | 'slide_out_right'
  | 'slide_out_up'
  | 'slide_out_down'
  | 'scale_up'
  | 'scale_down'
  | 'pop_in'
  | 'float'
  | 'pulse'
  | 'count_up'
  | 'progress_fill'
  // Extended Motion Recipes (Phase 7C)
  | 'bounce_in'
  | 'overshoot_in'
  | 'badge_drop'
  | 'float_tilt'
  | 'glow_pulse'
  | 'shimmer_sweep'
  | 'scalex'
  | 'scaley'
  | 'wipe_reveal_left'
  | 'wipe_reveal_right'
  | 'wipe_reveal_down'
  | 'wipe_reveal_up'
  | 'radial_expand'
  | 'curtain_reveal'
  | 'divider_draw'
  | 'card_flip_horizontal'
  | 'full_to_split'
  | 'split_to_full'
  | 'pip_enter'
  | 'pip_relocate'
  | 'stagger_cards'
  | 'text_highlight_sweep'
  | 'pan_zoom_in'
  | 'pan_zoom_out'
  | 'pan_left_to_right'
  // Creative Brain Phase 4 Motion Director Presets
  | 'typewriter_reveal'
  | 'glitch_out'
  | 'glitch_jitter'
  | 'strobe_flash'
  | 'scanline_sweep'
  | 'breathing_glow'
  | 'glow_expand'
  | 'pop_out'
  | 'zoom_out'
  | 'wipe_out';

export type SupportedProceduralFxKind =
  | 'server_rack_lights'
  | 'data_streams'
  | 'particle_field'
  | 'energy_storm_transform'
  | 'network_expansion'
  | 'volumetric_light_rays'
  | 'heat_stress_pulse'
  | 'logo_reveal_stage'
  | 'kinetic_underline_sweep';

export interface MotionCompatibilityWarning {
  code:
    | 'UNSUPPORTED_PROCEDURAL_FX'
    | 'UNSUPPORTED_ANIMATION_PRESET'
    | 'UNSUPPORTED_ELEMENT_TYPE';
  elementId: string;
  detail: string;
  message: string;
}

export interface EvaluatedCameraLayerTransform {
  scale: number;
  txPx: number;
  tyPx: number;
  rotateDeg: number;
  rotateXDeg: number;
  rotateYDeg: number;
  perspectivePx: number;
  originX: number;
  originY: number;
  depthWeight: number;
  effectiveDepth: number;
}

export type TransitionPatternId =
  | 'cross_dissolve'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'slide_down'
  | 'zoom_push'
  | 'zoom_pull'
  | 'split_panel_reveal'
  | 'horizontal_wipe'
  | 'vertical_wipe'
  | 'moving_divider'
  | 'before_after_wipe'
  | 'masked_circle_reveal'
  | 'full_to_pip_transition'
  | 'pip_to_full_transition'
  | 'card_to_fullscreen'
  | 'split_expand'
  | 'split_collapse'
  | 'geometric_grid_wipe'
  | 'fade_through_color'
  | 'brand_outro_resolve';

export type CompositionLayoutId =
  // Category A: Kinetic Typography & Editorial
  | 'kinetic_centered_headline'
  | 'hero_showcase'
  | 'word_progressive_reveal'
  | 'highlight_keyword_sweep'
  | 'split_typography_statement'
  | 'stacked_editorial_headline'
  | 'side_accent_statement'
  | 'oversized_numeric_statement'
  | 'kinetic_quote_trust'
  | 'kinetic_quote'
  // Category B: Split-Screen & Media Choreography
  | 'split_full_to_bottom_two_thirds'
  | 'split_full_to_top_two_thirds'
  | 'split_vertical_left_panel'
  | 'split_vertical_right_panel'
  | 'split_horizontal_50_50'
  | 'split_vertical_50_50_comparison'
  | 'split_comparison'
  | 'pip_corner_callout'
  | 'pip_relocating_badge'
  | 'three_panel_editorial'
  | 'four_panel_grid'
  // Category C: Product Presentation & UI Explanations
  | 'product_browser_frame'
  | 'product_walkthrough'
  | 'product_callout_annotations'
  | 'product_feature_zoom'
  | 'product_expanding_card'
  | 'product_layered_depth'
  | 'product_side_diagram'
  | 'software_workflow_pipeline'
  // Category D: Explainer, Infographics & Data
  | 'workflow_sequential_steps'
  | 'workflow_steps'
  | 'horizontal_process_timeline'
  | 'vertical_journey_timeline'
  | 'comparative_feature_matrix'
  | 'comparison_matrix'
  | 'radial_metric_breakdown'
  | 'metric_counter_progress'
  | 'metric_highlight'
  | 'waveform_audio_narration'
  | 'infographic_stat_grid'
  | 'interactive_step_hierarchy'
  | 'brand_outro_cta'
  | 'brand_outro'
  | 'feature_grid'
  // Dynamic & AI-Authored
  | 'diagram_network'
  | 'editorial_showcase'
  | 'split_screen_dynamic'
  | 'infographic_data'
  | 'custom';

export interface TransformAnimation {
  startTime: number;
  duration: number;
  easing?: EasingType;
  coordinateSpace?: CoordinateSpace;
  timeSpace?: 'scene' | 'global' | 'viewport';
  from?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    scale?: number;
    opacity?: number;
    borderRadius?: number;
    coordinateSpace?: CoordinateSpace;
  };
  to?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    scale?: number;
    opacity?: number;
    borderRadius?: number;
    coordinateSpace?: CoordinateSpace;
  };
}

export interface MotionRegion {
  id: string;
  name?: string;
  label?: string;
  role?: 'media' | 'main_footage' | 'ui_screenshot' | 'supporting_visual' | 'logo' | 'content' | 'diagram' | 'overlay' | 'pip' | 'sidebar' | 'header';
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  borderRadius?: number;
  borderWidth?: number;
  borderColor?: string;
  backgroundColor?: string;
  clip?: boolean;
  clipOverflow?: boolean;
  boxShadow?: string;
  transformAnimation?: TransformAnimation;
}

export interface MotionAnimation {
  id: string;
  type: 'entrance' | 'continuous' | 'exit' | 'transform';
  preset: MotionAnimationPreset;
  startTime: number; // Start relative to element appearance (seconds)
  duration: number; // Duration of animation (seconds)
  easing?: EasingType;
  params?: {
    distance?: number;
    scaleStart?: number;
    scaleEnd?: number;
    fadeStart?: number;
    fadeEnd?: number;
    counterStart?: number;
    counterEnd?: number;
    intensity?: number;
    targetX?: number;
    targetY?: number;
    targetWidth?: number;
    targetHeight?: number;
    highlightWords?: string[];
    initialOpacity?: number;
    springConfig?: SpringConfig;
  };
}

export interface MotionKeyframe {
  id: string;
  time: number; // In seconds relative to scene (0..doc.duration)
  properties: {
    x?: number;
    y?: number;
    dx?: number;
    dy?: number;
    width?: number;
    height?: number;
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    scaleMultiplier?: number;
    rotation?: number;
    opacity?: number;
    opacityMultiplier?: number;
    borderRadius?: number;
  };
  easing?: EasingType;
  timeSpace?: 'scene' | 'local';
  composeMode?: 'override' | 'delta';
}

export type EditOwnership = 'ai_draft' | 'hybrid' | 'user';

export interface PendingAiFieldSuggestion {
  value: unknown;
  aiSourceRevision: number;
  updatedAt: string;
  reason?: string;
}

export interface UserEditProtectionMetadata {
  ownership?: EditOwnership;
  generationSessionId?: string;
  aiSourceRevision?: number;
  userModifiedFields?: string[];
  pendingAiSuggestions?: Record<string, PendingAiFieldSuggestion>;
}

export interface MotionGraphicsDocumentMetadata {
  generationSessionId?: string;
  aiSourceRevision?: number;
  userDeletedElementIds?: string[];
  [key: string]: any;
}

export interface MotionElement {
  id: string;
  name?: string;
  type: MotionElementType;
  groupId?: 'background' | 'media' | 'typography' | 'diagram' | 'transitions' | string;
  groupName?: string;
  parentId?: string;
  motionGroup?: {
    id: string;
    staggerIndex?: number;
    staggerDelaySec?: number;
    inheritTransform?: boolean;
  };
  springConfig?: SpringConfig;
  x: number; // Position in design pixels (0..width) or percentage [0-100] per coordinateSpace
  y: number; // Position in design pixels (0..height) or percentage [0-100] per coordinateSpace
  width: number; // Size in design pixels or percentage [0-100] per coordinateSpace
  height: number; // Size in design pixels or percentage [0-100] per coordinateSpace
  coordinateSpace?: CoordinateSpace;
  opacity?: number; // Base opacity [0-1]
  zIndex?: number;
  startTime?: number; // Appearance time relative to scene start (seconds)
  duration?: number; // Visible duration within scene (seconds)

  // Direct transform controls (Phase 7D.4)
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  aspectRatioLocked?: boolean;
  isLocked?: boolean;
  hidden?: boolean;
  depthFactor?: number;
  mixBlendMode?: string;
  fxKind?: string;
  fxConfig?: Record<string, any>;

  // Keyframe sequences (Phase 7D.4)
  keyframes?: MotionKeyframe[];

  // Typography (for text, badges, counters)
  text?: string;
  content?: string;
  fontFamily?: string;
  fontSize?: number; // Base font size in px at 1080p reference
  fontWeight?: string | number;
  color?: string;
  textColor?: string;
  textAlign?: 'left' | 'center' | 'right';
  direction?: 'ltr' | 'rtl';
  letterSpacing?: number;
  lineHeight?: number;
  textShadow?: string;

  // Shapes & Cards
  shapeKind?: ShapeKind;
  shapeType?: string;
  fillColor?: string;
  backgroundColor?: string;
  strokeColor?: string;
  borderColor?: string;
  strokeWidth?: number;
  borderWidth?: number;
  borderRadius?: number;
  boxShadow?: string;
  backdropBlur?: number;
  filter?: string;
  glowColor?: string;
  glowBlur?: number;

  // Metric Counter & Progress
  startValue?: number;
  endValue?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  progressValue?: number;
  counterStart?: number;
  counterEnd?: number;
  counterPrefix?: string;
  counterSuffix?: string;
  counterDecimals?: number;
  progressPercent?: number;
  progressDelaySec?: number;
  progressDurationSec?: number;
  progressEasing?: EasingType;

  // Media / Replaceable Slot
  mediaUrl?: string;
  src?: string;
  url?: string;
  slotId?: string;
  assetSlotId?: string;
  slotRole?: SlotRoleType;
  role?: string;
  mediaFit?: 'cover' | 'contain' | 'fill';
  objectFit?: string;
  crop?: { x: number; y: number; width: number; height: number };

  // Dynamic Region & Transform Choreography (Phase 7C)
  regionId?: string;
  transformAnimation?: TransformAnimation;
  clipPath?: string;
  highlightWords?: string[];
  highlightColor?: string;
  panZoom?: {
    startScale: number;
    endScale: number;
    startX?: number;
    endX?: number;
    startY?: number;
    endY?: number;
    easing?: EasingType;
  };

  // Animation Sequences
  animations?: MotionAnimation[];
  animation?: {
    entrance?: {
      type?: string;
      startTime?: number;
      duration?: number;
      easing?: EasingType;
      [key: string]: any;
    };
    exit?: {
      type?: string;
      startTime?: number;
      duration?: number;
      easing?: EasingType;
      [key: string]: any;
    };
    continuous?: {
      type?: string;
      duration?: number;
      intensity?: number;
      [key: string]: any;
    };
  };

  // User-edit protection & live AI streaming ownership tracking
  ownership?: EditOwnership;
  generationSessionId?: string;
  aiSourceRevision?: number;
  userModifiedFields?: string[];
  pendingAiSuggestions?: Record<string, PendingAiFieldSuggestion>;
}

export interface MotionStyleTokens {
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  borderRadius?: number;
}

/**
 * AI-Driven Visual Art Direction & Identity Contract
 * Establishes cohesive visual identity before generating scene elements.
 */
export interface MotionArtDirection {
  themeName: string; // e.g. "Dark Teal Technical", "Cinematic Warm", "Editorial Minimal", "Bold Monochrome", "Vibrant Creative", "Premium Product", "Data Infographics"
  palette: {
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    backgroundGradient?: string;
    surface: string; // card / surface background
    surfaceBorder: string;
    text: string;
    textMuted: string;
    highlight: string;
  };
  backgroundTreatment: {
    type: 'solid' | 'gradient' | 'grid' | 'mesh' | 'lighting' | 'layered';
    description?: string;
  };
  typographyDirection: 'editorial' | 'bold' | 'minimal' | 'technical' | 'cinematic' | 'expressive';
  compositionLanguage: 'asymmetric' | 'centered' | 'split-screen' | 'editorial' | 'modular' | 'full-bleed' | 'immersive';
  shapeLanguage: 'circles' | 'lines' | 'organic' | 'geometric' | 'diagrammatic' | 'layered-depth';
  lightingAtmosphere: 'subtle-glow' | 'high-contrast' | 'soft-ambient' | 'dramatic-shadows' | 'clean-flat';
}

/**
 * Genuine original-state baseline snapshot for Reset Property, Reset Element, and Reset Scene (Phase 7D.5.3).
 * Preserved independently from edited document and never overwritten by ordinary edits.
 */
export interface MotionGraphicsBaseline {
  elements: MotionElement[];
  backgroundColor?: string;
  backgroundGradient?: string;
  backgroundMediaUrl?: string;
  backgroundType?: 'solid' | 'gradient' | 'image' | 'transparent';
  backgroundAnimation?: 'none' | 'subtle-zoom' | 'pan-left' | 'pan-right' | 'pulse';
  backgroundMediaFit?: 'cover' | 'contain';
  duration?: number;
}

export interface MotionGraphicsDocument {
  version: '1.0';
  id: string;
  name: string;
  description?: string;
  aspectRatio: string; // e.g. "16:9", "9:16", "1:1"
  width: number;
  height: number;
  duration: number; // Scene duration in seconds
  fps: number;
  backgroundColor?: string;
  backgroundGradient?: string;
  backgroundMediaUrl?: string;
  backgroundMediaFit?: 'cover' | 'contain';
  backgroundAnimation?: 'none' | 'subtle-zoom' | 'pan-left' | 'pan-right' | 'pulse';
  backgroundType?: 'solid' | 'gradient' | 'image' | 'transparent';
  styleTokens?: MotionStyleTokens;
  artDirection?: MotionArtDirection;
  layoutId?: CompositionLayoutId;
  regions?: MotionRegion[];
  transitionIn?: { pattern: TransitionPatternId; duration: number } | TransitionPatternId;
  transitionOut?: { pattern: TransitionPatternId; duration: number } | TransitionPatternId;
  elements: MotionElement[];
  compiledHtml?: string;
  compiledCss?: string;
  compiledJs?: string;
  metadata?: MotionGraphicsDocumentMetadata;
  baseline?: MotionGraphicsBaseline;
}

export interface EvaluatedElementState {
  element: MotionElement;
  isVisible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius?: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  rotation: number;
  opacity: number;
  displayValue: string | number;
  progress: number;
  localTime?: number;
  elementDuration?: number;
  showTypewriterCursor?: boolean;
  clipRect?: { x: number; y: number; width: number; height: number };
  highlightProgress?: number;
  panZoomScale?: number;
  panZoomOffsetX?: number;
  panZoomOffsetY?: number;
  wipeProgress?: number;
  wipeDirection?: 'left' | 'right' | 'up' | 'down' | 'center_x' | 'wipe_out_left';
  wordRevealProgress?: number;
  lineMaskProgress?: number;
  activeWordIndex?: number;
  parentId?: string;
  cameraTransform?: EvaluatedCameraLayerTransform;
  compatibilityWarnings?: MotionCompatibilityWarning[];
  isLocked?: boolean;
  hidden?: boolean;
}
