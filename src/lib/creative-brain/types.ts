/**
 * Muejam Studio — AI Creative Brain v1 Contracts
 *
 * Versioned CreativeProductionPlan schema representing authentic AI-directed
 * film, motion graphics, and narrative production architecture.
 *
 * Architectural Role:
 * - Decoupled from fixed layout templates (NOT restricted to a fixed list of layouts)
 * - Decoupled from Remotion / Native Timeline execution internals
 * - Designed to feed Asset Intelligence, Scene Compiler (MotionGraphicsDocument),
 *   and Native Timeline builders in downstream phases.
 */

export const CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION = '1.0.0' as const;

export type CreativeLanguage = 'ar' | 'en' | 'bilingual' | 'auto';
export type CreativeAspectRatio = '16:9' | '9:16' | '1:1' | '4:5';
export type CreativeTextDirection = 'rtl' | 'ltr';

export interface CreativeBrandIdentityInput {
  brandName?: string;
  websiteUrl?: string;
  tagline?: string;
  toneOfVoice?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  logoUrl?: string;
  mustInclude?: string[];
  avoid?: string[];
}

export interface CreativeVisualPreferencesInput {
  aestheticDirection?: string;
  pacingPreference?: 'contemplative' | 'balanced' | 'energetic' | 'rapid' | 'auto';
  colorMood?: string;
  preferMotionGraphics?: boolean;
  preferRealFootage?: boolean;
  referenceNotes?: string;
}

export interface CreativeAvailableAssetInput {
  id: string;
  name: string;
  mediaType: 'image' | 'video' | 'audio';
  role?: string;
  description?: string;
  url?: string;
}

/**
 * Structured input sent to the AI Creative Brain.
 */
export interface CreativeBriefInput {
  brief: string;
  targetAudience: string;
  videoPurpose: string;
  language: CreativeLanguage;
  durationSec: number;
  platform: string;
  aspectRatio: CreativeAspectRatio;
  brandIdentity?: CreativeBrandIdentityInput;
  visualPreferences?: CreativeVisualPreferencesInput;
  availableAssets?: CreativeAvailableAssetInput[];
  projectId?: string;
}

export interface CreativeColorPaletteSpec {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  textPrimary: string;
  textMuted: string;
}

export interface CreativeColorStrategy {
  concept: string;
  palette: CreativeColorPaletteSpec;
  contrastMode: 'dark' | 'light' | 'mixed_dynamic';
  progressionAcrossScenes: string;
}

export interface CreativeEditingEnergyPoint {
  phase: string;
  energyLevel: number; // 1..10
  description: string;
}

export interface CreativeEditingRhythm {
  pacingProfile: string;
  averageCutCadenceSec: number;
  energyCurve: CreativeEditingEnergyPoint[];
  rhythmNotes: string;
}

/**
 * Section A: Overall Creative & Artistic Direction
 */
export interface CreativeDirectionSpec {
  artisticDirection: string;
  visualStorytellingApproach: string;
  cinematicLanguage: string;
  colorStrategy: CreativeColorStrategy;
  editingRhythm: CreativeEditingRhythm;
  overallCreativeConcept: string;
  creativeThesisRationale: string;
}

export interface StoryboardProgressionBeat {
  sceneIndex: number;
  beatName: string;
  emotionalShift: string;
  cognitiveGoal: string;
}

/**
 * Section B: Storyboard & Narrative Architecture
 */
export interface StoryboardArchitecture {
  sceneCount: number;
  sceneCountRationale: string;
  narrativeArc: string;
  pacingBreakdown: string;
  progressionBeats: StoryboardProgressionBeat[];
}

export type CreativeAssetKind =
  | 'video_footage'
  | 'still_image'
  | 'product_visual'
  | 'brand_logo'
  | 'ui_screen'
  | 'custom_illustration'
  | 'motion_graphic_primitive'
  | 'texture_overlay'
  | 'voiceover'
  | 'music_stem'
  | 'sfx';

