
import { OutputData } from "@editorjs/editorjs";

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
  onboarding_completed?: boolean;
  profession?: string;
}

export interface HasuraUser {
  id: string;
  displayName: string;
  email: string;
  passwordHash: string;
  roles: { role: string }[];
  avatarUrl?: string;
  phoneNumber?: string;
  emailVerified?: boolean;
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

export interface TimelineItem {
  id: string;
  type: 'video' | 'image' | 'text' | 'subtitle' | 'audio' | 'scene' | 'voice' | 'effect' | 'music';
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
  };
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  volume?: number;
  playbackRate?: number;
  mediaStartOffset?: number; // Trimming offset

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
    fontWeight?: string | 'normal' | 'bold';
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
}

export interface TimelineLayer {
  id: string; // UUID
  type: 'visual' | 'audio' | 'text'; // [FIX] Added 'text' for text layer
  order: number; // 0-indexed (Bottom to Top)
  name?: string;
  isLocked: boolean;
  isVisible: boolean;
  clips: TimelineItem[];
}

export interface ProjectDataV2 {
  version: 2;
  kind: "projectData";
  layers: TimelineLayer[];
  settings?: {
    activePresetId?: string;
  };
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
  };
}
