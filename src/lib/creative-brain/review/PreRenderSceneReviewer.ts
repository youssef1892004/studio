/**
 * Muejam Studio — Zero-Cost Pre-Render Scene Quality Gate
 *
 * Performs deterministic structural, typographic, brand-asset, visual-diversity,
 * and audio-composition checks BEFORE committing expensive browser/server MP4 rendering.
 */

import { auditCompiledAudioComposition, type AudioQualityGateResult } from '@/lib/audio/AudioExportQualityGate';
import { validateCompiledComposition, type CompositionValidationIssue } from '@/lib/creative-brain/compiler/CompositionValidator';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { detectCrossSceneRepetition } from '@/lib/creative-brain/validator';
import type { MotionElement } from '@/lib/motion-graphics/types';

export type PreRenderRepairAction =
  | 'adjust_layout_typography'
  | 'fix_logo_integration'
  | 'reframe_shot'
  | 'regenerate_scene_visual'
  | 'revise_scene_plan';

export interface PreRenderSceneIssue {
  sceneNumber: number;
  sceneId: string;
  code: string;
  severity: 'error' | 'warning';
  message: string;
  recommendedAction: PreRenderRepairAction;
  elementIds?: string[];
}

export interface PreRenderReviewReport {
  passed: boolean;
  score: number;
  blockingIssues: PreRenderSceneIssue[];
  warnings: PreRenderSceneIssue[];
  failingSceneIds: string[];
  recommendedRepairsByScene: Record<string, PreRenderRepairAction>;
  compositionReport: {
    valid: boolean;
    errorCount: number;
    warningCount: number;
  };
  audioReport: AudioQualityGateResult;
  summary: string;
}

const ACTION_PRIORITY: Record<PreRenderRepairAction, number> = {
  revise_scene_plan: 4,
  regenerate_scene_visual: 3,
  reframe_shot: 2,
  fix_logo_integration: 2,
  adjust_layout_typography: 1,
};

function mapValidationIssueToAction(code: CompositionValidationIssue['code']): PreRenderRepairAction {
  switch (code) {
    case 'DUPLICATE_LOGO_IN_SCENE':
    case 'LOGO_COVER_CROP_RISK':
    case 'TEXT_LOGO_OVERLAP':
      return 'fix_logo_integration';
    case 'ELEMENT_OUT_OF_BOUNDS':
    case 'TEXT_OVERLAP':
    case 'TEXT_METADATA_LEAK':
    case 'EXCESSIVE_ENDING_DURATION':
      return 'adjust_layout_typography';
    case 'WEAK_DARK_OPENING':
    case 'EMPTY_SCENE':
      return 'regenerate_scene_visual';
    default:
      return 'adjust_layout_typography';
  }
}

function isMediaVisualElement(el: MotionElement): boolean {
  if (el.type !== 'image' && el.type !== 'video') return false;
  const name = `${el.name || ''} ${el.slotId || ''} ${el.id || ''}`.toLowerCase();
  if (name.includes('logo') || name.includes('شعار')) return false;
  const src = (el.mediaUrl || el.src || '').trim();
  if (!src || src.startsWith('data:image/svg+xml')) return false;
  return true;
}

