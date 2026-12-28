import type {
  CompiledCreativeProject,
  CompiledSceneResult,
} from '@/lib/creative-brain/compiler/types';
import type { CreativeColorPaletteSpec, CreativeProductionPlan } from '@/lib/creative-brain/types';
import { normalizeCreativeBrainPlan } from '@/lib/creative-plan-contract';
import type {
  MotionElement,
  MotionGraphicsBaseline,
  MotionGraphicsDocument,
  MotionKeyframe,
  MotionStyleTokens,
} from '@/lib/motion-graphics/types';
import type { ProjectAIMetadata } from '@/lib/types';

const round3 = (n: number): number => Number(n.toFixed(3));

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#000000').trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16) || 0;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function normalizePaletteFromPlan(raw?: Partial<CreativeColorPaletteSpec>): CreativeColorPaletteSpec {
  return {
    primary: raw?.primary || '#7C5CFF',
    secondary: raw?.secondary || '#00D9D9',
    accent: raw?.accent || '#FF6B3D',
    background: raw?.background || '#0A0A12',
    surface: raw?.surface || '#151522',
    textPrimary: raw?.textPrimary || '#F5F3FF',
    textMuted: raw?.textMuted || '#A8A3B8',
  };
}

/**
 * Checks whether a MotionGraphicsDocument's `baseline` snapshot is strictly identical
 * to the document's current active state (meaning the user has not hand-edited the document
 * away from its AI baseline, so `baseline` can be deterministically reconstructed by cloning).
 */
export function isBaselineIdenticalToDocument(doc?: MotionGraphicsDocument | null): boolean {
  if (!doc || !doc.baseline) return false;
  const b = doc.baseline;
  if ((b.backgroundColor ?? undefined) !== (doc.backgroundColor ?? undefined)) return false;
  if ((b.backgroundGradient ?? undefined) !== (doc.backgroundGradient ?? undefined)) return false;
  if ((b.backgroundType ?? undefined) !== (doc.backgroundType ?? undefined)) return false;
  if (typeof b.duration === 'number' && Math.abs(b.duration - doc.duration) > 1e-6) return false;
  return JSON.stringify(b.elements || []) === JSON.stringify(doc.elements || []);
}

export function buildBaselineFromDocument(doc: MotionGraphicsDocument): MotionGraphicsBaseline {
  return {
    backgroundColor: doc.backgroundColor,
    backgroundGradient: doc.backgroundGradient,
    backgroundType: doc.backgroundType,
    duration: doc.duration,
    elements: structuredClone(doc.elements || []),
  };
}

function shiftElementToMasterOffset(
  el: MotionElement,
  idPrefix: string,
  sceneOffsetSec: number,
  addStandardExitFade: boolean,
  exitFadeDurSec: number
): MotionElement {
  const cloned = structuredClone(el);
  if (!cloned.id.startsWith(idPrefix)) {
    cloned.id = `${idPrefix}${cloned.id}`;
  }
  if (cloned.parentId && !cloned.parentId.startsWith(idPrefix)) {
    cloned.parentId = `${idPrefix}${cloned.parentId}`;
  }
  if (cloned.motionGroup?.id && !cloned.motionGroup.id.startsWith(idPrefix)) {
    cloned.motionGroup = {
      ...cloned.motionGroup,
      id: `${idPrefix}${cloned.motionGroup.id}`,
    };
  }
  cloned.startTime = round3((cloned.startTime ?? 0) + sceneOffsetSec);

  if (Array.isArray(cloned.keyframes) && cloned.keyframes.length > 0) {
    cloned.keyframes = cloned.keyframes.map((kf: MotionKeyframe) => {
      if (kf.timeSpace === 'local') return kf;
      return {
        ...kf,
        id: kf.id && !kf.id.startsWith(idPrefix) ? `${idPrefix}${kf.id}` : kf.id,
        time: round3(kf.time + sceneOffsetSec),
      };
    });
  }

  if (cloned.animation?.continuous && Array.isArray((cloned.animation.continuous as any).beatTimesSec)) {
    (cloned.animation.continuous as any).beatTimesSec = (
      (cloned.animation.continuous as any).beatTimesSec as number[]
    ).map((t) => round3(t + sceneOffsetSec));
  }

  if (
    addStandardExitFade &&
    !cloned.parentId &&
    (cloned as any).role !== 'canvas_backdrop' &&
    (cloned as any).role !== 'fx_overlay' &&
    cloned.zIndex !== 0 &&
    !cloned.animation?.exit
  ) {
    cloned.animation = {
      ...(cloned.animation || {}),
      exit: {
        type: 'fade_out',
        duration: exitFadeDurSec,
        easing: 'easeInOutQuad',
      },
    };
  }

  return cloned;
}

