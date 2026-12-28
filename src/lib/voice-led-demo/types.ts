import type {
  CropClipAuditIssue,
  DetectedRegionBounds,
  DetectedTextBand,
  MediaCropRect,
} from '@/lib/composition/media-crop';
import type { CanonicalComposition } from '@/lib/composition/types';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { CreativeAspectRatio, CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import type { TimelineItem } from '@/lib/types';
import type { StructuralShotFingerprint } from './region-detector';
import type { ProductProfile, ProductProfileSource } from './products';

export interface VoiceLedDemoTranscriptWord {
  readonly word: string;
  readonly start: number;
  readonly end: number;
  readonly probability?: number;
}

export interface VoiceLedDemoTranscriptSegment {
  readonly id: string;
  readonly text: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly words?: readonly VoiceLedDemoTranscriptWord[];
}

export type DemoShotSourceChoice =
  | 'auto'
  | 'screenshot'
  | 'motion_scene'
  | 'stock_video'
  | 'stock_image'
  | 'drop';

export interface DemoStockCandidateRef {
  readonly id: string;
  readonly mediaType: 'video' | 'image';
  readonly title: string;
  readonly tags: readonly string[];
  readonly previewUrl: string;
  readonly thumbnailUrl: string;
  readonly downloadUrl: string;
  readonly sourcePageUrl: string;
  readonly provider: 'pixabay';
  readonly license: string;
  readonly durationSec?: number;
  readonly width?: number;
  readonly height?: number;
  readonly aspectRatio?: number;
  readonly safetyApproved: boolean;
  readonly safetyReason?: string;
  readonly safetyMethod: 'vision_rubric' | 'tag_policy_filter';
}

export interface VoiceLedDemoSlotOverride {
  readonly sourceChoice?: DemoShotSourceChoice;
  readonly focusRegion?: MediaCropRect;
  readonly cropBlockLabel?: string;
  readonly allowSmallUiText?: boolean;
  readonly stockVideo?: DemoStockCandidateRef;
  readonly stockImage?: DemoStockCandidateRef;
}

export interface VoiceLedDemoUsedStockItem {
  readonly sceneNumber: number;
  readonly sentenceText: string;
  readonly role: 'opener' | 'demo' | 'accent' | 'end_card';
  readonly candidate: DemoStockCandidateRef;
  readonly appliedDurationSec: number;
  readonly clipMode: 'looped_under_6s' | 'trimmed_under_6s' | 'still_image_cover';
}

export interface VoiceLedDemoSfxCue {
  readonly id: string;
  readonly cueType: 'transition_whoosh' | 'transition_click' | 'cta_accent';
  readonly startSec: number;
  readonly durationSec: number;
  readonly volume: number;
  readonly name: string;
  readonly sourceLabel: string;
  readonly license: string;
}

export interface VoiceLedDemoShotInput {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string;
  readonly mediaType?: 'image' | 'video';
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
  readonly focusRegion?: MediaCropRect;
  readonly hasExplicitFocusCrop?: boolean;
  readonly hasManualFocusCrop?: boolean;
  readonly snapToDetectedBounds?: boolean;
  readonly paddingPercentX?: number;
  readonly paddingPercentY?: number;
  readonly detectedRegions?: readonly DetectedRegionBounds[];
  readonly detectedTextBands?: readonly DetectedTextBand[];
  readonly supportsColumnSplit?: boolean;
  readonly structuralFingerprint?: StructuralShotFingerprint;
  readonly presentationMode?: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
  readonly enforceUiTextFloor?: boolean;
  readonly allowSmallUiText?: boolean;
  readonly regionSource?: 'vision' | 'deterministic';
  readonly visionReason?: string;
  readonly visionModel?: string;
  readonly cameraMove?: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
  readonly headline?: string;
  readonly highlightWords?: string[];
  readonly backgroundColor?: string;
  readonly backdropColor?: string;
  readonly backdropAccentColor?: string;
  readonly backdropSecondaryColor?: string;
  readonly paletteSource?: string;
  readonly cropBlockLabel?: string;
  readonly assignedRole?: 'opener' | 'demo' | 'accent' | 'end_card';
  readonly sourceChoice?: DemoShotSourceChoice;
  readonly sourceOrigin?: 'screenshot' | 'motion_scene' | 'stock_video' | 'stock_image' | 'end_card' | 'drop';
  readonly motionScenePalette?: {
    readonly background: string;
    readonly surface: string;
    readonly primary: string;
    readonly secondary: string;
    readonly accent: string;
    readonly textPrimary: string;
  };
  readonly licenseLabel?: string;
  readonly stockCandidate?: DemoStockCandidateRef;
  readonly detectedRole?: string;
  readonly canonicalRole?: string;
  readonly isLogoCandidate?: boolean;
  readonly isEndCardAsset?: boolean;
  readonly isTallBlockSplit?: boolean;
  readonly parentShotId?: string;
}

export interface VoiceLedDemoDroppedDuplicate {
  readonly droppedShotId: string;
  readonly droppedShotName: string;
  readonly matchedShotId: string;
  readonly matchedShotName: string;
  readonly similarity: number;
  readonly reason: string;
}

export interface VoiceLedDemoDroppedUnreadable {
  readonly droppedShotId: string;
  readonly droppedShotName: string;
  readonly measuredUiPx: number;
  readonly minRequiredPx: number;
  readonly regionSource: 'vision' | 'deterministic';
  readonly reason: string;
}

export interface VoiceLedDemoShotMetric {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly shotId: string;
  readonly shotName: string;
  readonly role?: 'opener' | 'demo' | 'accent' | 'end_card';
  readonly sourceType: 'screenshot' | 'motion_scene' | 'stock_video' | 'stock_image' | 'end_card' | 'dropped';
  readonly sourceLabel: string;
  readonly license: string;
  readonly stockPageUrl?: string;
  readonly cropBlockLabel: string;
  readonly regionSource: 'vision' | 'deterministic' | 'pixabay_stock' | 'motion_procedural';
  readonly presentationMode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
  readonly startSec: number;
  readonly endSec: number;
  readonly durationSec?: number;
  readonly wordCount?: number;
  readonly timingSource?: string;
  readonly renderedScreenshotWidthPx: number;
  readonly renderedScreenshotHeightPx: number;
  readonly primaryCanvasTextPx: number;
  readonly primaryUiTextPx: number;
  readonly primaryMeasuredPx: number;
  readonly minRequiredPx: number;
  readonly overrideApplied: boolean;
  readonly status: 'passed' | 'dropped';
  readonly statusReason?: string;
  readonly captionText: string;
  readonly cropRect?: MediaCropRect;
  readonly horizontalPaddingLeftPct?: number;
  readonly horizontalPaddingRightPct?: number;
  readonly cropEdgeCheckPassed?: boolean;
  readonly elementLayerCount?: number;
  readonly animatedPropertyCount?: number;
  readonly layoutArchetype?: string;
  readonly backgroundTreatment?: string;
  readonly entrancePreset?: string;
  readonly emphasisPreset?: string;
  readonly ambientPreset?: string;
  readonly paletteSource?: string;
  readonly palettePrimary?: string;
  readonly paletteBackground?: string;
  readonly paletteSecondary?: string;
  readonly productName?: string;
  readonly productSource?: ProductProfileSource;
  readonly badgeCount?: number;
  readonly hasCaptionOverlay?: boolean;
}

export interface VoiceLedDemoInput {
  readonly title?: string;
  readonly briefText?: string;
  readonly aspectRatio: Extract<CreativeAspectRatio, '9:16' | '16:9' | '1:1'>;
  readonly audioUrl: string;
  readonly audioDurationSec: number;
  readonly targetDurationSec?: number;
  readonly timingSource?: string;
  readonly productProfile?: ProductProfile;
  readonly scriptText?: string;
  readonly transcriptSegments?: readonly VoiceLedDemoTranscriptSegment[];
  readonly allowStockFill?: boolean;
  readonly explicitFootageRequested?: boolean;
  readonly slotOverrides?: Record<number, VoiceLedDemoSlotOverride>;
  readonly stockPoolBySegment?: Record<
    number,
    {
      readonly video?: DemoStockCandidateRef;
      readonly image?: DemoStockCandidateRef;
    }
  >;
  readonly sfxAudioUrl?: string;
  readonly sfxName?: string;
  readonly sfxClickAudioUrl?: string;
  readonly sfxAccentAudioUrl?: string;
  readonly sfxLevel?: number;
  readonly sfxMuted?: boolean;
  readonly shots: readonly VoiceLedDemoShotInput[];
}

export type VoiceLedDemoValidationCode =
  | CropClipAuditIssue['code']
  | 'duration_mismatch'
  | 'scene_too_short'
  | 'layout_repeat';

export interface VoiceLedDemoPreExportIssue {
  readonly shotId: string;
  readonly shotIndex: number;
  readonly sceneId: string;
  readonly issue: Omit<CropClipAuditIssue, 'code'> & { readonly code: VoiceLedDemoValidationCode };
}

export interface VoiceLedDemoPreExportAudit {
  readonly passed: boolean;
  readonly errors: VoiceLedDemoPreExportIssue[];
  readonly warnings: VoiceLedDemoPreExportIssue[];
}

export interface VoiceLedDemoBuildResult {
  readonly segments: VoiceLedDemoTranscriptSegment[];
  readonly effectiveShots: VoiceLedDemoShotInput[];
  readonly droppedDuplicates: VoiceLedDemoDroppedDuplicate[];
  readonly droppedUnreadable: VoiceLedDemoDroppedUnreadable[];
  readonly usedStockItems: VoiceLedDemoUsedStockItem[];
  readonly sfxCues: VoiceLedDemoSfxCue[];
  readonly shotMetrics: VoiceLedDemoShotMetric[];
  readonly plan: CreativeProductionPlan;
  readonly compiledProject: CompiledCreativeProject;
  readonly timelineItems: TimelineItem[];
  readonly canonicalComposition: CanonicalComposition;
  readonly masterDocument: MotionGraphicsDocument;
  readonly preExportAudit: VoiceLedDemoPreExportAudit;
}
