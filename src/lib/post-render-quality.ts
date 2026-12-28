import type { CreativePlanContract, CreativePlanSceneInstruction } from '@/lib/creative-plan-contract';
import type { TimelineItem } from '@/lib/types';
import { detectLeakedMetadataCopy } from '@/lib/creative-brain/compiler/copy-sanitizer';
import {
  resolvePacingProfile,
  type PacingAllocationConfig,
} from '@/lib/creative-brain/pacing-engine';

export type PostRenderFindingCategory =
  | 'black_frame'
  | 'visual_mismatch'
  | 'metadata_leak'
  | 'text_clipping'
  | 'logo_issue'
  | 'repetitive_visuals'
  | 'static_scene'
  | 'transition_defect'
  | 'audio_alignment'
  | 'trailing_silence'
  | 'ending_duration'
  | 'technical_duration'
  | 'creative_suggestion';

export type PostRenderRepairAction =
  | 'reduce_text_size'
  | 'boost_opening_opacity'
  | 'trim_ending_card';

export interface PostRenderAudioSummary {
  hasAudioStream: boolean;
  durationSec: number;
  audioEndSec: number;
  trailingSilenceSec: number;
  rms?: number;
  rmsDbFs?: number | null;
  peak?: number;
  integratedLufs?: number | null;
  truePeakDbTp?: number | null;
}

export interface PostRenderFrameEvidence {
  frameId: string;
  timestampSec: number;
  timestampBasis?: 'browser_current_time_after_seek' | 'ffmpeg_extracted';
  sha256?: string;
  blackPixelRatio?: number;
  sampleRole?:
    | 'opening'
    | 'midpoint'
    | 'transition_before'
    | 'transition_after'
    | 'static_start'
    | 'static_end'
    | 'closing';
  width?: number;
  height?: number;
  pairId?: string;
  meanLuma?: number;
}

export interface PostRenderFinding {
  findingId: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category: PostRenderFindingCategory;
  explanation: string;
  confidence: number;
  timestampSec: number;
  endTimestampSec?: number;
  sceneId: string | null;
  timelineItemIds: string[];
  contractReferences: string[];
  frameEvidence: PostRenderFrameEvidence[];
  observedDefect: boolean;
  unresolved: boolean;
  requiresApproval: boolean;
  recommendedCorrection?: PostRenderRepairAction;
  repairItemIds?: string[];
  suggestedTargetDurationSec?: number;
}

export interface PostRenderReviewResult {
  status: 'reviewed' | 'partial' | 'unavailable';
  reason?: string;
  visionExecuted: boolean;
  findings: PostRenderFinding[];
  repairProposals: PostRenderRepairProposal[];
  omittedSceneIds: string[];
  attempts: number;
  maxAttempts: number;
  audioSummary?: PostRenderAudioSummary | null;
}

export interface PostRenderRepairItemChange {
  itemId: string;
  action?: PostRenderRepairAction;
  fromFontSize: number;
  toFontSize: number;
  elementIds?: string[];
  fromDurationSec?: number;
  toDurationSec?: number;
  targetOpacity?: number;
}

export interface PostRenderRepairProposal {
  findingId: string;
  sceneId: string;
  action?: PostRenderRepairAction;
  itemChanges: PostRenderRepairItemChange[];
}

export const MAX_POST_RENDER_REPAIR_ATTEMPTS = 2;

export interface AtomicRepairAttemptResult {
  status: 'committed' | 'rolled_back' | 'rejected_cap' | 'rejected_invalid';
  activeTimeline: TimelineItem[];
  activeBlob: Blob;
  attempts: number;
  triedFindingIds: string[];
  reason?: string;
}

export function countSeverePostRenderFindings(findings: readonly PostRenderFinding[]): number {
  return findings.filter(
    (f) => f.observedDefect && (f.severity === 'critical' || f.severity === 'high')
  ).length;
}

/**
 * Pure atomic snapshot & rollback transaction for post-render timeline repair + re-export.
 * Guarantees that if repair application, re-export, or post-repair quality degrades,
 * the pre-repair timeline snapshot is restored and `lastValidBlob` is preserved untouched.
 */