/**
 * Deterministically stitches `masterDocument` from `compiled.scenes` (and optional `plan`).
 */
export function stitchMasterDocumentFromCompiledScenes(
  compiled: Pick<
    CompiledCreativeProject,
    | 'sourcePlanId'
    | 'title'
    | 'aspectRatio'
    | 'width'
    | 'height'
    | 'fps'
    | 'totalDurationSec'
    | 'textDirection'
    | 'modelAttribution'
    | 'scenes'
  >,
  plan?: CreativeProductionPlan | null
): MotionGraphicsDocument {
  const scenes: CompiledSceneResult[] = Array.isArray(compiled.scenes) ? compiled.scenes : [];
  const firstDoc = scenes[0]?.document;
  const planPalette = plan?.creativeDirection?.colorStrategy?.palette
    ? normalizePaletteFromPlan(plan.creativeDirection.colorStrategy.palette)
    : undefined;
  const palette = planPalette || normalizePaletteFromPlan(undefined);

  const styleTokens: MotionStyleTokens =
    planPalette || !firstDoc?.styleTokens
      ? {
          primaryColor: palette.primary,
          accentColor: palette.accent,
          backgroundColor: palette.background,
          textColor: palette.textPrimary,
          fontFamily:
            firstDoc?.styleTokens?.fontFamily ||
            (compiled.textDirection === 'rtl'
              ? 'Cairo, Tajawal, sans-serif'
              : 'Inter, Plus Jakarta Sans, sans-serif'),
          borderRadius: firstDoc?.styleTokens?.borderRadius ?? 16,
        }
      : structuredClone(firstDoc.styleTokens);

  const bgColor =
    plan?.creativeDirection?.colorStrategy?.palette?.background ||
    styleTokens.backgroundColor ||
    firstDoc?.backgroundColor ||
    '#0A0A12';
  const surfaceColor =
    plan?.creativeDirection?.colorStrategy?.palette?.surface ||
    '#151522';
  const masterBgGradient = `radial-gradient(circle at 50% 40%, ${hexToRgba(styleTokens.primaryColor || palette.primary, 0.14)} 0%, ${surfaceColor} 55%, ${bgColor} 100%)`;

  const masterElements: MotionElement[] = [];
  const masterCameraSegments: any[] = [];
  const masterCameraPulses: any[] = [];
  let cursorSec = 0;

  for (let idx = 0; idx < scenes.length; idx++) {
    const sc = scenes[idx];
    const scDoc = sc.document;
    const idPrefix = `sc${sc.sceneNumber}_`;
    const sceneDur = Math.max(0.1, Number(sc.durationSec || scDoc?.duration || 5));

    const hasSpecialTransOverlay = (scDoc?.elements || []).some((e) =>
      e.id.startsWith('fx_trans_') || e.id.startsWith(`${idPrefix}fx_trans_`)
    );
    const planScene = plan?.scenes?.find((p) => p.sceneId === sc.sceneId || p.sceneNumber === sc.sceneNumber);
    const bridgeHay = `${sc.transitionOut?.originalType || ''} ${planScene?.transitionToNext?.visualBridgeDescription || sc.transitionOut?.bridgeDescription || ''}`;
    const isHoldCard = /hold|end\s*card|no\s*further/i.test(bridgeHay);
    const transDur = Math.min(sc.transitionOut?.durationSec ?? 0.5, Math.max(0.22, sceneDur * 0.25));
    const exitFadeDur = Math.min(0.35, transDur);
    const addStandardExitFade = !hasSpecialTransOverlay && !isHoldCard;

    for (const el of scDoc?.elements || []) {
      masterElements.push(
        shiftElementToMasterOffset(el, idPrefix, cursorSec, addStandardExitFade, exitFadeDur)
      );
    }

    const rig = scDoc?.metadata?.cameraRig;
    if (rig?.segments && Array.isArray(rig.segments)) {
      for (const seg of rig.segments) {
        masterCameraSegments.push({
          ...seg,
          startSec: round3((seg.startSec ?? 0) + cursorSec),
          endSec: round3((seg.endSec ?? sceneDur) + cursorSec),
        });
      }
    }
    if (rig?.pulses && Array.isArray(rig.pulses)) {
      for (const pulse of rig.pulses) {
        masterCameraPulses.push({
          ...pulse,
          startSec: round3((pulse.startSec ?? 0) + cursorSec),
        });
      }
    }

    cursorSec = round3(cursorSec + sceneDur);
  }

  const totalDurationSec = Number(compiled.totalDurationSec || cursorSec || 5);
  const description = plan
    ? plan.creativeDirection?.overallCreativeConcept
    : firstDoc?.description || compiled.title;

  return {
    version: '1.0',
    id: `cb_master_${compiled.sourcePlanId}`,
    name: compiled.title,
    description,
    aspectRatio: compiled.aspectRatio,
    width: compiled.width,
    height: compiled.height,
    fps: compiled.fps,
    duration: totalDurationSec,
    backgroundColor: bgColor,
    backgroundGradient: masterBgGradient,
    backgroundType: 'gradient',
    styleTokens,
    elements: masterElements,
    metadata: {
      direction: compiled.textDirection,
      planId: compiled.sourcePlanId,
      isMasterStitch: true,
      sceneCount: scenes.length,
      model: compiled.modelAttribution?.returnedModel || 'deepseek-v4-pro',
      cameraRig: {
        enabled: true,
        parallaxByLayer: true,
        originXPercent: 50,
        originYPercent: 50,
        segments: masterCameraSegments,
        pulses: masterCameraPulses,
      },
    },
    baseline: {
      backgroundColor: bgColor,
      backgroundGradient: masterBgGradient,
      backgroundType: 'gradient',
      duration: totalDurationSec,
      elements: structuredClone(masterElements),
    },
  };
}

