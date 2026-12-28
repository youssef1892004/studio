import { OutputData } from "@editorjs/editorjs";
import type { CreativeProductionPlan } from "./creative-brain/types";
import type { CompiledCreativeProject } from "./creative-brain/compiler/types";
import type {
  EditOwnership,
  PendingAiFieldSuggestion,
} from "./motion-graphics/types";

export type { EditOwnership, PendingAiFieldSuggestion };

export interface Voice {
  name: string;
  voiceId: string;
  gender: 'Male' | 'Female' | 'Not specified';
  languageName: string;
  languageCode: string;
  countryName: string;
  countryCode: string;
  characterName: string;
  provider?: string;
  isPro?: boolean;
}

// Represents a single editor card/block in the studio UI
export interface StudioBlock {
  // Backend fields from Voice_Studio_blocks
  id: string;
  project_id: string;
  block_index: string; // Changed to string for database compatibility
  content: OutputData;
  s3_url?: string;
  created_at: string;
  voice?: string;
  provider?: string;
  speed?: number;
  pitch?: number;

  // Frontend-only state
  // voice: string; // Moved to backend
  audioUrl?: string;      // Temporary URL for client-side playback
  duration?: number;
  isGenerating?: boolean;
  job_id?: string;
  isArabic?: boolean;
  trimStart?: number;
  trimEnd?: number;
  // Require explicit user selection before generation
  voiceSelected?: boolean;
  error?: string;
  volume?: number;
  playbackRate?: number;
  isMuted?: boolean;   // [Audio Inspector] Mute toggle
  fadeIn?: number;     // [Audio Inspector] Fade in duration (seconds)
  fadeOut?: number;    // [Audio Inspector] Fade out duration (seconds)
}

export interface User {
  id: string;
  displayName: string;
  email: string;
  roles: string[];
  avatarUrl?: string;
  phoneNumber?: string;
  emailVerified?: boolean;
  disabled?: boolean;
  onboarding_completed?: boolean;
  profession?: string;
}

export interface HasuraUser {
  id: string;
  displayName: string;
  email: string;
  passwordHash: string;
  roles: { role: string }[];
  defaultRole?: string;
  avatarUrl?: string;
  phoneNumber?: string;
  emailVerified?: boolean;
  disabled?: boolean;
  onboarding_completed?: boolean;
  profession?: string;
}

export interface Project {
  id: string;
  name: string;
  title?: string;
  description: string;
  created_at: string;
  user_id: string;
  blocks_json?: any;
  image_url?: any;
  assets?: any[];
  folderId?: string | null;
  member_ids?: string[];
  [key: string]: any;
}

export interface Subscription {
  id: string;
  active: boolean;
  remaining_chars: number;
  end_date: string;
  plan: {
    name: string;
    max_chars: number;
  };
}

export interface AspectRatioPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  ratio: number; // width / height
  description: string;
  icon?: string;
}

export const ASPECT_RATIO_PRESETS: AspectRatioPreset[] = [
  {
    id: 'tiktok',
    name: 'TikTok / Reels',
    width: 720,
    height: 1280,
    ratio: 9 / 16,
    description: '9:16 Vertical',
    icon: 'smartphone'
  },
  {
    id: 'youtube',
    name: 'YouTube / Widescreen',
    width: 1920,
    height: 1080,
    ratio: 16 / 9,
    description: '16:9 Landscape',
    icon: 'youtube'
  },
  {
    id: 'instagram',
    name: 'Instagram Post',
    width: 1080,
    height: 1080,
    ratio: 1,
    description: '1:1 Square',
    icon: 'instagram'
  },
  {
    id: 'instagram_square',
    name: 'Instagram Post (1:1)',
    width: 1080,
    height: 1080,
    ratio: 1,
    description: '1:1 Square',
    icon: 'instagram'
  },
  {
    id: 'portrait_4_5',
    name: 'Instagram Portrait (4:5)',
    width: 1080,
    height: 1350,
    ratio: 4 / 5,
    description: '4:5 Portrait',
    icon: 'smartphone'
  },
  {
    id: 'twitter',
    name: 'Twitter / LinkedIn',
    width: 1200,
    height: 675,
    ratio: 16 / 9,
    description: '16:9 Landscape',
    icon: 'twitter'
  },
  {
    id: 'facebook',
    name: 'Facebook / Square',
    width: 1080,
    height: 1080,
    ratio: 1,
    description: '1:1 Square',
    icon: 'facebook'
  }
];


// --- Timeline & Layer Architecture (V2) ---

