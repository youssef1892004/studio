import { Segment, TranscriptWord } from '../../transcription/ITranscriptProvider';
import { ProjectCreativeContext } from '../director-types';

/**
 * Muejam Studio — AI Editing Intelligence Engine (Phase 1)
 * Core architectural types and contracts.
 */

export type SilenceCategory =
  | 'micro_pause'
  | 'topic_transition'
  | 'dramatic_pause'
  | 'dead_air';

export interface SilenceInterval {
  start: number;
  end: number;
  duration: number;
  category: SilenceCategory;
  precedingText?: string;
  followingText?: string;
  reason?: string;
}

export type NarrativeStage =
  | 'hook'
  | 'setup'
  | 'core_explanation'
  | 'climax'
  | 'payoff'
  | 'sponsor'
  | 'cta';

export interface SemanticScene {
  id: string;
  start: number;
  end: number;
  topic: string;
  stage: NarrativeStage;
  entities: string[];
  visualOpportunities: string[];
  currentVisualDensity: number; // 0.0 - 1.0 (proportion of scene covered by existing visual clips)
  summary?: string;
}

export interface ExistingClipSignal {
  id?: string;
  name?: string;
  src?: string;
  start: number;
  duration: number;
  type: 'video' | 'image' | 'music' | 'text' | 'audio' | 'scene' | 'voice' | 'effect';
  layerIndex: number;
}

export interface ProjectSignals {
  projectId: string;
  duration: number;
  aspectRatio: '9:16' | '16:9' | '1:1';
  transcriptText: string;
  transcriptSegments: Segment[];
  words: TranscriptWord[];
  silences: SilenceInterval[];
  existingClips: ExistingClipSignal[];
  visualCoverage: number; // 0.0 - 1.0 overall visual coverage ratio
  scenes?: SemanticScene[];
  creativeContext?: ProjectCreativeContext;
  signalsHash: string;
}

export type EditSuggestionType =
  | 'visual_broll'
  | 'sound_effect'
  | 'transition'
  | 'music_change'
  | 'text_emphasis'
  | 'pacing_cut';

export type SuggestionPriority = 'critical' | 'high' | 'medium' | 'low';

export type SuggestionStatus = 'suggested' | 'prepared' | 'accepted' | 'rejected' | 'applied';

export type VisualAssetSource =
  | 'stock_visual'
  | 'existing_project_asset'
  | 'brand_asset'
  | 'user_asset'
  | 'generated_visual';

export type VisualTreatmentType =
  | 'person'
  | 'server'
  | 'dashboard'
  | 'code'
  | 'diagram'
  | 'ui'
  | 'infrastructure'
  | 'abstract_visual'
  | 'brand_logo';

export interface VisualConceptCoverage {
  concept: string;
  firstMention: number;
  lastMention: number;
  visualizedAt: number[];
  visualTreatmentTypes: VisualTreatmentType[];
}

export type VisualPlacementMode =
  | 'full_screen'
  | 'overlay'
  | 'picture_in_picture'
  | 'split_screen'
  | 'custom';

export interface VisualPlacement {
  start: number;
  duration: number;
  mode: VisualPlacementMode;
  position?: {
    x: number;
    y: number;
  };
  size?: {
    width?: number;
    height?: number;
    scale?: number;
  };
  transform?: {
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
  };
  fit?: 'cover' | 'contain';
}

export interface SuggestionEvidence {
  start: number;
  end: number;
  text: string;
  matchedConcept: string;
}

export interface EditSuggestion {
  id: string;
  type: EditSuggestionType;
  start: number;
  duration: number;
  intent: string;
  reason: string;
  evidence: SuggestionEvidence;
  placement: VisualPlacement;
  search: {
    queries: string[];
    mediaType: 'video' | 'image' | 'audio';
    orientation?: 'horizontal' | 'vertical';
    targetDuration?: number;
  };
  assetSource?: VisualAssetSource;
  treatmentType?: VisualTreatmentType;
  visualTreatment?: VisualTreatmentType;
  suggestedDuration?: number;
  suggestedTimeRange?: { start: number; end: number };
  conceptId?: string;
  sceneId?: string;
  confidence: number; // 0.0 - 1.0
  priority: SuggestionPriority;
  status: SuggestionStatus;
}

export interface EditPlan {
  version: '1.0';
  id: string;
  projectId: string;
  createdAt: string;
  signalsHash: string;
  density: 'minimal' | 'balanced' | 'dynamic';
  scenes: SemanticScene[];
  suggestions: EditSuggestion[];
  summary: {
    totalSuggestions: number;
    brollCount: number;
    sfxCount: number;
    transitionCount: number;
    otherCount: number;
    estimatedCoverage?: number;
    silencePointsIdentified?: number;
  };
}

export interface AnalyzePlanRequest {
  projectId: string;
  mode?: 'suggest';
  density?: 'minimal' | 'balanced' | 'dynamic';
  project?: any;
  videoTrackItems?: any[];
  transcriptText?: string;
  transcriptSegments?: any[];
}

export interface AnalyzePlanResponse {
  success: boolean;
  plan?: EditPlan;
  error?: string;
}
