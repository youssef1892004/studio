/**
 * Muejam AI Content Director V1 — Production-Ready AI Video Understanding & Content Analysis Engine
 * Includes extensible architecture contracts for multimodal analysis & transactional execution.
 */

export type SupportedLanguage = 'ar' | 'en' | 'mixed';

export type SupportedDialect = 
  | 'egyptian' 
  | 'saudi' 
  | 'gulf' 
  | 'levantine' 
  | 'maghrebi' 
  | 'msa' 
  | 'english' 
  | 'mixed' 
  | 'unknown';

export interface LanguageProfile {
  language: SupportedLanguage;
  dialect: SupportedDialect;
  confidence: number; // 0.0 - 1.0
  evidence?: string[]; // Actual quotes from transcript
  detectedExpressions?: {
    phrase: string;
    dialect: SupportedDialect;
    timestamp?: number;
  }[];
  codeSwitchingDetected?: boolean;
  preservedTechnicalTerms?: string[];
}

export interface TranscriptionCorrection {
  original: string;
  corrected: string;
  reason: string;
  confidence: number;
  type: 'transcription_error' | 'dialect_normalized' | 'technical_term';
}

export interface AudienceProfile {
  targetAudience: string;
  primaryAudience?: string;
  knowledgeLevel: 'beginner' | 'intermediate' | 'advanced' | 'expert' | 'mixed';
  interests?: string[];
  painPoints: string[];
  objections: string[];
  expectedOutcome?: string;
  assumedKnowledge?: string[];
  jargonTolerance?: 'low' | 'moderate' | 'high';
}

export interface ContentProfile {
  niche: string;
  contentType: string;
  platform: 'tiktok' | 'reels' | 'youtube_shorts' | 'youtube_long' | 'linkedin' | 'generic_social';
  format: 'talking_head' | 'tutorial' | 'story' | 'podcast_clip' | 'product_demo' | 'vlog';
  aspectRatio?: '9:16' | '16:9' | '1:1';
  targetDuration?: number;
  goal: string;
}

export interface HookRubric {
  clarity: number;      // 0 - 25
  curiosity: number;    // 0 - 25
  relevance: number;    // 0 - 20
  speedToValue: number; // 0 - 20
  naturalness: number;  // 0 - 10
}

export interface HookProblem {
  type: 
    | 'slow_start' 
    | 'self_introduction' 
    | 'sponsor_interrupt' 
    | 'generic_statement' 
    | 'weak_curiosity' 
    | 'no_pain_point' 
    | 'no_clear_promise';
  timestamp: number;
  evidence: string;
}

export interface HookAlternative {
  type: 'curiosity' | 'pain_point' | 'bold_claim';
  hook: string;
  rationale: string;
}

export interface HookAnalysis {
  score: number; // Sum of rubric (0 - 100)
  startTime: number;
  endTime: number;
  actualHook: string;
  strengths: string[];
  weaknesses: string[];
  problems: HookProblem[];
  whyScoreExists?: string;
  improvedHook: string;
  alternatives: HookAlternative[];
  rationale: string;
  rubric: HookRubric;
  payoffFulfillment?: 'full' | 'partial' | 'unfulfilled';
  payoffFulfillmentNotes?: string;
}

export interface ValueDeliveryMilestone {
  timestamp: number;
  segmentId?: string;
  type: 'setup' | 'problem' | 'promise' | 'context' | 'explanation' | 'insight' | 'evidence' | 'example' | 'statistic' | 'solution' | 'conclusion' | 'payoff' | 'hook';
  score: number;
  importance?: 'critical' | 'high' | 'medium';
  evidence: string;
  reason?: string;
}

export interface ValueDeliveryAnalysis {
  score: number; // 0 - 100
  milestones: ValueDeliveryMilestone[];
  payoffStatus?: 'full' | 'partial' | 'unfulfilled';
  explanation?: string;
}

export type CTAType = 'engagement' | 'comment' | 'follow' | 'share' | 'save' | 'conversion' | 'lead_generation' | 'education' | 'community' | 'trial' | 'none';

export interface CTAAlternative {
  type: 'engagement' | 'value' | 'conversion';
  recommendedCTA: string;
  reason: string;
}

export interface CTAAnalysis {
  currentCTA: string;
  timestamp: number;
  hasCTA: boolean;
  effectiveness: number; // 0 - 100
  recommendedCTA: string;
  reason: string;
  ctaType: CTAType;
  alternatives: CTAAlternative[];
}