export class PreRenderSceneReviewer {
  /**
   * Executes a complete deterministic ($0 LLM) pre-render audit across composition layout,
   * cross-scene asset uniqueness, visual diversity, brand logo preservation, and audio balance.
   */
  public static review(params: {
    compiledProject: CompiledCreativeProject;
    plan?: CreativeProductionPlan | null;
    requestedDurationSec?: number;
    expectedBrandLogoUrl?: string;
    requireBrandLogoInClosingScene?: boolean;
    sceneVisualAudits?: Record<
      string,
      { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
    >;
  }): PreRenderReviewReport {
    const { compiledProject, plan } = params;
    const blockingIssues: PreRenderSceneIssue[] = [];
    const warnings: PreRenderSceneIssue[] = [];

    const compValidation = validateCompiledComposition(compiledProject, plan);
    const audioReport = auditCompiledAudioComposition({
      compiledProject,
      plan,
      requestedDurationSec:
        params.requestedDurationSec ??
        compiledProject.requestedDurationSec ??
        plan?.requestedDurationSec,
      maxDurationDeviationSec: 1.0,
      requireAllPlannedVoiceovers: true,
    });

    for (const err of compValidation.errors) {
      blockingIssues.push({
        sceneNumber: err.sceneNumber,
        sceneId: err.sceneId,
        code: err.code,
        severity: 'error',
        message: err.message,
        recommendedAction: mapValidationIssueToAction(err.code),
        elementIds: err.elementIds,
      });
    }

    for (const warn of compValidation.warnings) {
      const targetList = warn.code === 'TEXT_OVERLAP' || warn.code === 'TEXT_LOGO_OVERLAP'
        ? blockingIssues
        : warnings;
      targetList.push({
        sceneNumber: warn.sceneNumber,
        sceneId: warn.sceneId,
        code: warn.code,
        severity: targetList === blockingIssues ? 'error' : 'warning',
        message: warn.message,
        recommendedAction: mapValidationIssueToAction(warn.code),
        elementIds: warn.elementIds,
      });
    }

    // Track visual media uniqueness & opacity across scenes
    const seenPrimaryVisualUrls = new Map<string, number>();
    const scenes = compiledProject.scenes || [];
    const planScenes = plan?.scenes || [];

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const planScene = planScenes.find((ps) => ps.sceneId === sc.sceneId || ps.sceneNumber === sc.sceneNumber);
      const els = sc.document?.elements || [];

      // Check real visual presence and visibility
      const mediaEls = els.filter(isMediaVisualElement);
      const visibleMedia = mediaEls.filter((el) => (el.opacity ?? 1) >= 0.45);

      if (mediaEls.length > 0 && visibleMedia.length === 0) {
        blockingIssues.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'COLLAPSED_MEDIA_OPACITY',
          severity: 'error',
          message: `Scene #${sc.sceneNumber} binds a primary visual asset at collapsed opacity (< 0.45).`,
          recommendedAction: 'adjust_layout_typography',
          elementIds: mediaEls.map((e) => e.id),
        });
      }

      // Check duplicate hero/backdrop visual reuse across different scenes
      for (const media of mediaEls) {
        const key = (media.mediaUrl || media.src || '').trim();
        if (!key) continue;
        const firstSceneNum = seenPrimaryVisualUrls.get(key);
        if (firstSceneNum !== undefined && firstSceneNum !== sc.sceneNumber) {
          blockingIssues.push({
            sceneNumber: sc.sceneNumber,
            sceneId: sc.sceneId,
            code: 'DUPLICATE_VISUAL_ASSET_ACROSS_SCENES',
            severity: 'error',
            message: `Scene #${sc.sceneNumber} reuses the exact same visual asset as Scene #${firstSceneNum}.`,
            recommendedAction: 'regenerate_scene_visual',
            elementIds: [media.id],
          });
        } else if (firstSceneNum === undefined) {
          seenPrimaryVisualUrls.set(key, sc.sceneNumber);
        }
      }

      // Check repeated adjacent art direction / layout composition
      if (i > 0 && planScenes[i] && planScenes[i - 1]) {
        const prev = planScenes[i - 1];
        const curr = planScenes[i];
        const prevRole = prev.artDirection?.compositionRole;
        const currRole = curr.artDirection?.compositionRole;
        const prevNeg = prev.artDirection?.negativeSpaceZone;
        const currNeg = curr.artDirection?.negativeSpaceZone;
        if (prevRole && currRole && prevRole === currRole && prevNeg && currNeg && prevNeg === currNeg) {
          warnings.push({
            sceneNumber: sc.sceneNumber,
            sceneId: sc.sceneId,
            code: 'REPEATED_ADJACENT_COMPOSITION',
            severity: 'warning',
            message: `Scene #${sc.sceneNumber} repeats compositionRole="${currRole}" and negativeSpaceZone="${currNeg}" from Scene #${i}.`,
            recommendedAction: 'adjust_layout_typography',
          });
        }
      }

      // Check uploaded / required brand logo presence on logo-expecting or closing brand reveal scenes
      const expectsLogo =
        Boolean(
          planScene?.requiredAssets?.some(
            (r) => r.assetKind === 'brand_logo' || /logo|brand\s*mark|شعار/i.test(`${r.role} ${r.description}`)
          )
        ) ||
        planScene?.artDirection?.compositionRole === 'brand_reveal' ||
        (Boolean(params.requireBrandLogoInClosingScene || params.expectedBrandLogoUrl) && i === scenes.length - 1);

