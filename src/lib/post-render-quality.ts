import type { CreativePlanContract, CreativePlanSceneInstruction } from '@/lib/creative-plan-contract';
import type { TimelineItem } from '@/lib/types';

export type PostRenderFindingCategory =
  | 'black_frame'
  | 'text_clipping'
  | 'logo_issue'
  | 'visual_mismatch'
  | 'repetitive_visuals'
  | 'technical_duration'
  | 'creative_suggestion';

export interface PostRenderFrameEvidence {
  frameId: string;
  timestampSec: number;
  timestampBasis?: 'browser_current_time_after_seek';
  sha256?: string;
  blackPixelRatio?: number;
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
  recommendedCorrection?: 'reduce_text_size';
  repairItemIds?: string[];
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
}

export interface PostRenderRepairProposal {
  findingId: string;
  sceneId: string;
  itemChanges: Array<{ itemId: string; fromFontSize: number; toFontSize: number }>;
}

export function getMappedSceneAtTime(contract: CreativePlanContract | undefined, timestampSec: number): CreativePlanSceneInstruction | null {
  if (!contract) return null;
  const matches = contract.scenes.filter((scene) => scene.timelineMapping?.items.some((item) =>
    timestampSec >= item.startSec && timestampSec <= item.startSec + item.durationSec
  ));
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
    for (let i = index; i < normalized.length; i++) hash = Math.imul(hash ^ normalized.charCodeAt(i), 16777619 + (index * 2));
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
  contract?: CreativePlanContract;
  sceneId?: string | null;
  observedDefect: boolean;
}): PostRenderFinding {
  const contractScene = params.sceneId !== undefined
    ? params.sceneId ? params.contract?.scenes.find((scene) => scene.sceneId === params.sceneId) || null : null
    : getMappedSceneAtTime(params.contract, params.sample.timestampSec);
  const mapping = contractScene?.timelineMapping;
  const timelineItemIds = mapping?.items.map((item) => item.timelineItemId) || [];
  const unresolved = !contractScene || !mapping || timelineItemIds.length === 0;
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
    sceneId: contractScene?.sceneId || null,
    timelineItemIds,
    contractReferences: contractScene
      ? [contractScene.sceneId, contractScene.narrativeBeatId, ...contractScene.assetDecisionIds]
      : [],
    frameEvidence: [params.sample],
    observedDefect: params.observedDefect,
    unresolved,
    requiresApproval: true,
  };
  if (params.category === 'text_clipping' && !unresolved && params.observedDefect) {
    finding.recommendedCorrection = 'reduce_text_size';
  }
  return finding;
}

export function buildApprovedTextRepairProposal(
  finding: PostRenderFinding,
  items: TimelineItem[]
): PostRenderRepairProposal | null {
  if (
    finding.category !== 'text_clipping' || !finding.observedDefect || finding.unresolved ||
    !finding.sceneId || !finding.recommendedCorrection || !finding.timelineItemIds.length
  ) return null;
  const mappedIds = new Set(finding.timelineItemIds);
  const textItems = items.filter((item) => mappedIds.has(item.id) && !item.locked && (item.type === 'text' || item.type === 'subtitle'));
  if (!textItems.length) return null;
  return {
    findingId: finding.findingId,
    sceneId: finding.sceneId,
    itemChanges: textItems.map((item) => {
      const fromFontSize = Number(item.textStyle?.fontSize);
      return {
        itemId: item.id,
        fromFontSize: Number.isFinite(fromFontSize) && fromFontSize > 0 ? fromFontSize : 48,
        toFontSize: Math.max(10, Math.round((Number.isFinite(fromFontSize) && fromFontSize > 0 ? fromFontSize : 48) * 0.9)),
      };
    }),
  };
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
    if (!change) return item;
    if ((item.type !== 'text' && item.type !== 'subtitle') || item.locked) return item;
    const current = Number(item.textStyle?.fontSize);
    const currentSize = Number.isFinite(current) && current > 0 ? current : 48;
    if (currentSize !== change.fromFontSize || change.toFontSize >= change.fromFontSize) return item;
    applied++;
    return { ...item, textStyle: { ...(item.textStyle || {}), fontSize: change.toFontSize } };
  });
  return applied === changes.size ? next : null;
}

export function buildDeterministicBlackFrameFinding(
  sample: PostRenderFrameEvidence,
  contract?: CreativePlanContract
): PostRenderFinding | null {
  if ((sample.blackPixelRatio ?? 0) < 0.998) return null;
  return localizePostRenderFinding({
    category: 'black_frame',
    severity: 'critical',
    explanation: `Rendered frame is ${Math.round((sample.blackPixelRatio || 0) * 100)}% near-black pixels.`,
    confidence: 1,
    sample,
    contract,
    observedDefect: true,
  });
}