export interface VideoAdjustments {
  brightness?: number; // 0.5 to 1.5, default 1
  contrast?: number;   // 0.5 to 1.5, default 1
  saturation?: number; // 0 to 2, default 1
  opacity?: number;    // 0 to 1, default 1
}

export interface CropRect {
  x: number; // %
  y: number; // %
  width: number; // %
  height: number; // %
}

export type TrackType = 'image' | 'video' | 'scene' | 'effect' | 'text' | 'music';

export interface TimelineItemMetadata {
  ownership?: EditOwnership;
  generationSessionId?: string;
  aiSourceRevision?: number;
  userModifiedFields?: string[];
  pendingAiSuggestions?: Record<string, PendingAiFieldSuggestion>;
  userDeletedElementIds?: string[];
  [key: string]: any;
}

export interface TimelineItem {
  id: string;
  name?: string; // Clip / scene display name
  type: 'video' | 'image' | 'text' | 'subtitle' | 'audio' | 'scene' | 'voice' | 'effect' | 'music' | 'sfx';
  // Layer Logic
  layerIndex?: number; // @deprecated in V2 (UI only, derived from Layer.order)
  layerId?: string;    // Link to Parent Layer

  // Timing
  start: number;
  duration: number;

  // Content
  content: string; // Text, Image URL, or Effect Name
  url?: string; // Explicit URL for PreviewPlayer
  audioUrl?: string; // For Voice/Audio

  // Properties
  transform?: {
    x: number;
    y: number;
    scale: number;
    rotation: number;
    baseWidthPercent?: number; // Base width as % of Canvas Width
    baseHeightPercent?: number; // Base height as % of Canvas Height
    width?: number; // @deprecated in V2 (pixels)
    height?: number; // @deprecated in V2 (pixels)
    fit?: 'cover' | 'contain' | 'fill' | 'native' | 'crop';
  };
  fit?: 'cover' | 'contain' | 'fill' | 'native' | 'crop';
  uploadStatus?: 'local' | 'uploading' | 'done' | 'error';
  localMediaId?: string;
  storageMode?: 'local' | 'cloud';
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  volume?: number;
  playbackRate?: number;
  mediaStartOffset?: number; // Trimming offset
  trimStart?: number; // Trimming start offset
  trimEnd?: number; // Trimming end offset
  isBackground?: boolean; // Background visual layer indicator

  // AI Voice Metadata
  sourceType?: 'ai_voice' | 'imported' | 'voice_clone' | 'dubbed';
  provider?: 'elevenlabs' | 'openai' | 'custom';
  generationId?: string;

  sourceDuration?: number; // Original media duration for limiting resize
  isDurationResolved?: boolean; // True if metadata has been confirmed
  durationFallback?: boolean; // True if metadata failed and we used a safe default
  isMuted?: boolean;   // [Audio Inspector] Mute toggle
  fadeIn?: number;     // [Audio Inspector] Fade in duration (seconds)
  fadeOut?: number;    // [Audio Inspector] Fade out duration (seconds)

  // Auto-Transcription (AI Features)
  transcript?: string;
  transcriptStatus?: 'processing' | 'done' | 'error';
  transcriptJobId?: string;
  transcriptSegments?: { text: string; start: number; end: number }[];
  aiAnalysis?: {
    feedback: string;
    stumblesToCut: { start: number; end: number; reason: string; text: string }[];
  };

  // Phase 1: Video Adjustments
  adjustments?: VideoAdjustments;
  crop?: CropRect;

  // Text specific
  textStyle?: {
    fontSize?: number;
    color?: string;
    backgroundColor?: string;
    backgroundOpacity?: number;
    fontFamily?: string;
    fontWeight?: string | number;
    fontStyle?: 'normal' | 'italic';
    textDecoration?: 'none' | 'underline';
    textAlign?: 'left' | 'center' | 'right';
    lineHeight?: number;          // e.g. 1.0–3.0
    letterSpacing?: number;       // px
    textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
    direction?: 'ltr' | 'rtl';
    opacity?: number;             // 0–1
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
    yPosition?: number; // % from top
    xPosition?: number; // % from left
    emphasis?: {
      words: string[];
      color?: string;
      backgroundColor?: string;
      fontWeight?: string | number;
    }[];
    captionTemplate?: string;
    templateConfig?: any;
    borderRadius?: number;
    padding?: string;
    words?: { word: string; start: number; end: number; confidence?: number }[];
  };

