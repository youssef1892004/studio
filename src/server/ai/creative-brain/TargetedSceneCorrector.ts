/**
 * Muejam Studio — Targeted Single-Scene Correction Engine
 *
 * Repairs ONLY failing scenes identified by PreRenderSceneReviewer ($0 deterministic)
 * or PostRenderVisualReviewer (Gemma 4 31B multimodal inspection), preserving all
 * unaffected scenes, cached voiceovers, SFX, music scores, and healthy visual plates.
 */

import { auditCompiledAudioComposition } from '@/lib/audio/AudioExportQualityGate';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompiledCreativeProject,
  CompiledQualityGateStatus,
  ResolvedExternalAsset,
  ResolvedMusicTrack,
  ResolvedSfxTrack,
  ResolvedVoiceoverTrack,
} from '@/lib/creative-brain/compiler/types';
import {
  PreRenderSceneReviewer,
  type PreRenderRepairAction,
  type PreRenderReviewReport,
} from '@/lib/creative-brain/review/PreRenderSceneReviewer';
import type {
  CreativeBriefInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import { CreativeBrainService } from '@/server/ai/creative-brain/CreativeBrainService';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import { calculateVisionCostUsd } from '@/lib/creation-chat/cost-accounting';
import { validateCreativePlanContract, type CreativePlanContract } from '@/lib/creative-plan-contract';
import {
  applyApprovedTextRepair,
  type PostRenderFinding,
  type PostRenderRepairProposal,
} from '@/lib/post-render-quality';
import type { TimelineItem } from '@/lib/types';

const NEGATIVE_SPACE_CYCLE: Array<NonNullable<CreativeScenePlan['artDirection']>['negativeSpaceZone']> = [
  'left',
  'right',
  'top',
  'bottom',
];

export interface TargetedSceneCorrectionResult {
  plan: CreativeProductionPlan;
  compiledProject: CompiledCreativeProject;
  preRenderReport: PreRenderReviewReport;
  repairedSceneIds: string[];
  workingAssets: Record<string, ResolvedExternalAsset>;
  workingBackdrops: Record<string, ResolvedExternalAsset>;
  workingVisualAudits: Record<
    string,
    { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
  >;
  repairCostDelta: {
    generatedImages: number;
    regeneratedImages: number;
    imageCostUsd: number;
    visionCalls: number;
    visionPromptTokens: number;
    visionCompletionTokens: number;
    visionTotalTokens: number;
    visionCostUsd: number;
  };
  actionsApplied: Array<{
    sceneId: string;
    sceneNumber: number;
    action: PreRenderRepairAction;
    note: string;
  }>;
  notes: string[];
}

function buildQualityGateStatusFromReview(
  report: PreRenderReviewReport,
  audioPassed: boolean,
  repairedSceneIds: string[]
): CompiledQualityGateStatus {
  const unresolvedCriticalDefects = report.blockingIssues.map((iss) => ({
    sceneId: iss.sceneId,
    sceneNumber: iss.sceneNumber,
    code: iss.code,
    message: iss.message,
    recommendedAction: iss.recommendedAction,
  }));
  const readyForDelivery =
    report.passed && audioPassed && unresolvedCriticalDefects.length === 0;
  return {
    passed: report.passed,
    readyForDelivery,
    score: report.score,
    failingSceneIds: report.failingSceneIds,
    unresolvedCriticalDefects,
    recommendedRepairsByScene: report.recommendedRepairsByScene,
    repairedSceneIds,
  };
}

function findBestLogoAssetFromMap(
  resolvedAssets: Record<string, ResolvedExternalAsset>
): ResolvedExternalAsset | undefined {
  for (const [k, asset] of Object.entries(resolvedAssets)) {
    if (!asset?.url || asset.mediaType !== 'image') continue;
    if (/logo|brand_logo|شعار/i.test(`${k} ${asset.name || ''} ${asset.title || ''}`)) {
      return asset;
    }
  }
  return undefined;
}

function adjustSceneLayoutDeterministically(
  scene: CreativeScenePlan,
  previousScene?: CreativeScenePlan
): { scene: CreativeScenePlan; note: string } {
  const next = structuredClone(scene);
  const currentNeg = next.artDirection?.negativeSpaceZone || 'left';
  const prevNeg = previousScene?.artDirection?.negativeSpaceZone;

  let nextNeg = currentNeg;
  if (prevNeg && currentNeg === prevNeg) {
    const idx = NEGATIVE_SPACE_CYCLE.indexOf(currentNeg);
    nextNeg = NEGATIVE_SPACE_CYCLE[(idx + 1) % NEGATIVE_SPACE_CYCLE.length] || 'right';
  }

  if (next.artDirection) {
    next.artDirection.negativeSpaceZone = nextNeg;
  }

  // Ensure placement notes respect rotated negative space and never push text off-edge
  if (next.textAndTypography?.headline) {
    const rawHeadline = next.textAndTypography.headline.text.trim();
    if (rawHeadline.length > 64) {
      // Compress overly long display headline cleanly on word boundary so text never wraps off canvas
      const truncated = rawHeadline.slice(0, 60).replace(/\s+\S*$/, '').trim();
      if (truncated.length >= 16) {
        next.textAndTypography.headline.text = truncated;
      }
    }
    next.textAndTypography.headline.placementNotes =
      nextNeg === 'right'
        ? 'right-column editorial safe margin'
        : nextNeg === 'top'
          ? 'top-left safe header band'
          : nextNeg === 'bottom'
            ? 'bottom-left safe band'
            : 'left-column lower safe margin';
  }

  if (Array.isArray(next.textAndTypography?.calloutElements) && next.textAndTypography.calloutElements.length > 2) {
    next.textAndTypography.calloutElements = next.textAndTypography.calloutElements.slice(0, 2);
  }

  return {
    scene: next,
    note: `Scene #${scene.sceneNumber} layout & typography adjusted deterministically (anchor=${nextNeg}).`,
  };
}

function fixSceneLogoDeterministically(params: {
  scene: CreativeScenePlan;
  resolvedAssets: Record<string, ResolvedExternalAsset>;
  resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
}): { scene: CreativeScenePlan; note: string } {
  const next = structuredClone(params.scene);
  const logoAsset = findBestLogoAssetFromMap(params.resolvedAssets);

  if (logoAsset?.url) {
    const reqs = Array.isArray(next.requiredAssets) ? [...next.requiredAssets] : [];
    const existingLogoReq = reqs.find(
      (r) => r.assetKind === 'brand_logo' || /logo|brand\s*mark|شعار/i.test(`${r.role} ${r.description}`)
    );
    const reqId = existingLogoReq?.assetRequirementId || `req_brand_logo_${next.sceneId}`;

    if (!existingLogoReq) {
      reqs.push({
        assetRequirementId: reqId,
        assetKind: 'brand_logo',
        role: 'brand_mark',
        description: logoAsset.name || 'Official brand logo',
        visualStyleNotes: 'Crisp full-bleed contain placement without cropping',
        searchKeywords: [],
        priority: 'essential',
      });
      next.requiredAssets = reqs;
    }

    params.resolvedAssets[`${next.sceneId}::${reqId}`] = {
      ...logoAsset,
      assetRequirementId: reqId,
      fit: 'contain',
      opacity: 1,
      layerRole: 'replace_zone',
    };
    params.resolvedAssets.brand_logo = {
      ...logoAsset,
      assetRequirementId: 'brand_logo',
      fit: 'contain',
      opacity: 1,
      layerRole: 'replace_zone',
    };

    // Ensure headline leaves room in closing/brand reveal scenes
    if (next.textAndTypography?.headline) {
      next.textAndTypography.headline.placementNotes = 'bottom-center clear below logo safe area';
    }
  }

  return {
    scene: next,
    note: logoAsset
      ? `Scene #${next.sceneNumber} bound official brand logo with fit="contain" and safe spacing.`
      : `Scene #${next.sceneNumber} checked for logo spacing.`,
  };
}

export class TargetedSceneCorrector {
  /** Applies an approved, reversible repair to only contract-mapped Native Timeline text items. */
  public static applyApprovedNativeTimelineRepair(params: {
    finding: PostRenderFinding;
    contract: CreativePlanContract;
    timelineItems: TimelineItem[];
    proposal: PostRenderRepairProposal;
  }): TimelineItem[] | null {
    const { finding, contract, timelineItems, proposal } = params;
    if (!validateCreativePlanContract(contract).valid) return null;
    if (!finding.observedDefect || !finding.requiresApproval || finding.unresolved || finding.category !== 'text_clipping') return null;
    if (finding.findingId !== proposal.findingId || finding.sceneId !== proposal.sceneId) return null;
    const scene = contract.scenes.find((candidate) => candidate.sceneId === finding.sceneId);
    if (!scene?.timelineMapping || !scene.timelineMapping.items.length) return null;
    const mappedIds = new Set(scene.timelineMapping.items.map((item) => item.timelineItemId));
    const findingItemIds = new Set(finding.timelineItemIds);
    if (proposal.itemChanges.some((change) => !mappedIds.has(change.itemId) || !findingItemIds.has(change.itemId))) return null;
    const timestampMapped = scene.timelineMapping.items.some((item) =>
      finding.timestampSec >= item.startSec && finding.timestampSec <= item.startSec + item.durationSec
    );
    if (!timestampMapped) return null;
    return applyApprovedTextRepair(timelineItems, proposal);
  }

  /**
   * Zero-cost deterministic repair pass runnable during initial compilation
   * to fix layout collisions, collapsed backdrop opacities, duplicate adjacent
   * layouts, or missing logo bindings without incurring AI API cost.
   */
  public static applyDeterministicPreRenderRepairs(params: {
    plan: CreativeProductionPlan;
    compiledProject: CompiledCreativeProject;
    preRenderReport: PreRenderReviewReport;
    requestedDurationSec?: number;
    sceneVisualAudits?: Record<
      string,
      { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
    >;
    resolvedAssets: Record<string, ResolvedExternalAsset>;
    resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
    resolvedSceneMotionVideos?: Record<string, ResolvedExternalAsset>;
    resolvedVoiceovers?: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx?: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
  }): TargetedSceneCorrectionResult {
    const workingPlan = structuredClone(params.plan);
    const workingAssets = { ...params.resolvedAssets };
    const workingBackdrops = { ...params.resolvedSceneBackdrops };
    const workingMotionVideos = params.resolvedSceneMotionVideos
      ? { ...params.resolvedSceneMotionVideos }
      : undefined;
    const workingVisualAudits = { ...(params.sceneVisualAudits || {}) };
    const repairedSceneIds: string[] = [];
    const actionsApplied: TargetedSceneCorrectionResult['actionsApplied'] = [];
    const notes: string[] = [];
    const effectiveRequestedDur =
      params.requestedDurationSec ?? workingPlan.requestedDurationSec ?? workingPlan.totalDurationSec;

    for (const sceneId of params.preRenderReport.failingSceneIds) {
      const action = params.preRenderReport.recommendedRepairsByScene[sceneId];
      if (!action || (action !== 'adjust_layout_typography' && action !== 'fix_logo_integration')) {
        continue;
      }

      const idx = workingPlan.scenes.findIndex((s) => s.sceneId === sceneId);
      if (idx < 0) continue;
      const target = workingPlan.scenes[idx];

      if (workingBackdrops[sceneId] && (workingBackdrops[sceneId].opacity ?? 1) < 0.7) {
        workingBackdrops[sceneId] = {
          ...workingBackdrops[sceneId],
          opacity: 0.94,
        };
      }

      const res =
        action === 'fix_logo_integration'
          ? fixSceneLogoDeterministically({
              scene: target,
              resolvedAssets: workingAssets,
              resolvedSceneBackdrops: workingBackdrops,
            })
          : adjustSceneLayoutDeterministically(target, idx > 0 ? workingPlan.scenes[idx - 1] : undefined);

      workingPlan.scenes[idx] = res.scene;
      repairedSceneIds.push(sceneId);
      actionsApplied.push({
        sceneId,
        sceneNumber: target.sceneNumber,
        action,
        note: res.note,
      });
      notes.push(res.note);
    }

    const recompiled =
      repairedSceneIds.length > 0
        ? SceneCompiler.compileProductionPlan(workingPlan, {
            resolvedAssets: workingAssets,
            resolvedSceneBackdrops: workingBackdrops,
            resolvedSceneMotionVideos: workingMotionVideos,
            resolvedVoiceovers: params.resolvedVoiceovers,
            resolvedSfx: params.resolvedSfx,
            resolvedMusic: params.resolvedMusic,
            requestedDurationSec: effectiveRequestedDur,
            strictDurationBudget: true,
            maxDurationDeviationSec: 0.5,
            adjustDurationToVoiceover: true,
          })
        : params.compiledProject;

    const freshAudioAudit = auditCompiledAudioComposition({
      compiledProject: recompiled,
      plan: workingPlan,
      requestedDurationSec: effectiveRequestedDur,
      maxDurationDeviationSec: 1.0,
    });

    const userLogo = findBestLogoAssetFromMap(workingAssets);
    const updatedReport = PreRenderSceneReviewer.review({
      compiledProject: recompiled,
      plan: workingPlan,
      requestedDurationSec: effectiveRequestedDur,
      expectedBrandLogoUrl: userLogo?.url,
      requireBrandLogoInClosingScene: Boolean(userLogo?.url),
      sceneVisualAudits: workingVisualAudits,
    });

    const finalCompiled: CompiledCreativeProject = {
      ...recompiled,
      requestedDurationSec: effectiveRequestedDur,
      audioAudit: {
        passed: freshAudioAudit.passed,
        expectedVoiceovers: freshAudioAudit.expectedVoiceovers,
        boundVoiceovers: freshAudioAudit.boundVoiceovers,
        boundSfx: freshAudioAudit.boundSfx,
        hasBackgroundMusic: freshAudioAudit.hasBackgroundMusic,
        voiceoverCoveragePercent: freshAudioAudit.voiceoverCoveragePercent,
        durationDeviationSec: freshAudioAudit.durationDeviationSec,
        fatalErrors: freshAudioAudit.fatalErrors,
        warnings: freshAudioAudit.warnings,
      },
      qualityGate: buildQualityGateStatusFromReview(
        updatedReport,
        freshAudioAudit.passed,
        repairedSceneIds
      ),
    };

    return {
      plan: workingPlan,
      compiledProject: finalCompiled,
      preRenderReport: updatedReport,
      repairedSceneIds,
      workingAssets,
      workingBackdrops,
      workingVisualAudits,
      repairCostDelta: {
        generatedImages: 0,
        regeneratedImages: 0,
        imageCostUsd: 0,
        visionCalls: 0,
        visionPromptTokens: 0,
        visionCompletionTokens: 0,
        visionTotalTokens: 0,
        visionCostUsd: 0,
      },
      actionsApplied,
      notes,
    };
  }

  /**
   * Targeted single-scene AI & visual correction loop invoked after Pre-Render
   * or Post-Render inspection flags specific sceneIds. Never regenerates healthy scenes.
   */
  public static async applyTargetedRepairs(params: {
    plan: CreativeProductionPlan;
    compiledProject: CompiledCreativeProject;
    failingSceneIds: string[];
    recommendedRepairsByScene: Record<string, PreRenderRepairAction>;
    repairNotesByScene?: Record<string, string>;
    requestedDurationSec?: number;
    sceneVisualAudits?: Record<
      string,
      { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
    >;
    visionProvider?: DeepInfraVisionProvider | null;
    resolvedAssets: Record<string, ResolvedExternalAsset>;
    resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
    resolvedSceneMotionVideos?: Record<string, ResolvedExternalAsset>;
    resolvedVoiceovers?: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx?: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
    briefInput?: CreativeBriefInput;
  }): Promise<TargetedSceneCorrectionResult> {
    let workingPlan = structuredClone(params.plan);
    const workingAssets = { ...params.resolvedAssets };
    const workingBackdrops = { ...params.resolvedSceneBackdrops };
    const workingMotionVideos = params.resolvedSceneMotionVideos
      ? { ...params.resolvedSceneMotionVideos }
      : undefined;
    const workingVisualAudits = { ...(params.sceneVisualAudits || {}) };
    const repairedSceneIds: string[] = [];
    const actionsApplied: TargetedSceneCorrectionResult['actionsApplied'] = [];
    const notes: string[] = [];
    const effectiveRequestedDur =
      params.requestedDurationSec ?? workingPlan.requestedDurationSec ?? workingPlan.totalDurationSec;

    let generatedImages = 0;
    let regeneratedImages = 0;
    let imageCostUsd = 0;

    const { CreativeAssetIntelligenceService } = await import(
      './CreativeAssetIntelligenceService'
    );

    const hasWasabi = Boolean(
      process.env.AWS_ACCESS_KEY_ID &&
        process.env.AWS_SECRET_ACCESS_KEY &&
        (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)
    );
    const hasDeepInfra = Boolean(process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5);
    const ownedVision =
      params.visionProvider !== undefined
        ? params.visionProvider
        : hasDeepInfra
          ? new DeepInfraVisionProvider()
          : null;
    const beforeVision = ownedVision?.getUsageStats() || {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };

    const uniqueFailingIds = Array.from(new Set(params.failingSceneIds)).filter(Boolean);

    for (const sceneId of uniqueFailingIds) {
      const idx = workingPlan.scenes.findIndex((s) => s.sceneId === sceneId);
      if (idx < 0) continue;

      let scene = workingPlan.scenes[idx];
      const action = params.recommendedRepairsByScene[sceneId] || 'regenerate_scene_visual';
      const repairHint = params.repairNotesByScene?.[sceneId];

      if (action === 'fix_logo_integration') {
        const res = fixSceneLogoDeterministically({
          scene,
          resolvedAssets: workingAssets,
          resolvedSceneBackdrops: workingBackdrops,
        });
        workingPlan.scenes[idx] = res.scene;
        repairedSceneIds.push(sceneId);
        actionsApplied.push({ sceneId, sceneNumber: scene.sceneNumber, action, note: res.note });
        notes.push(res.note);
        continue;
      }

      if (action === 'adjust_layout_typography') {
        const res = adjustSceneLayoutDeterministically(
          scene,
          idx > 0 ? workingPlan.scenes[idx - 1] : undefined
        );
        workingPlan.scenes[idx] = res.scene;
        repairedSceneIds.push(sceneId);
        actionsApplied.push({ sceneId, sceneNumber: scene.sceneNumber, action, note: res.note });
        notes.push(res.note);
        continue;
      }

      if (action === 'revise_scene_plan' && params.briefInput) {
        const singleRev = await CreativeBrainService.reviseSingleScene({
          existingPlan: workingPlan,
          input: params.briefInput,
          sceneNumber: scene.sceneNumber,
          revisionInstruction:
            repairHint ||
            'Improve visual composition, eliminate cluttered framing or off-brand visuals, and ensure clean negative space.',
        });
        workingPlan = singleRev.plan;
        scene = workingPlan.scenes[idx];
      }

      // Regenerate ONLY this failing scene's visual plate via FLUX.2 Klein 4B from scratch
      try {
        const regen = await CreativeAssetIntelligenceService.regenerateArtDirectedVisualForScene({
          plan: workingPlan,
          scene,
          repairHint,
          variationNonce: `repair_${Date.now().toString(36)}_${scene.sceneNumber}`,
          forceFresh: true,
          visionProvider: ownedVision,
          hasWasabi,
        });

        generatedImages += 1;
        regeneratedImages += regen.regeneratedCount;
        imageCostUsd += regen.costUsd;

        workingVisualAudits[scene.sceneId] = {
          passed: regen.visionAudit.passed,
          hasBakedInText: regen.visionAudit.hasBakedInText,
          reason: regen.visionAudit.reason,
        };

        const isBrandReveal =
          scene.artDirection?.compositionRole === 'brand_reveal' ||
          scene.sceneNumber === workingPlan.scenes.length;

        workingBackdrops[scene.sceneId] = {
          assetRequirementId: `repaired_plate_${scene.sceneId}`,
          url: regen.url,
          proxyUrl: regen.proxyUrl,
          mediaType: 'image',
          layerRole: 'atmospheric_backdrop',
          fit: 'cover',
          opacity: isBrandReveal ? 0.72 : 0.94,
          provider: 'deepinfra_flux',
          providerAssetId: regen.hash,
          title: `Art-directed visual (${scene.narrativeRole})`,
        };
        for (const req of scene.requiredAssets || []) {
          if (req.assetKind !== 'brand_logo' && !req.matchedUserAssetId) {
            delete workingAssets[`${scene.sceneId}::${req.assetRequirementId}`];
            delete workingAssets[req.assetRequirementId];
          }
        }
        const msg = regen.visionAudit.passed
          ? `Scene #${scene.sceneNumber} regenerated visual plate from scratch and passed quality review.`
          : `Scene #${scene.sceneNumber} regenerated visual plate, but quality defect persisted: ${regen.visionAudit.reason}`;
        repairedSceneIds.push(sceneId);
        actionsApplied.push({ sceneId, sceneNumber: scene.sceneNumber, action, note: msg });
        notes.push(msg);
      } catch (err: any) {
        workingVisualAudits[scene.sceneId] = {
          passed: false,
          hasBakedInText: true,
          reason: `Scene #${scene.sceneNumber} visual regeneration failed: ${err?.message || err}`,
        };
        const msg = `Scene #${scene.sceneNumber} image regeneration failed (${err?.message || err}); defect remains unresolved.`;
        actionsApplied.push({
          sceneId,
          sceneNumber: scene.sceneNumber,
          action: 'regenerate_scene_visual',
          note: msg,
        });
        notes.push(msg);
      }
    }

    const recompiled = SceneCompiler.compileProductionPlan(workingPlan, {
      resolvedAssets: workingAssets,
      resolvedSceneBackdrops: workingBackdrops,
      resolvedSceneMotionVideos: workingMotionVideos,
      resolvedVoiceovers: params.resolvedVoiceovers,
      resolvedSfx: params.resolvedSfx,
      resolvedMusic: params.resolvedMusic,
      requestedDurationSec: effectiveRequestedDur,
      strictDurationBudget: true,
      maxDurationDeviationSec: 0.5,
      adjustDurationToVoiceover: true,
    });

    const freshAudioAudit = auditCompiledAudioComposition({
      compiledProject: recompiled,
      plan: workingPlan,
      requestedDurationSec: effectiveRequestedDur,
      maxDurationDeviationSec: 1.0,
    });

    const userLogo = findBestLogoAssetFromMap(workingAssets);
    const updatedReport = PreRenderSceneReviewer.review({
      compiledProject: recompiled,
      plan: workingPlan,
      requestedDurationSec: effectiveRequestedDur,
      expectedBrandLogoUrl: userLogo?.url,
      requireBrandLogoInClosingScene: Boolean(userLogo?.url),
      sceneVisualAudits: workingVisualAudits,
    });

    const afterVision = ownedVision?.getUsageStats() || beforeVision;
    const deltaCalls = Math.max(0, afterVision.calls - beforeVision.calls);
    const deltaPromptTok = Math.max(0, afterVision.promptTokens - beforeVision.promptTokens);
    const deltaCompTok = Math.max(0, afterVision.completionTokens - beforeVision.completionTokens);
    const deltaTotalTok = Math.max(0, afterVision.totalTokens - beforeVision.totalTokens);

    const finalCompiled: CompiledCreativeProject = {
      ...recompiled,
      requestedDurationSec: effectiveRequestedDur,
      audioAudit: {
        passed: freshAudioAudit.passed,
        expectedVoiceovers: freshAudioAudit.expectedVoiceovers,
        boundVoiceovers: freshAudioAudit.boundVoiceovers,
        boundSfx: freshAudioAudit.boundSfx,
        hasBackgroundMusic: freshAudioAudit.hasBackgroundMusic,
        voiceoverCoveragePercent: freshAudioAudit.voiceoverCoveragePercent,
        durationDeviationSec: freshAudioAudit.durationDeviationSec,
        fatalErrors: freshAudioAudit.fatalErrors,
        warnings: freshAudioAudit.warnings,
      },
      qualityGate: buildQualityGateStatusFromReview(
        updatedReport,
        freshAudioAudit.passed,
        repairedSceneIds
      ),
    };

    return {
      plan: workingPlan,
      compiledProject: finalCompiled,
      preRenderReport: updatedReport,
      repairedSceneIds,
      workingAssets,
      workingBackdrops,
      workingVisualAudits,
      repairCostDelta: {
        generatedImages,
        regeneratedImages,
        imageCostUsd,
        visionCalls: deltaCalls,
        visionPromptTokens: deltaPromptTok,
        visionCompletionTokens: deltaCompTok,
        visionTotalTokens: deltaTotalTok,
        visionCostUsd: calculateVisionCostUsd(deltaPromptTok, deltaCompTok),
      },
      actionsApplied,
      notes,
    };
  }
}