export async function executeAtomicRepairAttempt(params: {
  currentTimeline: TimelineItem[];
  lastValidBlob: Blob;
  proposal: PostRenderRepairProposal;
  attempts: number;
  triedFindingIds: string[];
  baselineSevereCount?: number;
  maxAttempts?: number;
  applyRepair?: (items: TimelineItem[], proposal: PostRenderRepairProposal) => TimelineItem[] | null;
  runReExport: (nextTimeline: TimelineItem[]) => Promise<{ blob: Blob; severeCount?: number }>;
  onCommitTimeline?: (items: TimelineItem[]) => void;
  onRollbackTimeline?: (snapshot: TimelineItem[]) => void;
}): Promise<AtomicRepairAttemptResult> {
  const maxAttempts = Math.max(0, Math.min(2, params.maxAttempts ?? MAX_POST_RENDER_REPAIR_ATTEMPTS));
  if (params.attempts >= maxAttempts) {
    return {
      status: 'rejected_cap',
      activeTimeline: params.currentTimeline,
      activeBlob: params.lastValidBlob,
      attempts: params.attempts,
      triedFindingIds: params.triedFindingIds,
      reason: `Maximum repair attempts (${maxAttempts}) reached.`,
    };
  }
  if (params.triedFindingIds.includes(params.proposal.findingId)) {
    return {
      status: 'rejected_cap',
      activeTimeline: params.currentTimeline,
      activeBlob: params.lastValidBlob,
      attempts: params.attempts,
      triedFindingIds: params.triedFindingIds,
      reason: `Finding ${params.proposal.findingId} was already attempted.`,
    };
  }

  const preRepairSnapshot = structuredClone(params.currentTimeline);
  const applyFn = params.applyRepair || applyApprovedTextRepair;
  const repairedTimeline = applyFn(structuredClone(preRepairSnapshot), params.proposal);
  const nextTriedIds = [...params.triedFindingIds, params.proposal.findingId];
  const nextAttempts = params.attempts + 1;

  if (!repairedTimeline) {
    return {
      status: 'rejected_invalid',
      activeTimeline: preRepairSnapshot,
      activeBlob: params.lastValidBlob,
      attempts: params.attempts,
      triedFindingIds: nextTriedIds,
      reason: 'Repair patch could not be safely applied to the current timeline.',
    };
  }

  params.onCommitTimeline?.(repairedTimeline);

  try {
    const reExported = await params.runReExport(repairedTimeline);
    const degraded =
      typeof params.baselineSevereCount === 'number' &&
      typeof reExported.severeCount === 'number' &&
      reExported.severeCount > params.baselineSevereCount;

    if (!reExported?.blob || reExported.blob.size === 0 || degraded) {
      params.onRollbackTimeline?.(preRepairSnapshot);
      return {
        status: 'rolled_back',
        activeTimeline: preRepairSnapshot,
        activeBlob: params.lastValidBlob,
        attempts: nextAttempts,
        triedFindingIds: nextTriedIds,
        reason: degraded
          ? `Repaired export degraded (${reExported.severeCount} > ${params.baselineSevereCount} severe defects); rolled back atomically.`
          : 'Repaired export produced an empty output; rolled back atomically.',
      };
    }

    return {
      status: 'committed',
      activeTimeline: repairedTimeline,
      activeBlob: reExported.blob,
      attempts: nextAttempts,
      triedFindingIds: nextTriedIds,
    };
  } catch (err: any) {
    params.onRollbackTimeline?.(preRepairSnapshot);
    return {
      status: 'rolled_back',
      activeTimeline: preRepairSnapshot,
      activeBlob: params.lastValidBlob,
      attempts: nextAttempts,
      triedFindingIds: nextTriedIds,
      reason: err?.message || 'Re-export failed during repair; rolled back atomically.',
    };
  }
}

export function getMappedSceneAtTime(
  contract: CreativePlanContract | undefined,
  timestampSec: number
): CreativePlanSceneInstruction | null {
  if (!contract) return null;
  const matches = contract.scenes.filter((scene) =>
    scene.timelineMapping?.items.some(
      (item) => timestampSec >= item.startSec && timestampSec <= item.startSec + item.durationSec
    )
  );
  return matches.length === 1 ? matches[0] : null;
}