  // Animations (Phase 5)
  animation?: {
    in?: {
      type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
      direction?: 'up' | 'down' | 'left' | 'right';
      duration: number; // in seconds
      easing?: 'easeOut' | 'easeIn' | 'linear';
    };
    out?: {
      type: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
      direction?: 'up' | 'down' | 'left' | 'right';
      duration: number; // in seconds
      easing?: 'easeOut' | 'easeIn' | 'linear';
    };
  };

  // Transitions (Boundary and Entrance/Exit)
  transition?: any;
  transitionIn?: any;
  transitionOut?: any;

  // Linkage
  blockId?: string; // Link to Voice Block
  isGenerating?: boolean; // UI State
  visible?: boolean;
  words?: { word: string; start: number; end: number; confidence?: number }[];

  // AI Video Creator & Asset Slot Association (Phase 1)
  slotId?: string; // Optional reference to AssetSlot.slotId (for replaceable media)
  sceneId?: string; // Optional reference to VideoSceneDefinition.sceneId

  // AI Motion Graphics Engine (Phase 6)
  motionGraphics?: import('./motion-graphics/types').MotionGraphicsDocument;

  // Remotion Integration PoC (Phase 7A)
  remotionScene?: import('./remotion/types').RemotionSceneDocument;

  // Arbitrary & Code-Authored Metadata (Phase 7D) + User-edit protection
  metadata?: TimelineItemMetadata;
}

export interface TimelineLayer {
  id: string; // UUID
  type: 'visual' | 'audio' | 'text'; // [FIX] Added 'text' for text layer
  order: number; // 0-indexed (Bottom to Top)
  name?: string;
  isLocked: boolean;
  isVisible: boolean;
  isMuted?: boolean;
  clips: TimelineItem[];
}

// -------------------------------------------------------------
// AI Video Creator & Smart Template Models (Phase 1)
// -------------------------------------------------------------

export type NarrativeStage =
  | 'hook'
  | 'setup'
  | 'core_explanation'
  | 'climax'
  | 'payoff'
  | 'sponsor'
  | 'cta'
  // Common narrative framework aliases
  | 'problem'
  | 'solution'
  | 'proof'
  | 'custom';

export type AssetSlotFit = 'cover' | 'contain' | 'crop' | 'fill';

export interface AssetSlot {
  slotId: string; // e.g. "hero_footage", "product_image", "broll_01", "logo_slot"
  id?: string; // Compatibility alias for slotId
  label: string; // User-facing display label, e.g. "صورة المنتج"
  allowedTypes: ('video' | 'image')[];
  defaultAssetUrl?: string; // Initial placeholder or AI-generated media URL
  currentAssetUrl?: string; // Replaced / active media URL
  // Compatibility aliases for spec naming consistency
  defaultContent?: string; // Compatibility alias for defaultAssetUrl
  assignedContent?: string; // Compatibility alias for currentAssetUrl
  targetClipId?: string; // Direct binding to TimelineItem.id
  timelineItemId?: string; // Compatibility alias for targetClipId
  fit: AssetSlotFit;
  aspectRatioPreference?: number; // e.g. 1.777 (16:9), 0.5625 (9:16), 1.0 (1:1)
  requiredDuration?: number; // Minimum or target duration in seconds if video
  isReplaced: boolean;
  description?: string;
  metadata?: Record<string, unknown>;
}

export interface SceneTransitionIntent {
  presetId: string; // From TransitionRegistry, e.g. "cross_dissolve", "whip_pan_left"
  duration: number; // In seconds, e.g. 0.5
  direction?: 'left' | 'right' | 'up' | 'down';
  params?: Record<string, any>;
}

export interface VideoSceneDefinition {
  sceneId: string; // Unique stable scene ID, e.g. "scene_hook_01"
  id?: string; // Compatibility alias for sceneId
  name: string; // Display name, e.g. "المشهد الافتتاحي - الصدمة"
  order: number; // Chronological order (0, 1, 2...)
  start: number; // Scene start time in seconds
  duration: number; // Scene duration in seconds
  narrativeStage: NarrativeStage;
  linkedClipIds: string[]; // References to TimelineItem.id residing in this scene
  // Compatibility aliases for clip references
  timelineItemIds?: string[];
  clipIds?: string[];
  slotIds?: string[]; // References to AssetSlot.slotId in this scene
  styleTokenOverrides?: Partial<SharedStyleTokens>;
  transitionToNext?: SceneTransitionIntent;
  // Compatibility aliases for scene transitions
  transitionIn?: SceneTransitionIntent;
  transitionOut?: SceneTransitionIntent;
  metadata?: Record<string, unknown>;
}