export interface RetentionRiskItem {
  startTime: number;
  endTime: number;
  retentionRisk: 'HIGH_RETENTION' | 'MEDIUM_RETENTION' | 'LOW_RETENTION';
  reason: string;
  evidence: string;
  isIntentionalPause?: boolean;
}

export interface PacingAnalysis {
  state: 'TOO_SLOW' | 'BALANCED' | 'FAST' | 'TOO_DENSE';
  wordsPerMinute: number;
  speechDensity: 'low' | 'moderate' | 'high' | 'dense';
  averageSentenceLength: number;
  explanation: string;
  evidence?: string;
}

export interface ComprehensionIssue {
  sourceSegmentId: string;
  timestamp: number;
  issue: string;
  transcriptEvidence: string;
  severity: 'critical' | 'moderate' | 'minor';
  reason: string;
  suggestedImprovement: string;
}

export interface SourceFidelityAudit {
  claimFidelityScore: number; // 0 - 100
  groundedFactsCount: number;
  hallucinatedClaimsCount: number; // Target: 0
  uncertainSegmentsCount: number;
  evidenceCoverage: number; // Target: >= 95%
}

export interface TopThreeFix {
  order: number;
  priority: 'P0' | 'P1' | 'P2' | 'P3' | 'critical' | 'high' | 'medium';
  actionTitle: string;
  timestamp: number;
  reason: string;
  transcriptEvidence?: string;
  expectedImpact?: string;
  impact?: string;
}

export interface WhatToKeepItem {
  timestamp: number;
  title: string;
  evidence: string;
  reason: string;
}

export interface WhatNotToChangeItem {
  element: string;
  category: 'dialect' | 'colloquial_expression' | 'technical_term' | 'intentional_pause' | 'storytelling_rhythm';
  reason: string;
  evidence: string;
}

export interface DirectorScore {
  hook: number;
  clarity: number;
  pacing: number;
  value: number;
  retention: number;
  narrativeContinuity: number;
  cta: number;
  productionReadiness?: number;
  productionQuality?: number;
  overall: number;
  explanations?: {
    [key: string]: string | undefined;
  };
}

export interface VideoHealthScores {
  overall: number;
  hook: number;
  clarity: number;
  pacing: number;
  value: number;
  cta: number;
}

export interface CategorizedAvoidanceItem {
  category?: 'MEMORY_AVOIDED' | 'COGNITIVE_OVERLOAD' | 'SOURCE_FAITHFUL' | 'RHYTHM_PROTECTED' | 'REDUNDANT_LAYER';
  element?: string;
  effect?: string;
  classification?: string;
  reason: string;
  sourceDecisionId?: string;
}

export interface DirectorsVerdict {
  summary: string;
  top3Actions: TopThreeFix[];
  whatToKeepAsIs: string[];
  whatWouldNotChange?: string[];
  expectedOutcome: string;
  whatToAvoid?: string[];
  categorizedAvoidance?: CategorizedAvoidanceItem[];
}

export type MemoryCategory = 
  | 'dialect'
  | 'tone'
  | 'audience'
  | 'pacing'
  | 'hook'
  | 'cta'
  | 'editorial_density'
  | 'project_identity'
  | 'creator_style'
  | 'creator_preference'
  | 'terminology'
  | 'rejected_patterns'
  | 'accepted_patterns'
  | 'explicit_creator_rules';

export type MemorySource = 
  | 'creator_explicit'
  | 'creator_confirmed'
  | 'creator_feedback'
  | 'learned'
  | 'ai_inference';

export interface ProjectAIMemoryItem {
  id: string;
  projectId: string;
  category: MemoryCategory;
  key: string;
  value: any;
  source: MemorySource;
  confidence: number; // 0.0 - 1.0
  evidence?: string[];
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'deprecated' | 'rejected' | 'superseded';
}

export interface ProjectCreativeContext {
  projectId: string;
  projectName: string;
  projectDescription: string;
  creatorProfile: {
    language: SupportedLanguage;
    dialect: SupportedDialect;
    tone: string;
    personality: string;
    speakingStyle: string;
    technicalLevel: string;
  };
  audienceProfile: AudienceProfile;
  contentProfile: ContentProfile;
  editorialPreferences: {
    density: 'minimal' | 'balanced' | 'dynamic';
    preferredVisualStyle: string;
    pacingStyle: string;
  };
  learnedPreferences: string[];
  confirmedPreferences: string[];
  previousDecisions: string[];
  activeMemories: ProjectAIMemoryItem[];
  createdAt: string;
  updatedAt: string;
  version: string;
}

export type CreatorFeedbackAction = 'apply' | 'ignore' | 'reject' | 'modify' | 'keep' | 'undo' | 'edit';