export function stablePostRenderFindingId(input: {
  category: PostRenderFindingCategory;
  sceneId?: string | null;
  timestampSec: number;
  evidenceId: string;
  explanation: string;
}): string {
  const normalized = `${input.category}|${input.sceneId || 'unresolved'}|${input.timestampSec.toFixed(2)}|${input.explanation.trim().toLowerCase()}`;
  const seeds = [2166136261, 2246822519, 3266489917, 668265263];
  const hashes = seeds.map((seed, index) => {
    let hash = seed;
    for (let i = index; i < normalized.length; i++) {
      hash = Math.imul(hash ^ normalized.charCodeAt(i), 16777619 + index * 2);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  });
  return `prf_${hashes.join('')}`;
}

export function localizePostRenderFinding(params: {
  category: PostRenderFindingCategory;
  severity: PostRenderFinding['severity'];
  explanation: string;
  confidence: number;
  sample: PostRenderFrameEvidence;
  extraEvidence?: PostRenderFrameEvidence[];
  endTimestampSec?: number;
  contract?: CreativePlanContract;
  sceneId?: string | null;
  observedDefect: boolean;
  recommendedCorrection?: PostRenderRepairAction;
  suggestedTargetDurationSec?: number;
}): PostRenderFinding {
  const contractScene =
    params.sceneId !== undefined
      ? params.sceneId
        ? params.contract?.scenes.find((scene) => scene.sceneId === params.sceneId) || null
        : null
      : getMappedSceneAtTime(params.contract, params.sample.timestampSec);
  const mapping = contractScene?.timelineMapping;
  const timelineItemIds = mapping?.items.map((item) => item.timelineItemId) || [];
  const unresolved = !contractScene || !mapping || timelineItemIds.length === 0;
  const evidenceList = [params.sample, ...(params.extraEvidence || [])];
  const finding: PostRenderFinding = {
    findingId: stablePostRenderFindingId({
      category: params.category,
      sceneId: contractScene?.sceneId,
      timestampSec: params.sample.timestampSec,
      evidenceId: params.sample.sha256 || params.sample.frameId,
      explanation: params.explanation,
    }),
    severity: params.severity,
    category: params.category,
    explanation: params.explanation,
    confidence: Math.max(0, Math.min(1, params.confidence)),
    timestampSec: params.sample.timestampSec,
    ...(typeof params.endTimestampSec === 'number'
      ? { endTimestampSec: params.endTimestampSec }
      : {}),
    sceneId: contractScene?.sceneId || null,
    timelineItemIds,
    contractReferences: contractScene
      ? [contractScene.sceneId, contractScene.narrativeBeatId, ...contractScene.assetDecisionIds]
      : [],
    frameEvidence: evidenceList,
    observedDefect: params.observedDefect,
    unresolved,
    requiresApproval: true,
    ...(typeof params.suggestedTargetDurationSec === 'number'
      ? { suggestedTargetDurationSec: params.suggestedTargetDurationSec }
      : {}),
  };

  if (params.recommendedCorrection) {
    finding.recommendedCorrection = params.recommendedCorrection;
  } else if (!unresolved && params.observedDefect) {
    if (params.category === 'text_clipping') {
      finding.recommendedCorrection = 'reduce_text_size';
    } else if (params.category === 'black_frame' && params.sample.timestampSec <= 0.15) {
      finding.recommendedCorrection = 'boost_opening_opacity';
    } else if (params.category === 'ending_duration') {
      finding.recommendedCorrection = 'trim_ending_card';
    }
  }

  return finding;
}

function getSceneTextElements(item: TimelineItem): Array<{ id: string; fontSize: number }> {
  const els = item.motionGraphics?.elements;
  if (!Array.isArray(els)) return [];
  return els
    .filter(
      (el) =>
        (el.type === 'text' || el.type === 'badge') &&
        Boolean((el.text || el.content || '').trim())
    )
    .map((el) => ({
      id: el.id,
      fontSize:
        Number.isFinite(Number(el.fontSize)) && Number(el.fontSize) > 0
          ? Number(el.fontSize)
          : 48,
    }));
}

export function buildApprovedTextRepairProposal(
  finding: PostRenderFinding,
  items: TimelineItem[],
  options?: { targetEndingDurationSec?: number }
): PostRenderRepairProposal | null {
  if (
    !finding.observedDefect ||
    finding.unresolved ||
    !finding.sceneId ||
    !finding.recommendedCorrection ||
    !finding.timelineItemIds.length
  ) {
    return null;
  }

  const action = finding.recommendedCorrection;
  const mappedIds = new Set(finding.timelineItemIds);
  const mappedUnlocked = items.filter((item) => mappedIds.has(item.id) && !item.locked);
  if (!mappedUnlocked.length) return null;

  if (action === 'reduce_text_size' && finding.category === 'text_clipping') {
    const itemChanges: PostRenderRepairItemChange[] = [];

    for (const item of mappedUnlocked) {
      if (item.type === 'text' || item.type === 'subtitle') {
        const rawSize = Number(item.textStyle?.fontSize);
        const fromFontSize = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 48;
        const toFontSize = Math.max(10, Math.round(fromFontSize * 0.9));
        if (toFontSize < fromFontSize) {
          itemChanges.push({
            itemId: item.id,
            action: 'reduce_text_size',
            fromFontSize,
            toFontSize,
          });
        }
      } else if (item.type === 'scene' && item.motionGraphics?.elements?.length) {
        const sceneTextEls = getSceneTextElements(item);
        if (sceneTextEls.length > 0) {
          const fromFontSize = Math.max(...sceneTextEls.map((el) => el.fontSize));
          const toFontSize = Math.max(12, Math.round(fromFontSize * 0.9));
          if (toFontSize < fromFontSize) {
            itemChanges.push({
              itemId: item.id,
              action: 'reduce_text_size',
              fromFontSize,
              toFontSize,
              elementIds: sceneTextEls.map((el) => el.id),
            });
          }
        }
      }
    }

    if (!itemChanges.length) return null;
    return {
      findingId: finding.findingId,
      sceneId: finding.sceneId,
      action: 'reduce_text_size',
      itemChanges,
    };
  }

  if (action === 'boost_opening_opacity' && finding.category === 'black_frame') {
    const visualItems = mappedUnlocked.filter(
      (item) => item.type === 'scene' || item.type === 'video' || item.type === 'image'
    );
    if (!visualItems.length) return null;
    return {
      findingId: finding.findingId,
      sceneId: finding.sceneId,
      action: 'boost_opening_opacity',
      itemChanges: visualItems.map((item) => ({
        itemId: item.id,
        action: 'boost_opening_opacity',
        fromFontSize: 0,
        toFontSize: 0,
        targetOpacity: 1,
      })),
    };
  }

  if (action === 'trim_ending_card' && finding.category === 'ending_duration') {
    const visualItems = mappedUnlocked.filter(
      (item) =>
        item.type === 'scene' ||
        item.type === 'video' ||
        item.type === 'image' ||
        item.type === 'text'
    );
    if (!visualItems.length) return null;
    const itemChanges: PostRenderRepairItemChange[] = [];
    for (const item of visualItems) {
      const fromDurationSec = Number(item.duration) || 0;
      const desiredCap =
        options?.targetEndingDurationSec ??
        finding.suggestedTargetDurationSec ??
        Math.max(1.8, Number((fromDurationSec * 0.72).toFixed(2)));
      const toDurationSec = Number(Math.max(1.5, Math.min(fromDurationSec - 0.25, desiredCap)).toFixed(2));
      if (fromDurationSec > 1.8 && toDurationSec < fromDurationSec) {
        itemChanges.push({
          itemId: item.id,
          action: 'trim_ending_card',
          fromFontSize: 0,
          toFontSize: 0,
          fromDurationSec,
          toDurationSec,
        });
      }
    }
    if (!itemChanges.length) return null;
    return {
      findingId: finding.findingId,
      sceneId: finding.sceneId,
      action: 'trim_ending_card',
      itemChanges,
    };
  }

  return null;
}

function applySceneTextSizeReduction(
  item: TimelineItem,
  change: PostRenderRepairItemChange
): TimelineItem | null {
  if (!item.motionGraphics?.elements?.length) return null;
  const sceneTextEls = getSceneTextElements(item);
  if (!sceneTextEls.length) return null;
  const currentMax = Math.max(...sceneTextEls.map((el) => el.fontSize));
  if (currentMax !== change.fromFontSize || change.toFontSize >= change.fromFontSize) {
    return null;
  }
  const scaleFactor = change.toFontSize / Math.max(1, change.fromFontSize);
  const allowedElementIds = change.elementIds?.length ? new Set(change.elementIds) : null;

  const resizeElements = (elements: any[]) =>
    elements.map((el) => {
      const isTextLike = el.type === 'text' || el.type === 'badge';
      if (!isTextLike) return el;
      if (allowedElementIds && !allowedElementIds.has(el.id)) return el;
      const prev = Number.isFinite(Number(el.fontSize)) && Number(el.fontSize) > 0 ? Number(el.fontSize) : 48;
      const nextSize = Math.max(12, Math.round(prev * scaleFactor));
      return { ...el, fontSize: nextSize };
    });

  const nextDoc = {
    ...item.motionGraphics,
    elements: resizeElements(item.motionGraphics.elements),
    baseline: item.motionGraphics.baseline
      ? {
          ...item.motionGraphics.baseline,
          elements: resizeElements(item.motionGraphics.baseline.elements || []),
        }
      : undefined,
    metadata: {
      ...(item.motionGraphics.metadata || {}),
      ...(item.motionGraphics.metadata?.executableTypography
        ? {
            executableTypography: {
              ...item.motionGraphics.metadata.executableTypography,
            },
          }
        : {}),
    },
  };

  return {
    ...item,
    motionGraphics: nextDoc,
  };
}

function applySceneOpeningOpacityBoost(
  item: TimelineItem,
  targetOpacity: number
): TimelineItem {
  const safeOp = Math.max(0.9, Math.min(1, targetOpacity));
  if (item.type !== 'scene' || !item.motionGraphics?.elements?.length) {
    return { ...item, opacity: safeOp };
  }

  const boostElements = (elements: any[]) =>
    elements.map((el) => {
      const start = typeof el.startTime === 'number' ? el.startTime : 0;
      const isOpeningVisual =
        start <= 0.55 ||
        el.zIndex === 0 ||
        el.zIndex === 1 ||
        el.type === 'video' ||
        el.type === 'image' ||
        String(el.id || '').includes('headline_') ||
        String(el.id || '').includes('backdrop_') ||
        String(el.id || '').includes('broll_');
      if (!isOpeningVisual) return el;
      const nextEl = {
        ...el,
        startTime: start <= 0.55 ? 0 : start,
        opacity: Math.max(safeOp, Number(el.opacity ?? 1)),
      };
      if (nextEl.animation?.entrance) {
        nextEl.animation = {
          ...nextEl.animation,
          entrance: {
            ...nextEl.animation.entrance,
            initialOpacity: 1,
          },
        };
      }
      return nextEl;
    });

  return {
    ...item,
    opacity: safeOp,
    motionGraphics: {
      ...item.motionGraphics,
      elements: boostElements(item.motionGraphics.elements),
      baseline: item.motionGraphics.baseline
        ? {
            ...item.motionGraphics.baseline,
            elements: boostElements(item.motionGraphics.baseline.elements || []),
          }
        : undefined,
    },
  };
}

function applyEndingCardTrim(
  item: TimelineItem,
  change: PostRenderRepairItemChange
): TimelineItem | null {
  const targetDur = Number(change.toDurationSec);
  if (!Number.isFinite(targetDur) || targetDur < 1.2 || targetDur >= (Number(item.duration) || 0)) {
    return null;
  }
  const roundedDur = Number(targetDur.toFixed(3));
  const nextItem: TimelineItem = {
    ...item,
    duration: roundedDur,
    ...(typeof item.trimEnd === 'number'
      ? { trimEnd: Number(((item.trimStart || 0) + roundedDur).toFixed(3)) }
      : {}),
  };

  if (item.type === 'scene' && item.motionGraphics) {
    const clampElements = (elements: any[]) =>
      elements.map((el) => {
        const s = Math.min(Math.max(0, Number(el.startTime) || 0), Math.max(0, roundedDur - 0.3));
        const d = Math.max(0.3, Math.min(Number(el.duration) || roundedDur, roundedDur - s));
        return {
          ...el,
          startTime: Number(s.toFixed(3)),
          duration: Number(d.toFixed(3)),
        };
      });

    nextItem.sourceDuration = roundedDur;
    nextItem.motionGraphics = {
      ...item.motionGraphics,
      duration: roundedDur,
      elements: clampElements(item.motionGraphics.elements || []),
      baseline: item.motionGraphics.baseline
        ? {
            ...item.motionGraphics.baseline,
            duration: roundedDur,
            elements: clampElements(item.motionGraphics.baseline.elements || []),
          }
        : undefined,
    };
  }

  return nextItem;
}

export function applyApprovedTextRepair(
  items: TimelineItem[],
  proposal: PostRenderRepairProposal
): TimelineItem[] | null {
  const changes = new Map(proposal.itemChanges.map((change) => [change.itemId, change]));
  if (!changes.size || changes.size !== proposal.itemChanges.length) return null;
  let applied = 0;
  const next = items.map((item) => {
    const change = changes.get(item.id);
    if (!change || item.locked) return item;

    const action: PostRenderRepairAction =
      change.action || proposal.action || 'reduce_text_size';

    if (action === 'boost_opening_opacity') {
      if (item.type !== 'scene' && item.type !== 'video' && item.type !== 'image') return item;
      applied++;
      return applySceneOpeningOpacityBoost(item, change.targetOpacity ?? 1);
    }

    if (action === 'trim_ending_card') {
      if (
        item.type !== 'scene' &&
        item.type !== 'video' &&
        item.type !== 'image' &&
        item.type !== 'text'
      ) {
        return item;
      }
      const trimmed = applyEndingCardTrim(item, change);
      if (!trimmed) return item;
      applied++;
      return trimmed;
    }

    // Default: 'reduce_text_size' on text, subtitle, OR scene MotionGraphicsDocument
    if (item.type === 'text' || item.type === 'subtitle') {
      const current = Number(item.textStyle?.fontSize);
      const currentSize = Number.isFinite(current) && current > 0 ? current : 48;
      if (currentSize !== change.fromFontSize || change.toFontSize >= change.fromFontSize) {
        return item;
      }
      applied++;
      return {
        ...item,
        textStyle: { ...(item.textStyle || {}), fontSize: change.toFontSize },
      };
    }

    if (item.type === 'scene' && item.motionGraphics?.elements?.length) {
      const updatedScene = applySceneTextSizeReduction(item, change);
      if (!updatedScene) return item;
      applied++;
      return updatedScene;
    }

    return item;
  });
  return applied === changes.size ? next : null;
}

export function buildDeterministicBlackFrameFinding(
  sample: PostRenderFrameEvidence,
  contract?: CreativePlanContract
): PostRenderFinding | null {
  const ratio = sample.blackPixelRatio ?? 0;
  const isOpening = sample.sampleRole === 'opening' || sample.timestampSec <= 0.15;
  const threshold = isOpening ? 0.95 : 0.998;
  if (ratio < threshold) return null;
  return localizePostRenderFinding({
    category: 'black_frame',
    severity: 'critical',
    explanation: isOpening
      ? `Opening frame at ${sample.timestampSec.toFixed(2)}s is ${Math.round(ratio * 100)}% near-black pixels (empty opening hook).`
      : `Rendered frame is ${Math.round(ratio * 100)}% near-black pixels.`,
    confidence: 1,
    sample,
    contract,
    observedDefect: true,
    recommendedCorrection: isOpening ? 'boost_opening_opacity' : undefined,
  });
}

export function buildDeterministicStaticSceneFinding(params: {
  startSample: PostRenderFrameEvidence;
  endSample: PostRenderFrameEvidence;
  sceneId: string | null;
  sceneDurationSec: number;
  allowStaticHold?: boolean;
  contract?: CreativePlanContract;
}): PostRenderFinding | null {
  if (params.allowStaticHold || params.sceneDurationSec <= 3.5) return null;
  const sameHash = Boolean(
    params.startSample.sha256 &&
      params.endSample.sha256 &&
      params.startSample.sha256 === params.endSample.sha256
  );
  const lumaDiff =
    typeof params.startSample.meanLuma === 'number' &&
    typeof params.endSample.meanLuma === 'number'
      ? Math.abs(params.startSample.meanLuma - params.endSample.meanLuma)
      : null;
  const nearIdentical = sameHash || (lumaDiff !== null && lumaDiff < 0.004 && !params.startSample.sha256);
  if (!nearIdentical) return null;

  return localizePostRenderFinding({
    category: 'static_scene',
    severity: 'medium',
    explanation: `Scene remains visually static across ${params.sceneDurationSec.toFixed(2)}s (${params.startSample.timestampSec.toFixed(2)}s -> ${params.endSample.timestampSec.toFixed(2)}s frames are identical).`,
    confidence: sameHash ? 0.98 : 0.78,
    sample: params.startSample,
    extraEvidence: [params.endSample],
    endTimestampSec: params.endSample.timestampSec,
    contract: params.contract,
    sceneId: params.sceneId,
    observedDefect: true,
  });
}

export function buildDeterministicTransitionDefectFinding(params: {
  beforeSample: PostRenderFrameEvidence;
  afterSample: PostRenderFrameEvidence;
  fromSceneId: string | null;
  toSceneId: string | null;
  contract?: CreativePlanContract;
}): PostRenderFinding | null {
  const beforeBlack = params.beforeSample.blackPixelRatio ?? 0;
  const afterBlack = params.afterSample.blackPixelRatio ?? 0;
  const dipToBlack = beforeBlack >= 0.95 || afterBlack >= 0.95;
  const frozenAcrossCut = Boolean(
    params.fromSceneId &&
      params.toSceneId &&
      params.fromSceneId !== params.toSceneId &&
      params.beforeSample.sha256 &&
      params.afterSample.sha256 &&
      params.beforeSample.sha256 === params.afterSample.sha256
  );

  if (!dipToBlack && !frozenAcrossCut) return null;

  const explanation = dipToBlack
    ? `Disconnected transition near ${params.beforeSample.timestampSec.toFixed(2)}s–${params.afterSample.timestampSec.toFixed(2)}s exposes a near-black gap (${Math.round(Math.max(beforeBlack, afterBlack) * 100)}% black).`
    : `Transition boundary at ${params.beforeSample.timestampSec.toFixed(2)}s–${params.afterSample.timestampSec.toFixed(2)}s shows an unchanged frame across cut from ${params.fromSceneId} to ${params.toSceneId}.`;

  return localizePostRenderFinding({
    category: 'transition_defect',
    severity: dipToBlack ? 'high' : 'medium',
    explanation,
    confidence: 0.95,
    sample: params.beforeSample,
    extraEvidence: [params.afterSample],
    endTimestampSec: params.afterSample.timestampSec,
    contract: params.contract,
    sceneId: params.toSceneId || params.fromSceneId,
    observedDefect: true,
  });
}

export function buildDeterministicAudioFindings(params: {
  audioSummary: PostRenderAudioSummary;
  totalDurationSec: number;
  contract?: CreativePlanContract;
  samples?: PostRenderFrameEvidence[];
}): PostRenderFinding[] {
  const { audioSummary, totalDurationSec, contract } = params;
  const findings: PostRenderFinding[] = [];
  const lastSample: PostRenderFrameEvidence =
    params.samples?.[params.samples.length - 1] || {
      frameId: 'audio_tail_probe',
      timestampSec: Number(Math.max(0, totalDurationSec - 0.1).toFixed(3)),
    };

  if (!audioSummary.hasAudioStream) {
    findings.push(
      localizePostRenderFinding({
        category: 'audio_alignment',
        severity: 'critical',
        explanation: 'Rendered export has no audible audio stream.',
        confidence: 1,
        sample: lastSample,
        contract,
        sceneId: null,
        observedDefect: true,
      })
    );
    return findings;
  }

  const audioGap = Number(Math.max(0, totalDurationSec - audioSummary.audioEndSec).toFixed(2));
  if (totalDurationSec > 1.0 && audioGap > 0.5) {
    findings.push(
      localizePostRenderFinding({
        category: 'audio_alignment',
        severity: audioGap > 2.0 ? 'high' : 'medium',
        explanation: `Audio ends ${audioGap.toFixed(2)}s before video end (${audioSummary.audioEndSec.toFixed(2)}s vs ${totalDurationSec.toFixed(2)}s).`,
        confidence: 0.96,
        sample: {
          ...lastSample,
          timestampSec: Number(Math.max(0, audioSummary.audioEndSec).toFixed(3)),
        },
        endTimestampSec: Number(totalDurationSec.toFixed(3)),
        contract,
        sceneId: contract?.scenes?.[contract.scenes.length - 1]?.sceneId ?? null,
        observedDefect: true,
      })
    );
  }

  if (totalDurationSec > 2.0 && audioSummary.trailingSilenceSec > 1.5) {
    findings.push(
      localizePostRenderFinding({
        category: 'trailing_silence',
        severity: audioSummary.trailingSilenceSec > 3.0 ? 'high' : 'medium',
        explanation: `Excessive trailing silence at end of export (${audioSummary.trailingSilenceSec.toFixed(2)}s > 1.50s limit).`,
        confidence: 0.96,
        sample: {
          ...lastSample,
          timestampSec: Number(Math.max(0, totalDurationSec - audioSummary.trailingSilenceSec).toFixed(3)),
        },
        endTimestampSec: Number(totalDurationSec.toFixed(3)),
        contract,
        sceneId: contract?.scenes?.[contract.scenes.length - 1]?.sceneId ?? null,
        observedDefect: true,
      })
    );
  }

  return findings;
}

export function buildDeterministicEndingDurationFinding(params: {
  closingSceneId: string;
  closingSceneStartSec: number;
  closingSceneDurationSec: number;
  closingVoiceoverDurationSec?: number;
  pacingConfig: PacingAllocationConfig;
  closingSample?: PostRenderFrameEvidence;
  contract?: CreativePlanContract;
}): PostRenderFinding | null {
  const profile = resolvePacingProfile(params.pacingConfig);
  const voAllowed =
    typeof params.closingVoiceoverDurationSec === 'number' &&
    params.closingVoiceoverDurationSec > 0
      ? Number((params.closingVoiceoverDurationSec + profile.breathPadSec + 0.35).toFixed(2))
      : 0;
  const effectiveMaxSec = Number(Math.max(profile.ctaMaxSec, voAllowed).toFixed(2));
  const toleranceSec = 0.45;

  if (params.closingSceneDurationSec <= effectiveMaxSec + toleranceSec) {
    return null;
  }

  const sample: PostRenderFrameEvidence = params.closingSample || {
    frameId: `closing_${params.closingSceneId}`,
    timestampSec: Number(
      (params.closingSceneStartSec + Math.min(params.closingSceneDurationSec * 0.5, params.closingSceneDurationSec - 0.1)).toFixed(3)
    ),
    sampleRole: 'closing',
  };

  return localizePostRenderFinding({
    category: 'ending_duration',
    severity: params.closingSceneDurationSec > effectiveMaxSec * 1.5 ? 'high' : 'medium',
    explanation: `Closing/CTA scene duration (${params.closingSceneDurationSec.toFixed(2)}s) exceeds ${profile.profileName} budget (${effectiveMaxSec.toFixed(2)}s for ${params.pacingConfig.totalDurationSec.toFixed(0)}s ${params.pacingConfig.aspectRatio || '16:9'}).`,
    confidence: 0.95,
    sample,
    endTimestampSec: Number((params.closingSceneStartSec + params.closingSceneDurationSec).toFixed(3)),
    contract: params.contract,
    sceneId: params.closingSceneId,
    observedDefect: true,
    recommendedCorrection: 'trim_ending_card',
    suggestedTargetDurationSec: effectiveMaxSec,
  });
}

export function buildDeterministicMetadataLeakFindings(params: {
  timelineItems: TimelineItem[];
  contract?: CreativePlanContract;
  language?: string;
  direction?: 'rtl' | 'ltr';
  samples?: Array<PostRenderFrameEvidence & { sceneId?: string | null }>;
}): PostRenderFinding[] {
  const findings: PostRenderFinding[] = [];
  const sceneByItemId = new Map<string, string>();
  for (const sc of params.contract?.scenes || []) {
    for (const mapped of sc.timelineMapping?.items || []) {
      sceneByItemId.set(mapped.timelineItemId, sc.sceneId);
    }
  }

  for (const item of params.timelineItems || []) {
    if (!item || item.visible === false || (item as any).hidden) continue;
    const mappedSceneId = sceneByItemId.get(item.id) || item.sceneId || null;
    const candidates: Array<{ text: string; sourceKind: 'headline' | 'ui_card' | 'badge' | 'general' }> = [];

    if ((item.type === 'text' || item.type === 'subtitle') && typeof item.content === 'string') {
      candidates.push({ text: item.content, sourceKind: 'headline' });
    } else if (item.type === 'scene' && Array.isArray(item.motionGraphics?.elements)) {
      for (const el of item.motionGraphics.elements) {
        if ((el.type === 'text' || el.type === 'badge' || el.type === 'card') && (el.opacity ?? 1) > 0) {
          const text = String(el.text ?? el.content ?? '').trim();
          if (text) {
            candidates.push({
              text,
              sourceKind: el.type === 'badge' ? 'badge' : el.type === 'card' ? 'ui_card' : 'headline',
            });
          }
        }
      }
    }

    for (const candidate of candidates) {
      const check = detectLeakedMetadataCopy(candidate.text, {
        language: params.language,
        direction: params.direction,
        sourceKind: candidate.sourceKind,
      });
      if (!check.leaked) continue;

      const matchingSample = params.samples?.find((s) => mappedSceneId && s.sceneId === mappedSceneId);
      const sample: PostRenderFrameEvidence = matchingSample || {
        frameId: `leak_${item.id}`,
        timestampSec: Number((item.start || 0).toFixed(3)),
      };
      findings.push(
        localizePostRenderFinding({
          category: 'metadata_leak',
          severity: 'high',
          explanation: `Internal metadata leaked into display copy ("${candidate.text.slice(0, 48)}": ${check.reasons.join(', ')}).`,
          confidence: 0.95,
          sample,
          contract: params.contract,
          sceneId: mappedSceneId,
          observedDefect: true,
        })
      );
      break; // 1 leak finding per timeline item avoids noise spam
    }
  }

  return findings;
}