function areMasterDocumentsEquivalent(
  actual?: MotionGraphicsDocument | null,
  reconstructed?: MotionGraphicsDocument | null
): boolean {
  if (!actual || !reconstructed) return false;
  if (actual.width !== reconstructed.width || actual.height !== reconstructed.height) return false;
  if (Math.abs((actual.duration || 0) - (reconstructed.duration || 0)) > 1e-3) return false;
  if ((actual.backgroundColor || '') !== (reconstructed.backgroundColor || '')) return false;
  // Verify every element ID, geometry, text, keyframes, and animation matches
  if (JSON.stringify(actual.elements || []) !== JSON.stringify(reconstructed.elements || [])) {
    return false;
  }
  // If actual has a divergent baseline (user edited master then something else), preserve it
  if (actual.baseline && !isBaselineIdenticalToDocument(actual)) {
    return false;
  }
  return true;
}

/**
 * Compacts `CompiledCreativeProject` for database persistence by removing:
 * 1. `scenes[i].document.baseline` ONLY when identical to `scenes[i].document` (unedited scene).
 * 2. `masterDocument` ONLY when it is 100% deterministically reconstructible from `scenes` + `plan`
 *    (verified by comparing against `stitchMasterDocumentFromCompiledScenes` before omitting; if the
 *    user directly edited `masterDocument`, `masterDocument` is preserved and only its identical
 *    `.baseline` copy is stripped).
 * 3. `creativePlanContract` inside `compiledCreativeProject` ONLY when `plan` is available and
 *    `normalizeCreativeBrainPlan(plan, ...)` reproduces it identically.
 */