export interface SceneRequiredAsset {
  assetRequirementId: string;
  assetKind: CreativeAssetKind;
  role: 'background' | 'hero_subject' | 'supporting_broll' | 'brand_mark' | 'data_visual' | 'overlay' | 'audio';
  description: string;
  visualStyleNotes: string;
  searchKeywords: string[];
  generationPrompt?: string;
  matchedUserAssetId?: string;
  priority: 'essential' | 'recommended' | 'optional';
}

export interface SpatialCompositionZone {
  zoneId: string;
  role: string;
  boundsPercent: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  contentDescription: string;
  layerDepth: 'background' | 'midground' | 'foreground' | 'overlay';
}

export interface SceneLayoutDecisions {
  compositionApproach: string;
  focalPoint: string;
  visualHierarchy: string[];
  spatialZones: SpatialCompositionZone[];
  negativeSpaceUsage: string;
}

export interface SceneLayerPlane {
  zIndex: number;
  layerName: string;
  layerRole: string;
  treatment: string;
  blendOrOpacityNote?: string;
}

export interface SceneLayeringAndDepth {
  depthStrategy: string;
  layers: SceneLayerPlane[];
}

export type SceneCameraStyle =
  | 'dolly_push'
  | 'dolly_pull'
  | 'tracking_pan'
  | 'orbital_shift'
  | 'crane_aerial'
  | 'handheld_tension'
  | 'controlled_reveal';

export interface SceneCameraMovement {
  movementType: string;
  framing: string;
  motionPathDescription: string;
  speedCurve: string;
  intensity: 'subtle' | 'moderate' | 'dynamic';
  cameraStyle?: SceneCameraStyle;
  perspectiveTiltDeg?: number;
}

export interface SceneTypographySpec {
  headline?: {
    text: string;
    placementNotes: string;
    hierarchyRank: number;
    visualTreatment: string;
    emphasisWords?: string[];
  };
  subtext?: {
    text: string;
    placementNotes: string;
    hierarchyRank: number;
  };
  calloutElements?: Array<{
    label: string;
    purpose: string;
    placementNotes: string;
  }>;
  typographyDirection: {
    fontPairingMood: string;
    scaleContrast: string;
    alignmentStrategy: string;
    kineticTextBehavior: string;
  };
}

export interface SceneAnimationBeat {
  offsetSec: number;
  durationSec: number;
  target: string;
  action: string;
  easingFeel: string;
}

export type SceneMotionPrimitiveKind =
  | 'server_rack_lights'
  | 'data_streams'
  | 'particle_field'
  | 'energy_storm_transform'
  | 'network_expansion'
  | 'volumetric_light_rays'
  | 'heat_stress_pulse'
  | 'logo_reveal_stage'
  | 'kinetic_underline_sweep';

export interface SceneMotionElementDirective {
  primitive: SceneMotionPrimitiveKind;
  layerDepth: 'background' | 'midground' | 'foreground' | 'overlay';
  startSec?: number;
  endSec?: number;
  intensity?: number;
  direction?: 'upward' | 'inward' | 'outward' | 'left_to_right' | 'right_to_left' | 'radial';
  primaryColor?: string;
  secondaryColor?: string;
  description?: string;
}

export interface SceneAnimationInstructions {
  choreographyConcept: string;
  timingBeats: SceneAnimationBeat[];
  continuousMotionNotes: string;
  initialVisualState?: string;
  mainSubjectMovement?: string;
  secondaryMotion?: string;
  finalVisualState?: string;
  motionTiming?: string;
  easingStrategy?: string;
  audioSyncNotes?: string;
  motionPrimitives?: SceneMotionElementDirective[];
}

export interface SceneTransitionInstruction {
  type: string;
  durationSec: number;
  visualBridgeDescription: string;
  motivatedBy: string;
}

export interface SceneSoundEffectCue {
  cueTimeOffsetSec: number;
  sfxDescription: string;
  sonicPurpose: string;
  intensity: 'subtle' | 'medium' | 'prominent';
  searchKeywords: string[];
}

export interface SceneAudioInstructions {
  narration: {
    hasVoiceover: boolean;
    spokenScript: string;
    vocalDeliveryTone: string;
    pacingWpmTarget?: number;
    pauseCues?: string[];
    syncWithVisualCue: string;
  };
  musicCue: {
    roleInScene: string;
    energyLevel: number; // 1..10
    instrumentationFocus: string;
    dynamicChange?: string;
  };
  soundEffects: SceneSoundEffectCue[];
  audioTransitionNote: string;
}

