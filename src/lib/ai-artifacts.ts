export type ArtifactType = 
  | 'transcript' 
  | 'audit' 
  | 'rewrite' 
  | 'voice' 
  | 'scene'
  | 'thumbnail'
  | 'title'
  | 'caption'
  | 'hook'
  | 'cta'
  | 'contentAnalysis'
  | 'creativeBrief'
  | 'contentStrategy'
  | 'creativeStrategy'
  | 'visualLanguage'
  | 'motionPlan'
  | 'directorReview'
  | 'motionAssets'
  | 'timelinePlan';

export type ArtifactStatus = 'processing' | 'completed' | 'failed' | 'rejected' | 'approved' | 'draft';

export interface ArtifactEdge {
  targetId: string;
  relationship: 'generated_from' | 'approved_by' | 'rejected_by' | 'depends_on';
  createdAt: string;
  createdBy: 'user' | 'ai';
  reason?: string;
  graphVersion?: string;
}

export interface AIArtifact<T = unknown> {
  id: string;
  type: ArtifactType;
  version: number;
  status: ArtifactStatus;
  createdAt: string;
  updatedAt: string;
  source: string;
  model: string;
  parentId?: string; // Legacy fallback
  derivedFrom?: string; // Explicit lineage: ID of the primary artifact this came from
  createdBy: 'user' | 'ai';
  dependsOn?: string[]; // IDs of other artifacts required for this one
  edges?: ArtifactEdge[]; // New Graph Relationships
  
  // New architecture telemetry metadata
  createdFromPlanner?: string;
  plannerVersion?: string;
  promptVersion?: string;
  schemaVersion?: string;
  contextVersion?: string;
  fingerprint?: string;

  metadata: T;
}

export interface CurrentSelections {
  transcriptId?: string;
  auditId?: string;
  rewriteId?: string;
  voiceId?: string;
  sceneId?: string;
  contentAnalysisId?: string;
  creativeBriefId?: string;
  contentStrategyId?: string;
  creativeStrategyId?: string;
  visualLanguageId?: string;
  motionPlanId?: string;
  directorReviewId?: string;
  motionAssetsId?: string;
  timelinePlanId?: string;
  exportPreset?: string;
  themeId?: string;
  language?: string;
}

export interface CurrentWorkflow {
  stage: string;
  operationId: string;
  state: 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED' | 'BLOCKED';
}

export interface AIUsageEvent {
  id: string;
  requestId?: string;
  provider: string; // e.g. 'DeepSeek', 'ElevenLabs'
  model: string;
  feature: string; // e.g. 'audit', 'rewrite'
  tokens?: number;
  estimatedCost?: number;
  latency?: number;
  success: boolean;
  errorMessage?: string;
  createdAt: string;
}