export interface SharedStyleTokens {
  palette?: {
    primary?: string; // Main text / headline color (e.g. "#FFFFFF")
    accent?: string; // Secondary emphasis color (e.g. "#FFDE00")
    background?: string; // Canvas backdrop color (e.g. "#0A0F1D")
    brand?: string;
  };
  typography?: {
    headlineFont?: string; // e.g. "Cairo", "Tajawal", "Noto Kufi Arabic"
    bodyFont?: string; // e.g. "Almarai", "Inter"
    fontWeight?: number; // e.g. 800
  };
  motion?: {
    defaultEasing?: 'easeOut' | 'easeInOut' | 'linear' | string;
    defaultTransitionDuration?: number; // in seconds, e.g. 0.5
  };
}

export type AssetVisionCategory =
  | 'company_logo'
  | 'brand_symbol'
  | 'product_image'
  | 'product_packaging'
  | 'company_identity'
  | 'app_screenshot'
  | 'website_screenshot'
  | 'person'
  | 'location'
  | 'architecture'
  | 'technology'
  | 'business_visual'
  | 'illustration'
  | 'icon'
  | 'infographic'
  | 'chart'
  | 'document'
  | 'background_image'
  | 'generic_reference'
  | 'other';

export type AssetVisionDetectedRole =
  | 'logo'
  | 'brand'
  | 'product'
  | 'screenshot'
  | 'person'
  | 'background'
  | 'broll'
  | 'illustration'
  | 'icon'
  | 'other'
  // Legacy PreGenAssetRole compatibility
  | 'product_image'
  | 'main_footage'
  | 'supporting_visual'
  | 'ui_screenshot';

export type AssetVisionStatus = 'pending' | 'analyzing' | 'completed' | 'failed';

export interface AssetVisionAnalysis {
  assetId: string;
  assetUrl?: string;
  assetName?: string;
  status: AssetVisionStatus;
  analyzedAt: string;
  modelVersion: string;
  contentHash?: string;
  description: string;
  categories: AssetVisionCategory[];
  semanticTags: string[];
  detectedRole: AssetVisionDetectedRole;
  legacyRole?: 'logo' | 'product_image' | 'main_footage' | 'supporting_visual' | 'ui_screenshot';
  extractedText?: string;
  textLanguage?: string;
  brandName?: string;
  dominantColors?: string[];
  aspectRatio?: string;
  imageWidth?: number;
  imageHeight?: number;
  hasTransparency?: boolean;
  composition?: {
    framing?: string;
    subjectPlacement?: string;
    orientation?: 'landscape' | 'portrait' | 'square';
    backgroundType?: string;
  };
  regions?: Array<{
    label: string;
    kind: string;
    x: number;
    y: number;
    width: number;
    height: number;
    text?: string;
    priority?: 'primary' | 'secondary' | 'detail';
  }>;
  primaryRegion?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  suggestedFocusRegion?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  readability?: 'crisp' | 'medium' | 'dense_small';
  videoStyleProfile?: Record<string, any>;
  confidence: number;
  errorMessage?: string;
}

export interface SceneAssetSelectionItem {
  assetId: string;
  assetName?: string;
  assetUrl?: string;
  role: 'logo' | 'primary_visual' | 'supporting_visual' | 'background' | 'product' | 'screenshot';
  reason: string;
  confidence: number;
  confidenceTier?: 'high' | 'medium' | 'low';
}

export interface SceneAssetSelection {
  sceneId: string;
  purpose: string;
  selectedAssets: SceneAssetSelectionItem[];
  fallbackSource?: 'project_asset' | 'media_library' | 'stock_media' | 'ai_generated' | 'motion_graphics';
}

export type CreationChatStage =
  | 'collecting_brief'
  | 'analyzing'
  | 'awaiting_approval'
  | 'producing'
  | 'ready';

export type CreationChatAttachmentRole =
  | 'logo'
  | 'product_image'
  | 'main_footage'
  | 'supporting_visual'
  | 'ui_screenshot'
  | 'voiceover'
  | 'music'
  | 'reference';

export type CreationAttachmentAnalysisStage =
  | 'received'
  | 'uploading'
  | 'analyzing_image'
  | 'extracting_identity'
  | 'analyzing_video'
  | 'ready'
  | 'error';