      if (expectsLogo) {
        const logoEls = els.filter(
          (e) =>
            e.type === 'image' &&
            /logo|شعار|brand\s*mark|brand_logo/i.test(`${e.name || ''} ${e.slotId || ''} ${e.id || ''}`) &&
            (e.opacity ?? 1) >= 0.7
        );
        if (logoEls.length === 0) {
          blockingIssues.push({
            sceneNumber: sc.sceneNumber,
            sceneId: sc.sceneId,
            code: 'MISSING_BRAND_LOGO',
            severity: 'error',
            message: `Scene #${sc.sceneNumber} expects the brand logo cleanly integrated, but no visible logo element was compiled.`,
            recommendedAction: 'fix_logo_integration',
          });
        }
      }

      // Check scene visual plate vision audit results (if vision inspection ran)
      const plateAudit = params.sceneVisualAudits?.[sc.sceneId];
      if (
        plateAudit &&
        (!plateAudit.passed ||
          plateAudit.hasBakedInText ||
          (typeof plateAudit.score === 'number' && plateAudit.score < 6))
      ) {
        blockingIssues.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'VISUAL_DEFECT_POLLUTED_PLATE',
          severity: 'error',
          message:
            plateAudit.reason ||
            `Scene #${sc.sceneNumber} visual plate failed quality inspection (baked-in text/blur or off-brief visual).`,
          recommendedAction: 'regenerate_scene_visual',
          elementIds: mediaEls.map((e) => e.id),
        });
      }
    }

    // Cross-scene repetition audit (flag duplicated adjacent visual concepts / headlines cleanly)
    if (planScenes.length >= 2) {
      const repetitionFindings = detectCrossSceneRepetition(planScenes, 0.65);
      for (const rep of repetitionFindings) {
        const isAdjacent = Math.abs(rep.sceneB.sceneNumber - rep.sceneA.sceneNumber) === 1;
        const isHighImpact = rep.field === 'headline' || rep.field === 'visualConcept';
        if (isAdjacent && isHighImpact) {
          warnings.push({
            sceneNumber: rep.sceneB.sceneNumber,
            sceneId: rep.sceneB.sceneId,
            code: rep.field === 'headline' ? 'REPEATED_ADJACENT_HEADLINE' : 'REPEATED_ADJACENT_VISUAL_CONCEPT',
            severity: 'warning',
            message: rep.message,
            recommendedAction: rep.field === 'headline' ? 'adjust_layout_typography' : 'revise_scene_plan',
          });
        }
      }
    }

    // Audio fatal errors count as project-level blockers
    for (const fatal of audioReport.fatalErrors) {
      blockingIssues.push({
        sceneNumber: 0,
        sceneId: 'master_audio',
        code: 'AUDIO_QUALITY_BLOCKER',
        severity: 'error',
        message: fatal,
        recommendedAction: 'adjust_layout_typography',
      });
    }
    for (const audioWarn of audioReport.warnings) {
      warnings.push({
        sceneNumber: 0,
        sceneId: 'master_audio',
        code: 'AUDIO_QUALITY_WARNING',
        severity: 'warning',
        message: audioWarn,
        recommendedAction: 'adjust_layout_typography',
      });
    }

    const recommendedRepairsByScene: Record<string, PreRenderRepairAction> = {};
    const failingSceneIds = new Set<string>();
    for (const issue of blockingIssues) {
      if (issue.sceneId && issue.sceneId !== 'master' && issue.sceneId !== 'master_audio') {
        failingSceneIds.add(issue.sceneId);
        const existing = recommendedRepairsByScene[issue.sceneId];
        if (!existing || ACTION_PRIORITY[issue.recommendedAction] > ACTION_PRIORITY[existing]) {
          recommendedRepairsByScene[issue.sceneId] = issue.recommendedAction;
        }
      }
    }

    const rawScore = Math.max(
      0,
      100 - blockingIssues.length * 18 - Math.min(25, warnings.length * 5)
    );
    const passed = blockingIssues.length === 0;
    const summary = passed
      ? `Pre-render audit passed (${scenes.length} scenes, audio VO ${audioReport.boundVoiceovers}/${audioReport.expectedVoiceovers}, score ${rawScore}/100).`
      : `Pre-render audit detected ${blockingIssues.length} blocking issue(s) across ${failingSceneIds.size} scene(s) (score ${rawScore}/100).`;

    return {
      passed,
      score: rawScore,
      blockingIssues,
      warnings,
      failingSceneIds: Array.from(failingSceneIds),
      recommendedRepairsByScene,
      compositionReport: {
        valid: compValidation.valid,
        errorCount: compValidation.errors.length,
        warningCount: compValidation.warnings.length,
      },
      audioReport,
      summary,
    };
  }
}