export interface FeedbackEvent {
  projectId: string;
  decisionId: string;
  action: CreatorFeedbackAction;
  originalRecommendation: any;
  modifiedRecommendation?: any;
  timestamp: string;
}

export type SupportedEditorialPrimitive = 
  | 'add_chart' 
  | 'add_broll' 
  | 'add_image' 
  | 'add_text_overlay' 
  | 'add_sfx' 
  | 'add_motion' 
  | 'highlight_text';

export interface EditorialDecision {
  id?: string;
  timestamp: number;
  duration?: number;
  triggerPhrase?: string;
  transcriptEvidence?: string;
  semanticReason?: string;
  actionType?: SupportedEditorialPrimitive;
  priority?: string;
  sourceSegmentId?: string;
  visual?: {
    type: string;
    content?: string;
    placement?: string;
    description?: string;
    position?: string;
    safeArea?: string | boolean;
    data?: any;
  };
  textOverlay?: {
    text: string;
    style?: string;
  };
  audio?: {
    type: string;
    name?: string;
    volume?: number;
    reason?: string;
  };
  confidence?: number;
  outcome?: string;
  decision?: string;
  whatWouldNotAdd?: string;
  cognitiveLoadScore?: 'LOW' | 'OPTIMAL' | 'HIGH' | 'OVERLOADED';
  isExecuted?: boolean;
  expectedImpact?: string;
}

export interface PostEditVerification {
  passed?: boolean;
  status?: 'VERIFIED_SUCCESS' | 'VERIFIED_FAILURE' | 'PASSED' | 'FAILED' | string;
  actionId?: string;
  errorReason?: string;
  timestampValid?: boolean;
  sourceSegmentValid?: boolean;
  noSubtitleCollision?: boolean;
  sfxVolumeWithinBounds?: boolean;
  timelineValid?: boolean;
  materializedLayerId?: string;
  verifiedAt?: string;
  checksPerformed?: {
    layerExists: boolean;
    durationPositive: boolean;
    withinTimelineBounds: boolean;
    noOverlapCollision: boolean;
  };
  error?: string;
}

export interface EditorialActionSnapshot {
  snapshotId: string;
  actionId?: string;
  projectId?: string;
  timestamp?: number;
  previousLayersState?: any[];
  previousTimelineState?: any[];
  affectedLayerIds?: string[];
  affectedSegmentIds?: (string | undefined)[];
  createdAt?: string;
}

export type EditorialOutcomeStatus = 'IMPROVED' | 'UNCHANGED' | 'REGRESSED' | 'UNKNOWN';

export interface EditorialOutcomeRecord {
  decisionId?: string;
  actionId?: string;
  timestamp?: number;
  actionType?: SupportedEditorialPrimitive;
  scoreBefore?: DirectorScore;
  beforeScore?: DirectorScore;
  scoreAfter?: DirectorScore;
  afterScore?: DirectorScore;
  scoreDelta: number;
  outcome?: EditorialOutcomeStatus;
  status?: EditorialOutcomeStatus;
  notes?: string;
  affectedSegments?: (string | undefined)[];
  verifiedAt?: string;
}

export interface VisualSpeechAlignmentDetails {
  state: 'STRONG' | 'PARTIAL' | 'WEAK' | 'CONTRADICTORY' | 'UNKNOWN' | string;
  spokenTopic?: string;
  visibleVisual?: string;
  reason?: string;
  confidence?: number;
}
export type VisualSpeechAlignment = 'STRONG' | 'PARTIAL' | 'WEAK' | 'CONTRADICTORY' | 'UNKNOWN' | VisualSpeechAlignmentDetails;

export interface CognitiveLoadDetails {
  state: 'LOW' | 'OPTIMAL' | 'HIGH' | 'OVERLOADED' | string;
  score?: number;
  simultaneousElementsCount?: number;
  textOverlaysCount?: number;
  activeMotion?: boolean;
  recommendation?: string;
  reason?: string;
}
export type CognitiveLoadScore = 'LOW' | 'OPTIMAL' | 'HIGH' | 'OVERLOADED' | CognitiveLoadDetails;

export interface PacingProfile {
  wpm?: number;
  wordsPerMinute?: number;
  pauseDensity: 'LOW' | 'OPTIMAL' | 'HIGH' | number;
  informationDensity?: 'LOW' | 'BALANCED' | 'HIGH' | 'DENSE' | string;
  visualChangeFrequency?: string | number;
  intentionalPausesCount?: number;
  detectedIntentionalPausesCount?: number;
  deadAirCount?: number;
  detectedDeadAirCount?: number;
}