export type CreationJobStepKey =
  | 'understanding_brief'
  | 'analyzing_attachments'
  | 'building_creative_vision'
  | 'designing_storyboard'
  | 'searching_visual_assets'
  | 'preparing_scenes'
  | 'motion_and_camera'
  | 'generating_voiceover'
  | 'generating_sfx'
  | 'syncing_audio'
  | 'assembling_video'
  | 'preparing_preview';

export type CreationAIEngine = 'creative_brain' | 'classic_director';

export interface ClassicDirectorProductionSnapshot {
  planId: string;
  title: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  totalDuration: number;
  scenes: VideoSceneDefinition[];
  timelineItems: TimelineItem[];
  layers: TimelineLayer[];
  assetSlots: Record<string, AssetSlot>;
  styleTokens?: SharedStyleTokens;
  activePresetId: string;
  builtAt: string;
}

export type CreationJobStepStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface CreationJobStep {
  key: CreationJobStepKey;
  labelAr: string;
  labelEn: string;
  status: CreationJobStepStatus;
  progressPercent?: number;
  detailAr?: string;
  detailEn?: string;
  startedAt?: string;
  endedAt?: string;
  errorMessage?: string;
}

export type CreationProductionJobType =
  | 'creative_analysis'
  | 'video_production'
  | 'studio_director_generation';

export type CreationProductionJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancel_requested'
  | 'cancelled';

export interface CreationProductionJobRecord {
  id: string;
  projectId: string;
  userId: string;
  jobType: CreationProductionJobType;
  engine?: CreationAIEngine;
  status: CreationProductionJobStatus;
  executionMode: 'server_worker';
  idempotencyKey?: string;
  currentStepKey?: CreationJobStepKey | null;
  progressPercent: number;
  steps: CreationJobStep[];
  inputPayload: Record<string, any>;
  checkpoint?: Record<string, any> | null;
  resultSummary?: Record<string, any> | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  workerId?: string | null;
  workerLease?: string | null;
  retryCount: number;
  createdAt: string;
  startedAt?: string | null;
  updatedAt: string;
  completedAt?: string | null;
}

export type CreationAttachmentSourceOrigin = 'new_upload' | 'project_library';

export interface ProjectAssetRegistryEntry {
  contentHash: string;
  assetId?: string;
  name: string;
  mimeType: string;
  mediaCategory: 'image' | 'video' | 'audio' | 'reference';
  role?: CreationChatAttachmentRole;
  sizeBytes: number;
  key: string;
  url: string;
  previewUrl: string;
  createdAt: string;
  uploadedBy?: string;
  sourceOrigin?: CreationAttachmentSourceOrigin;
}

export interface CreationChatAttachment {
  id: string;
  assetId?: string;
  contentHash?: string;
  analysisVersion?: string;
  sourceOrigin?: CreationAttachmentSourceOrigin;
  name: string;
  url: string;
  previewUrl?: string;
  mimeType: string;
  mediaType: 'image' | 'video' | 'audio' | 'reference';
  role: CreationChatAttachmentRole;
  sizeBytes?: number;
  status: 'uploading' | 'analyzing' | 'ready' | 'error';
  analysisStage?: CreationAttachmentAnalysisStage;
  analysisSummaryAr?: string;
  analysisSummaryEn?: string;
  mediaMetadata?: {
    width?: number;
    height?: number;
    durationSec?: number;
    aspectRatio?: string;
    thumbnailDataUrl?: string;
    videoStyleProfile?: Record<string, any>;
  };
  errorMessage?: string;
  extractedTextSnippet?: string;
  analysis?: AssetVisionAnalysis;
  createdAt?: string;
}

export interface CreationChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  kind:
    | 'text'
    | 'brief_submission'
    | 'creative_analysis'
    | 'approval_action'
    | 'production_result'
    | 'status_note'
    | 'error';
  content: string;
  createdAt: string;
  attachments?: CreationChatAttachment[];
  planId?: string;
  jobId?: string;
  revisionNote?: string;
  engine?: CreationAIEngine;
}

export interface CreationChatState {
  version: '1.0';
  stage: CreationChatStage;
  selectedEngine?: CreationAIEngine;
  activeJobId?: string;
  lastJobId?: string;
  activeBrief?: {
    brief: string;
    targetAudience?: string;
    videoPurpose?: string;
    durationSec: number;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:5';
    language: 'ar' | 'en' | 'bilingual' | 'auto';
    brandName?: string;
    primaryColor?: string;
    accentColor?: string;
  };
  draftBrief?: string;
  attachments: CreationChatAttachment[];
  messages: CreationChatMessage[];
  approvedPlanId?: string;
  approvedAt?: string;
  lastProductionCompletedAt?: string;
  lastProductionSummary?: string;
}

