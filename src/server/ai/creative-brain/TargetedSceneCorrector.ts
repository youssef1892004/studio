/**
 * Muejam Studio — Targeted Single-Scene Correction Engine
 *
 * Repairs ONLY failing scenes identified by PreRenderSceneReviewer ($0 deterministic)
 * or PostRenderVisualReviewer (Gemma 4 31B multimodal inspection), preserving all
 * unaffected scenes, cached voiceovers, SFX, music scores, and healthy visual plates.
 */

import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompiledCreativeProject,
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
  actionsApplied: Array<{
    sceneId: string;
    sceneNumber: number;
    action: PreRenderRepairAction;
    note: string;
  }>;
  notes: string[];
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
  /**
   * Zero-cost deterministic repair pass runnable during initial compilation
   * to fix layout collisions, collapsed backdrop opacities, duplicate adjacent
   * layouts, or missing logo bindings without incurring AI API cost.
   */
  public static applyDeterministicPreRenderRepairs(params: {
    plan: CreativeProductionPlan;
    compiledProject: CompiledCreativeProject;
    preRenderReport: PreRenderReviewReport;
    resolvedAssets: Record<string, ResolvedExternalAsset>;
    resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
    resolvedVoiceovers?: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx?: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
  }): TargetedSceneCorrectionResult {
    const workingPlan = structuredClone(params.plan);
    const workingAssets = { ...params.resolvedAssets };
    const workingBackdrops = { ...params.resolvedSceneBackdrops };
    const repairedSceneIds: string[] = [];
    const actionsApplied: TargetedSceneCorrectionResult['actionsApplied'] = [];
    const notes: string[] = [];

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
            resolvedVoiceovers: params.resolvedVoiceovers,
            resolvedSfx: params.resolvedSfx,
            resolvedMusic: params.resolvedMusic,
            adjustDurationToVoiceover: true,
          })
        : params.compiledProject;

    const finalCompiled: CompiledCreativeProject = {
      ...recompiled,
      audioAudit: params.compiledProject.audioAudit,
    };

    const userLogo = findBestLogoAssetFromMap(workingAssets);
    const updatedReport = PreRenderSceneReviewer.review({
      compiledProject: finalCompiled,
      plan: workingPlan,
      expectedBrandLogoUrl: userLogo?.url,
      requireBrandLogoInClosingScene: Boolean(userLogo?.url),
    });

    return {
      plan: workingPlan,
      compiledProject: finalCompiled,
      preRenderReport: updatedReport,
      repairedSceneIds,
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
    resolvedAssets: Record<string, ResolvedExternalAsset>;
    resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
    resolvedVoiceovers?: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx?: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
    briefInput?: CreativeBriefInput;
  }): Promise<TargetedSceneCorrectionResult> {
    let workingPlan = structuredClone(params.plan);
    const workingAssets = { ...params.resolvedAssets };
    const workingBackdrops = { ...params.resolvedSceneBackdrops };
    const repairedSceneIds: string[] = [];
    const actionsApplied: TargetedSceneCorrectionResult['actionsApplied'] = [];
    const notes: string[] = [];

    const { CreativeAssetIntelligenceService } = await import(
      './CreativeAssetIntelligenceService'
    );

    const hasWasabi = Boolean(
      process.env.AWS_ACCESS_KEY_ID &&
        process.env.AWS_SECRET_ACCESS_KEY &&
        (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)
    );

    const uniqueFailingIds = Array.from(new Set(params.failingSceneIds)).filter(Boolean);

    for (const sceneId of uniqueFailingIds) {
      const idx = workingPlan.scenes.findIndex((s) => s.sceneId === sceneId);
      if (idx < 0) continue;

      let scene = workingPlan.scenes[idx];
      const action = params.recommendedRepairsByScene[sceneId] || 'adjust_layout_typography';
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

      // Regenerate ONLY this failing scene's visual plate via FLUX.2 Klein 4B
      try {
        const regen = await CreativeAssetIntelligenceService.regenerateArtDirectedVisualForScene({
          plan: workingPlan,
          scene,
          repairHint,
          variationNonce: `repair_${Date.now().toString(36)}_${scene.sceneNumber}`,
          hasWasabi,
        });

        workingBackdrops[scene.sceneId] = {
          assetRequirementId: `repaired_plate_${scene.sceneId}`,
          url: regen.url,
          proxyUrl: regen.proxyUrl,
          mediaType: 'image',
          layerRole: 'atmospheric_backdrop',
          fit: 'cover',
          opacity: 0.94,
          provider: 'deepinfra_flux',
          title: `Art-directed visual (${scene.narrativeRole})`,
        };
        for (const req of scene.requiredAssets || []) {
          if (req.assetKind !== 'brand_logo' && !req.matchedUserAssetId) {
            delete workingAssets[`${scene.sceneId}::${req.assetRequirementId}`];
            delete workingAssets[req.assetRequirementId];
          }
        }
        const msg = `Scene #${scene.sceneNumber} regenerated visual plate cleanly (${regen.reused ? 'reused cache' : 'fresh FLUX.2 render'}).`;
        repairedSceneIds.push(sceneId);
        actionsApplied.push({ sceneId, sceneNumber: scene.sceneNumber, action, note: msg });
        notes.push(msg);
      } catch (err: any) {
        const fallbackRes = adjustSceneLayoutDeterministically(
          scene,
          idx > 0 ? workingPlan.scenes[idx - 1] : undefined
        );
        workingPlan.scenes[idx] = fallbackRes.scene;
        const msg = `Scene #${scene.sceneNumber} image regeneration failed (${err?.message || err}); applied layout adjustment fallback.`;
        repairedSceneIds.push(sceneId);
        actionsApplied.push({
          sceneId,
          sceneNumber: scene.sceneNumber,
          action: 'adjust_layout_typography',
          note: msg,
        });
        notes.push(msg);
      }
    }

    const recompiled = SceneCompiler.compileProductionPlan(workingPlan, {
      resolvedAssets: workingAssets,
      resolvedSceneBackdrops: workingBackdrops,
      resolvedVoiceovers: params.resolvedVoiceovers,
      resolvedSfx: params.resolvedSfx,
      resolvedMusic: params.resolvedMusic,
      adjustDurationToVoiceover: true,
    });

    const finalCompiled: CompiledCreativeProject = {
      ...recompiled,
      audioAudit: params.compiledProject.audioAudit,
    };

    const userLogo = findBestLogoAssetFromMap(workingAssets);
    const updatedReport = PreRenderSceneReviewer.review({
      compiledProject: finalCompiled,
      plan: workingPlan,
      expectedBrandLogoUrl: userLogo?.url,
      requireBrandLogoInClosingScene: Boolean(userLogo?.url),
    });

    return {
      plan: workingPlan,
      compiledProject: finalCompiled,
      preRenderReport: updatedReport,
      repairedSceneIds,
      actionsApplied,
      notes,
    };
  }
}