export interface EditorialConvergenceGuard {
  passCount?: number;
  currentPassCount?: number;
  maxPassesAllowed?: number; // 3
  maxPasses?: number;
  isPlateaued?: boolean;
  status: 'CONTINUE_EDITING' | 'STOP_CONVERGED' | 'STOP_AND_REVIEW';
  reason: string;
}

export interface ContentAuditResult {
  id: string;
  version: number; // V1 = 1.0
  createdAt: string;
  model: string;
  projectId?: string;
  healthScores?: VideoHealthScores;
  directorScore?: DirectorScore;
  overallScore: number;
  confidence: number;
  rewriteRecommended?: boolean;
  estimatedRetention?: number;
  estimatedVirality?: number;
  estimatedDuration?: number;
  languageProfile?: LanguageProfile;
  transcriptionCorrections?: TranscriptionCorrection[];
  audienceProfile?: AudienceProfile;
  viewerComprehension?: any;
  hook?: HookAnalysis;
  valueDelivery?: ValueDeliveryAnalysis;
  cta?: CTAAnalysis;
  pacingAnalysis?: PacingAnalysis;
  retentionRisks?: RetentionRiskItem[];
  comprehensionIssues?: ComprehensionIssue[];
  sourceFidelity?: SourceFidelityAudit;
  whatToKeepAsIs?: WhatToKeepItem[];
  whatWouldNotChange?: WhatNotToChangeItem[];
  directorsVerdict?: DirectorsVerdict;
  timelineOpportunities?: {
    editorialDecisions: EditorialDecision[];
    density: 'minimal' | 'balanced' | 'dynamic';
    noEditCount: number;
    editRecommendedCount: number;
  };
  activeMemoriesUsed?: string[];
  improvedHook?: string;
  improvedCTA?: string;
  visualSpeechAlignment?: VisualSpeechAlignment;
  cognitiveLoad?: CognitiveLoadScore;
  pacingProfile?: PacingProfile;
  convergenceGuard?: EditorialConvergenceGuard;
  viralAnalysis?: ViralPredictionAudit;
  trendAnalysis?: TopicTrendAnalysis;
}

export interface ViralTimelinePoint {
  stage: 'hook' | 'problem' | 'value' | 'climax' | 'cta';
  stageNameAr: string;
  stageNameEn: string;
  timeRange: string;
  score: number; // 0 - 100
  retentionPercent: number; // 0 - 100%
  status: 'safe' | 'warning' | 'critical';
  insight: string;
  advice: string;
}

export interface ViralDropOffRisk {
  time: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  reason: string;
  recommendation: string;
}

export interface TopicTrendAnalysis {
  topicTitle: string;
  trendVolume: 'EXPLODING' | 'STEADY' | 'GROWING' | 'SATURATED';
  trendScore: number; // 0 - 100
  trendingKeywords: string[];
  trendingHashtags: string[];
  viralAngles: {
    title: string;
    description: string;
    engagementBoost: string;
  }[];
  competitiveGaps: string[];
  bestPlatformMatch: 'TikTok' | 'Instagram Reels' | 'YouTube Shorts' | 'YouTube Long';
}

export interface ViralPredictionAudit {
  overallViralScore: number; // 0 - 100%
  tier: 'VIRAL_HIT' | 'STRONG_PERFORMER' | 'MODERATE' | 'HIGH_DROP_OFF';
  tierLabelAr: string;
  hookStrength: number;
  valueRetention: number;
  trendAlignment: number;
  pacingScore: number;
  ctaEfficiency: number;
  curveTrajectory: 'SURGING' | 'PLUMMETING' | 'STEADY_HIGH' | 'LOW_START' | 'ROLLERCOASTER';
  curveSummaryAr: string;
  timelineCurve: ViralTimelinePoint[];
  dropOffRisks: ViralDropOffRisk[];
  trendIntelligence: TopicTrendAnalysis;
  viralBoostActions: {
    action: string;
    potentialScoreGain: number;
    impact: 'HIGH' | 'CRITICAL' | 'MEDIUM';
  }[];
}

export interface EditorialPrecisionMetrics {
  evidenceCoverage: number;       // Target: >= 95%
  hallucinationRate: number;      // Target: 0%
  dialectAccuracy: number;        // Target: >= 95%
  memoryPersistenceRate?: number;  // Target: 100%
  projectIsolationRate?: number;   // Target: 100%
  schemaValidityRate?: number;     // Target: 100%
  overEditingRate?: number;
  segmentLinkageAccuracy?: number;
  noEditUtilizationRate?: number;
}