export type NarrationPresetId =
  | 'premium_ad'
  | 'natural_egyptian'
  | 'corporate'
  | 'documentary'
  | 'energetic_social';

export interface NarrationControlSettings {
  presetId?: NarrationPresetId;
  stability?: number;       // 0.0 .. 1.0
  similarityBoost?: number; // 0.0 .. 1.0
  style?: number;           // 0.0 .. 1.0 (only applied on models supporting style)
  speed?: number;           // 0.7 .. 1.2
  useSpeakerBoost?: boolean;
  languageCode?: string;    // e.g. 'ar' (only applied on models supporting language_code)
  modelId?: string;
}

export interface SceneVoiceOverride {
  voiceId: string;
  voiceName?: string;
  publicOwnerId?: string;
  controls?: NarrationControlSettings;
}

export interface ProjectVoiceSettings {
  defaultVoiceId: string;
  defaultVoiceName?: string;
  defaultPublicOwnerId?: string;
  narrationControls: NarrationControlSettings;
  perSceneOverrides?: Record<string, SceneVoiceOverride>;
  updatedAt?: string;
}

export interface AppliedCreativeBrainSceneSummary {
  sceneId: string;
  sceneNumber: number;
  title: string;
  startSec: number;
  durationSec: number;
  timelineItemIds: string[];
}

export interface AppliedCreativeBrainRecord {
  applicationId: string;
  planId: string;
  planApplicationKey: string;
  appliedAt: string;
  mode: 'initial' | 'append' | 'replace';
  partial: boolean;
  appliedScenes: AppliedCreativeBrainSceneSummary[];
  skippedScenes: Array<{
    sceneId: string;
    sceneNumber: number;
    title: string;
    reason: string;
  }>;
  warnings: string[];
  timelineItemIds: string[];
  cardIds: string[];
  slotIds: string[];
  startSec: number;
  endSec: number;
}

export interface ProjectAIMetadata {
  generationPrompt?: string;
  scriptText?: string;
  creativeDirection?: string;
  isTemplate?: boolean;
  templateCategory?: string;
  templateName?: string;
  templateId?: string;
  instantiatedAt?: string;
  generatedAt?: string;
  assetAnalyses?: Record<string, AssetVisionAnalysis>;
  projectAssetRegistry?: Record<string, ProjectAssetRegistryEntry>;
  excludedAssetIds?: string[];
  activeCreationEngine?: CreationAIEngine;
  creativeProductionPlan?: CreativeProductionPlan;
  compiledCreativeProject?: CompiledCreativeProject;
  /** Immutable generation-time rationale and provenance snapshot for either creative plan path. */
  creativePlanContract?: import('@/lib/creative-plan-contract').CreativePlanContractResult;
  classicDirectorPlan?: Record<string, any>;
  classicDirectorProduction?: ClassicDirectorProductionSnapshot;
  lastJobCostAccounting?: Record<string, any>;
  creativePlanHistory?: Array<{
    planId: string;
    title: string;
    createdAt: string;
    sceneCount: number;
    schemaVersion: string;
  }>;
  lastCreativeBrainApplication?: AppliedCreativeBrainRecord | null;
  creativeBrainTimelineApplications?: AppliedCreativeBrainRecord[];
  creationChat?: CreationChatState;
  voiceSettings?: ProjectVoiceSettings;
}

export interface ProjectDataV2 {
  version: 2;
  kind: "projectData";
  layers: TimelineLayer[];
  settings?: {
    activePresetId?: string;
  };
  // Optional V2.1 extensions (100% backward compatible with legacy V2)
  schemaRevision?: "2.0" | "2.1" | string;
  scenes?: VideoSceneDefinition[];
  assetSlots?: Record<string, AssetSlot>;
  styleTokens?: SharedStyleTokens;
  aiMetadata?: ProjectAIMetadata;
}

export interface MuejamProjectFile {
  version: string;
  metadata: {
    title: string;
    description: string;
    createdAt: string;
    exportedAt: string;
  };
  settings: {
    activePresetId: string;
  };
  content: {
    voiceBlocks: StudioBlock[];
    timelineItems: TimelineItem[];
    layersState?: TimelineLayer[];
    scenes?: VideoSceneDefinition[];
    assetSlots?: Record<string, AssetSlot>;
    styleTokens?: SharedStyleTokens;
    aiMetadata?: ProjectAIMetadata;
  };
}