export interface SceneArtDirection {
  environmentSetting: string;
  lightingDesign: string;
  visualMetaphor: string;
  colorMoodShift?: string;
  compositionRole:
    | 'hero_plate'
    | 'split_editorial'
    | 'kinetic_statement'
    | 'product_showcase'
    | 'data_story'
    | 'brand_reveal';
  focalSubject?: string;
  negativeSpaceZone: 'left' | 'right' | 'top' | 'bottom' | 'center' | 'lower_third';
  avoidMotifs?: string[];
}

/**
 * Section C: Complete Self-Contained Scene Plan
 * Devised freely by AI from content — never bound to fixed template IDs.
 */
export interface CreativeScenePlan {
  sceneId: string;
  sceneNumber: number;
  title: string;
  narrativeRole: string;
  objective: string;
  durationSec: number;
  startTimeSec: number;
  endTimeSec: number;
  visualConcept: string;
  artDirection?: SceneArtDirection;
  layoutDecisions: SceneLayoutDecisions;
  requiredAssets: SceneRequiredAsset[];
  layeringAndDepth: SceneLayeringAndDepth;
  cameraMovement: SceneCameraMovement;
  textAndTypography: SceneTypographySpec;
  animationInstructions: SceneAnimationInstructions;
  transitionToNext: SceneTransitionInstruction;
  audioInstructions: SceneAudioInstructions;
  creativeRationale: string;
}

export interface GlobalAudioSyncPoint {
  timeSec: number;
  visualEvent: string;
  audioEvent: string;
  creativeEffect: string;
}

/**
 * Section D: Global Audio & Musical Direction
 */
export interface GlobalAudioDirection {
  overallAudioPhilosophy: string;
  voiceoverStrategy: {
    required: boolean;
    narratorPersona: string;
    deliveryArc: string;
    languageAndDialect: string;
    pacingGuidelines: string;
  };
  musicDirection: {
    genreAndStyle: string;
    emotionalArc: string;
    tempoBpmRange: string;
    instrumentationPalette: string[];
    duckingStrategy: string;
    musicPromptForSourcing: string;
  };
  soundDesignDirection: {
    sonicSignature: string;
    transitionAudioGrammar: string;
    spatialLayeringNotes: string;
  };
  synchronizationPlan: {
    masterTimingDiscipline: string;
    keySyncPoints: GlobalAudioSyncPoint[];
  };
}

export interface ModelAttributionMeta {
  provider: string;
  model: string;
  requestedModel?: string;
  returnedModel?: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  latencyMs: number;
  attempts: number;
}

export interface DownstreamIntegrationPath {
  assetRequirementsCount: number;
  recommendedSceneCompilerMode: 'freeform_ai_scene_compiler';
  timelineLayerMapping: {
    visualTrack: string;
    graphicsAndTypographyTrack: string;
    voiceoverTrack: string;
    musicBedTrack: string;
    sfxTrack: string;
  };
  notes: string;
}

/**
 * Canonical Versioned Output Contract for AI Creative Brain Phase 1.
 */
export interface CreativeProductionPlan {
  schemaVersion: typeof CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION;
  planId: string;
  createdAt: string;
  title: string;
  logline: string;
  briefSummary: string;
  language: 'ar' | 'en' | 'bilingual';
  textDirection: CreativeTextDirection;
  platform: string;
  aspectRatio: CreativeAspectRatio;
  resolution: {
    width: number;
    height: number;
    fps: number;
  };
  requestedDurationSec?: number;
  totalDurationSec: number;
  modelAttribution: ModelAttributionMeta;
  creativeDirection: CreativeDirectionSpec;
  storyboard: StoryboardArchitecture;
  scenes: CreativeScenePlan[];
  audioDirection: GlobalAudioDirection;
  downstreamIntegrationPath: DownstreamIntegrationPath;
}

export interface CreativePlanValidationError {
  path: string;
  message: string;
}

export interface CreativePlanValidationResult {
  valid: boolean;
  errors: CreativePlanValidationError[];
  warnings: string[];
}