export function compactCompiledCreativeProjectForPersistence(
  compiled: CompiledCreativeProject | undefined | null,
  plan?: CreativeProductionPlan | null
): CompiledCreativeProject | undefined {
  if (!compiled || typeof compiled !== 'object') return undefined;

  const compactedScenes: CompiledSceneResult[] = (compiled.scenes || []).map((sc) => {
    if (!sc?.document) return sc;
    if (isBaselineIdenticalToDocument(sc.document)) {
      const { baseline: _omittedBaseline, ...docWithoutBaseline } = sc.document;
      return {
        ...sc,
        document: docWithoutBaseline as MotionGraphicsDocument,
      };
    }
    return sc;
  });

  const candidateBase: any = {
    ...compiled,
    scenes: compactedScenes,
  };

  // Verify whether masterDocument can be deterministically reconstructed bit-for-bit
  if (compiled.masterDocument && compactedScenes.length > 0) {
    const reconstructedMaster = stitchMasterDocumentFromCompiledScenes(
      {
        sourcePlanId: compiled.sourcePlanId,
        title: compiled.title,
        aspectRatio: compiled.aspectRatio,
        width: compiled.width,
        height: compiled.height,
        fps: compiled.fps,
        totalDurationSec: compiled.totalDurationSec,
        textDirection: compiled.textDirection,
        modelAttribution: compiled.modelAttribution,
        scenes: compactedScenes,
      },
      plan
    );

    if (areMasterDocumentsEquivalent(compiled.masterDocument, reconstructedMaster)) {
      delete candidateBase.masterDocument;
    } else if (isBaselineIdenticalToDocument(compiled.masterDocument)) {
      const { baseline: _omittedMasterBaseline, ...masterWithoutBaseline } = compiled.masterDocument;
      candidateBase.masterDocument = masterWithoutBaseline;
    }
  }

  // Verify whether embedded creativePlanContract is deterministically reconstructible from plan + scenes
  if (
    plan &&
    plan.planId === compiled.sourcePlanId &&
    compiled.creativePlanContract
  ) {
    const reconstructedContract = normalizeCreativeBrainPlan(plan, candidateBase as CompiledCreativeProject);
    if (JSON.stringify(reconstructedContract) === JSON.stringify(compiled.creativePlanContract)) {
      delete candidateBase.creativePlanContract;
    }
  }

  return candidateBase as CompiledCreativeProject;
}

/**
 * Reconstructs omitted `.baseline`, `masterDocument`, and `creativePlanContract` fields when
 * loading a persisted `CompiledCreativeProject` back into memory for editing and previewing.
 */
export function hydrateCompiledCreativeProjectFromPersistence(
  compiled: CompiledCreativeProject | undefined | null,
  plan?: CreativeProductionPlan | null
): CompiledCreativeProject | undefined {
  if (!compiled || typeof compiled !== 'object') return undefined;

  const hydratedScenes: CompiledSceneResult[] = (compiled.scenes || []).map((sc) => {
    if (!sc?.document) return sc;
    if (sc.document.baseline && Array.isArray(sc.document.baseline.elements)) {
      return sc;
    }
    return {
      ...sc,
      document: {
        ...sc.document,
        baseline: buildBaselineFromDocument(sc.document),
      },
    };
  });

  let hydratedMaster: MotionGraphicsDocument;
  if (compiled.masterDocument && Array.isArray(compiled.masterDocument.elements)) {
    hydratedMaster = compiled.masterDocument.baseline
      ? compiled.masterDocument
      : {
          ...compiled.masterDocument,
          baseline: buildBaselineFromDocument(compiled.masterDocument),
        };
  } else {
    hydratedMaster = stitchMasterDocumentFromCompiledScenes(
      {
        sourcePlanId: compiled.sourcePlanId,
        title: compiled.title,
        aspectRatio: compiled.aspectRatio,
        width: compiled.width,
        height: compiled.height,
        fps: compiled.fps,
        totalDurationSec: compiled.totalDurationSec,
        textDirection: compiled.textDirection,
        modelAttribution: compiled.modelAttribution,
        scenes: hydratedScenes,
      },
      plan
    );
  }

  const hydratedBase: CompiledCreativeProject = {
    ...compiled,
    scenes: hydratedScenes,
    masterDocument: hydratedMaster,
  };

  if (!hydratedBase.creativePlanContract && plan && plan.planId === hydratedBase.sourcePlanId) {
    return {
      ...hydratedBase,
      creativePlanContract: normalizeCreativeBrainPlan(plan, hydratedBase),
    };
  }

  return hydratedBase;
}

interface CompactMetadataCacheEntry {
  compiledRef: CompiledCreativeProject;
  planRef: CreativeProductionPlan | null;
  masterRef: MotionGraphicsDocument | undefined;
  contractRef: CompiledCreativeProject['creativePlanContract'];
  sceneDocRefs: Array<MotionGraphicsDocument | undefined>;
  shallowKeys: string[];
  shallowValues: unknown[];
  compacted: ProjectAIMetadata;
}

const compactProjectAiMetadataMemo = new WeakMap<ProjectAIMetadata, CompactMetadataCacheEntry>();

function isCompactCacheValid(
  aiMetadata: ProjectAIMetadata,
  entry: CompactMetadataCacheEntry
): boolean {
  const compiled = aiMetadata.compiledCreativeProject;
  if (!compiled || compiled !== entry.compiledRef) return false;
  if ((aiMetadata.creativeProductionPlan || null) !== entry.planRef) return false;
  if (compiled.masterDocument !== entry.masterRef) return false;
  if (compiled.creativePlanContract !== entry.contractRef) return false;

  const scenes = compiled.scenes || [];
  if (scenes.length !== entry.sceneDocRefs.length) return false;
  for (let i = 0; i < scenes.length; i++) {
    if (scenes[i]?.document !== entry.sceneDocRefs[i]) return false;
  }

  const keys = Object.keys(aiMetadata);
  if (keys.length !== entry.shallowKeys.length) return false;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== entry.shallowKeys[i]) return false;
    if ((aiMetadata as Record<string, unknown>)[keys[i]] !== entry.shallowValues[i]) return false;
  }
  return true;
}

/**
 * Compacts `ProjectAIMetadata` prior to network transmission or PostgreSQL JSONB storage.
 * Leaves all non-Creative-Brain metadata keys 100% untouched.
 * Memoized via WeakMap on immutable references so repeated autosave dirty checks and
 * TimelineSaveController snapshot passes avoid redundant master-document stitching/cloning.
 */
export function compactProjectAiMetadataForPersistence(
  aiMetadata: ProjectAIMetadata | undefined | null
): ProjectAIMetadata | undefined {
  if (!aiMetadata || typeof aiMetadata !== 'object') return undefined;
  if (!aiMetadata.compiledCreativeProject) return aiMetadata;

  const cached = compactProjectAiMetadataMemo.get(aiMetadata);
  if (cached && isCompactCacheValid(aiMetadata, cached)) {
    return cached.compacted;
  }

  const plan = aiMetadata.creativeProductionPlan || null;
  const compiled = aiMetadata.compiledCreativeProject;
  const compactedCompiled = compactCompiledCreativeProjectForPersistence(compiled, plan);

  const result: ProjectAIMetadata = {
    ...aiMetadata,
    compiledCreativeProject: compactedCompiled,
  };

  const keys = Object.keys(aiMetadata);
  const entry: CompactMetadataCacheEntry = {
    compiledRef: compiled,
    planRef: plan,
    masterRef: compiled.masterDocument,
    contractRef: compiled.creativePlanContract,
    sceneDocRefs: (compiled.scenes || []).map((s) => s?.document),
    shallowKeys: keys,
    shallowValues: keys.map((k) => (aiMetadata as Record<string, unknown>)[k]),
    compacted: result,
  };
  compactProjectAiMetadataMemo.set(aiMetadata, entry);

  // Also memoize the already-compacted output so idempotent re-compaction is O(1)
  if (compactedCompiled) {
    const resultKeys = Object.keys(result);
    compactProjectAiMetadataMemo.set(result, {
      compiledRef: compactedCompiled,
      planRef: plan,
      masterRef: compactedCompiled.masterDocument,
      contractRef: compactedCompiled.creativePlanContract,
      sceneDocRefs: (compactedCompiled.scenes || []).map((s) => s?.document),
      shallowKeys: resultKeys,
      shallowValues: resultKeys.map((k) => (result as Record<string, unknown>)[k]),
      compacted: result,
    });
  }

  return result;
}

/**
 * Hydrates `ProjectAIMetadata` after reading `blocks_json` from PostgreSQL or server conflict responses.
 */
export function hydrateProjectAiMetadataFromPersistence(
  aiMetadata: ProjectAIMetadata | undefined | null
): ProjectAIMetadata | undefined {
  if (!aiMetadata || typeof aiMetadata !== 'object') return undefined;
  if (!aiMetadata.compiledCreativeProject) return aiMetadata;

  const plan = aiMetadata.creativeProductionPlan || null;
  const hydratedCompiled = hydrateCompiledCreativeProjectFromPersistence(
    aiMetadata.compiledCreativeProject,
    plan
  );

  return {
    ...aiMetadata,
    compiledCreativeProject: hydratedCompiled,
  };
}
