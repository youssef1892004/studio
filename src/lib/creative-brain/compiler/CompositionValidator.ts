/**
 * Muejam Studio — Deterministic Post-Compile Composition Validator
 *
 * Performs zero-LLM-cost geometric, asset, continuity, and duration validation
 * on compiled MotionGraphicsDocuments before preview/export.
 */

import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { MotionElement } from '@/lib/motion-graphics/types';
import { detectLeakedMetadataCopy } from '@/lib/creative-brain/compiler/copy-sanitizer';
import { isClosingRole, normalizePacingRole, resolvePacingProfile } from '@/lib/creative-brain/pacing-engine';

export interface CompositionValidationIssue {
  sceneNumber: number;
  sceneId: string;
  code:
    | 'DUPLICATE_LOGO_IN_SCENE'
    | 'LOGO_COVER_CROP_RISK'
    | 'ELEMENT_OUT_OF_BOUNDS'
    | 'TEXT_OVERLAP'
    | 'TEXT_LOGO_OVERLAP'
    | 'TEXT_METADATA_LEAK'
    | 'EXCESSIVE_ENDING_DURATION'
    | 'WEAK_DARK_OPENING'
    | 'DURATION_DEVIATION'
    | 'EMPTY_SCENE'
    | 'STATIC_SCENE_MOTION_WARNING';
  severity: 'error' | 'warning';
  message: string;
  elementIds?: string[];
}

export interface CompositionValidationReport {
  valid: boolean;
  errors: CompositionValidationIssue[];
  warnings: CompositionValidationIssue[];
  checkedScenes: number;
}

function boxesIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 2
): boolean {
  return !(
    a.x + a.w - pad <= b.x ||
    b.x + b.w - pad <= a.x ||
    a.y + a.h - pad <= b.y ||
    b.y + b.h - pad <= a.y
  );
}

function isLogoElement(el: MotionElement): boolean {
  if (el.type !== 'image') return false;
  return /logo|شعار|brand\s*mark|brand_logo/i.test(`${el.name || ''} ${el.slotId || ''}`);
}

export function validateCompiledComposition(
  compiled: CompiledCreativeProject,
  plan?: CreativeProductionPlan | null
): CompositionValidationReport {
  const errors: CompositionValidationIssue[] = [];
  const warnings: CompositionValidationIssue[] = [];
  const canvasW = compiled.width || 1920;
  const canvasH = compiled.height || 1080;

  for (const sc of compiled.scenes || []) {
    const els = sc.document?.elements || [];
    if (els.length === 0) {
      errors.push({
        sceneNumber: sc.sceneNumber,
        sceneId: sc.sceneId,
        code: 'EMPTY_SCENE',
        severity: 'error',
        message: `Scene #${sc.sceneNumber} compiled with 0 elements.`,
      });
      continue;
    }

    // 1. Check duplicate logos or cover-cropped logos within the same scene
    const logoElements = els.filter(isLogoElement);
    const seenLogoSrcs = new Set<string>();
    for (const logo of logoElements) {
      const src = (logo.mediaUrl || logo.src || '').trim();
      if (src && seenLogoSrcs.has(src)) {
        errors.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'DUPLICATE_LOGO_IN_SCENE',
          severity: 'error',
          message: `Scene #${sc.sceneNumber} renders the same logo asset more than once.`,
          elementIds: [logo.id],
        });
      }
      if (src) seenLogoSrcs.add(src);

      if (logo.mediaFit === 'cover') {
        errors.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'LOGO_COVER_CROP_RISK',
          severity: 'error',
          message: `Logo "${logo.name || logo.id}" uses mediaFit="cover" which can crop brand marks; expected "contain".`,
          elementIds: [logo.id],
        });
      }
    }

    // 2. Check safe-margin / canvas bounds for text and logo elements
    const textElements = els.filter((e) => e.type === 'text' && (e.opacity ?? 1) > 0);
    for (const el of [...textElements, ...logoElements]) {
      const x = Number(el.x) || 0;
      const y = Number(el.y) || 0;
      const w = Number(el.width) || 0;
      const h = Number(el.height) || 0;
      if (x < -4 || y < -4 || x + w > canvasW + 4 || y + h > canvasH + 4) {
        warnings.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'ELEMENT_OUT_OF_BOUNDS',
          severity: 'warning',
          message: `Element "${el.name || el.id}" in Scene #${sc.sceneNumber} extends beyond canvas bounds (${x},${y},${w}x${h} vs ${canvasW}x${canvasH}).`,
          elementIds: [el.id],
        });
      }
    }

    // 3. Check text-vs-text and text-vs-logo overlaps (overlapping in both space and time)
    for (let i = 0; i < textElements.length; i++) {
      const a = textElements[i];
      const aStart = a.startTime ?? 0;
      const aEnd = aStart + (a.duration ?? sc.durationSec);
      const aBox = { x: a.x || 0, y: a.y || 0, w: a.width || 0, h: a.height || 0 };

      for (let j = i + 1; j < textElements.length; j++) {
        const b = textElements[j];
        const bStart = b.startTime ?? 0;
        const bEnd = bStart + (b.duration ?? sc.durationSec);
        if (Math.min(aEnd, bEnd) - Math.max(aStart, bStart) <= 0.1) continue;
        const bBox = { x: b.x || 0, y: b.y || 0, w: b.width || 0, h: b.height || 0 };
        if (boxesIntersect(aBox, bBox, 4)) {
          warnings.push({
            sceneNumber: sc.sceneNumber,
            sceneId: sc.sceneId,
            code: 'TEXT_OVERLAP',
            severity: 'warning',
            message: `Text elements "${a.id}" and "${b.id}" overlap in Scene #${sc.sceneNumber}.`,
            elementIds: [a.id, b.id],
          });
        }
      }

      for (const logo of logoElements) {
        const lBox = { x: logo.x || 0, y: logo.y || 0, w: logo.width || 0, h: logo.height || 0 };
        if (boxesIntersect(aBox, lBox, 4)) {
          warnings.push({
            sceneNumber: sc.sceneNumber,
            sceneId: sc.sceneId,
            code: 'TEXT_LOGO_OVERLAP',
            severity: 'warning',
            message: `Text "${a.id}" overlaps logo "${logo.id}" in Scene #${sc.sceneNumber}.`,
            elementIds: [a.id, logo.id],
          });
        }
      }
    }

    // 3B. Audience-facing copy hygiene check (catch internal metadata / timingBeat / technical ID leaks)
    const copyBearingElements = els.filter(
      (e) => (e.type === 'text' || e.type === 'badge' || e.type === 'card') && (e.opacity ?? 1) > 0
    );
    for (const el of copyBearingElements) {
      const rawCopy = String(el.text ?? el.content ?? '').trim();
      if (!rawCopy) continue;
      const isWordmark =
        (el as unknown as { role?: string }).role === 'brand_wordmark' ||
        /brand_wordmark/i.test(el.id || '');
      const sourceKind = isWordmark
        ? 'brand_wordmark'
        : el.type === 'badge'
          ? 'badge'
          : el.type === 'card'
            ? 'ui_card'
            : /subtext|supporting/i.test(el.id || '')
              ? 'supporting_copy'
              : 'headline';
      const leakCheck = detectLeakedMetadataCopy(rawCopy, {
        language: plan?.language,
        direction: compiled.textDirection,
        sourceKind,
      });
      if (leakCheck.leaked) {
        errors.push({
          sceneNumber: sc.sceneNumber,
          sceneId: sc.sceneId,
          code: 'TEXT_METADATA_LEAK',
          severity: 'error',
          message: `Element "${el.id}" in Scene #${sc.sceneNumber} leaks internal metadata/boilerplate ("${rawCopy.slice(0, 60)}"): ${leakCheck.reasons.join(', ')}.`,
          elementIds: [el.id],
        });
      }
    }

    // 4. Opening scene t = 0.0s visibility check (prevent black/empty opening frames)
    if (sc.sceneNumber === 1) {
      const visibleOpeningForeground = els.some((e) => {
        if (!['text', 'image', 'video', 'card', 'shape'].includes(e.type)) return false;
        const idLower = (e.id || '').toLowerCase();
        // Exclude full-canvas backdrop / scrim rectangles — require a real focal foreground element
        if (idLower.includes('backdrop_') || idLower.includes('scrim_')) return false;
        const start = e.startTime ?? 0;
        if (start > 0.15) return false;
        const baseOpacity = e.opacity ?? 1;
        const entType = e.animation?.entrance?.type;
        const ent = e.animation?.entrance as
          | { initialOpacity?: number; params?: { initialOpacity?: number } }
          | undefined;
        const entInitOpacity =
          typeof ent?.initialOpacity === 'number'
            ? ent.initialOpacity
            : ent?.params?.initialOpacity;
        const effectiveT0Opacity =
          start > 0
            ? baseOpacity
            : typeof entInitOpacity === 'number'
              ? baseOpacity * entInitOpacity
              : entType === 'fade_in'
                ? 0
                : baseOpacity;
        return effectiveT0Opacity >= 0.75;
      });
      if (!visibleOpeningForeground) {
        errors.push({
          sceneNumber: 1,
          sceneId: sc.sceneId,
          code: 'WEAK_DARK_OPENING',
          severity: 'error',
          message:
            'Scene #1 lacks a clearly visible foreground element at t <= 0.15s with opacity >= 0.75 (risk of black/empty opening frame).',
        });
      }
    }

    // 4B. Motion richness check (detect accidentally static image+text scenes)
    const hasProceduralMotion = els.some((e) => e.type === 'procedural_fx');
    const hasVideoMotion = els.some((e) => e.type === 'video');
    const hasElementKeyframes = els.some((e) => Array.isArray(e.keyframes) && e.keyframes.length > 0);
    const rig = sc.document?.metadata?.cameraRig;
    const camScaleDelta = rig
      ? Math.abs((rig.endScale ?? 1) - (rig.startScale ?? 1))
      : 0;
    const camTransDelta = rig
      ? Math.abs(rig.endXPercent ?? 0) + Math.abs(rig.endYPercent ?? 0)
      : 0;
    if (!hasProceduralMotion && !hasVideoMotion && !hasElementKeyframes && camScaleDelta < 0.03 && camTransDelta < 0.5) {
      warnings.push({
        sceneNumber: sc.sceneNumber,
        sceneId: sc.sceneId,
        code: 'STATIC_SCENE_MOTION_WARNING',
        severity: 'warning',
        message: `Scene #${sc.sceneNumber} has minimal motion (0 procedural_fx layers, 0 videos, 0 keyframes, and near-static camera).`,
      });
    }
  }

  // 4C. Format-aware closing / CTA ending duration check (via resolvePacingProfile, never universal short-form caps)
  const compiledScenes = compiled.scenes || [];
  if (compiledScenes.length >= 2) {
    const lastScene = compiledScenes[compiledScenes.length - 1];
    const lastPlanScene = plan?.scenes?.[plan.scenes.length - 1];
    const isClosingOrBrand =
      isClosingRole(
        normalizePacingRole(lastScene.narrativeRole, compiledScenes.length - 1, compiledScenes.length)
      ) ||
      lastPlanScene?.artDirection?.compositionRole === 'brand_reveal' ||
      lastPlanScene?.layoutArchetype === 'brand_lockup' ||
      lastPlanScene?.visualExecutionMode === 'brand_lockup_reveal';
    if (isClosingOrBrand) {
      const totalDur = Math.max(5, compiled.totalDurationSec || plan?.totalDurationSec || 30);
      const profile = resolvePacingProfile({
        totalDurationSec: totalDur,
        aspectRatio: compiled.aspectRatio || plan?.aspectRatio,
        platform: plan?.platform,
        creativeIntent: plan?.creativeIntent,
        language: plan?.language,
        hasVoiceover: Boolean(lastScene.audioSpec?.narration?.hasVoiceover),
      });
      const voDur = lastScene.audioSpec?.narration?.measuredDurationSec || 0;
      // Allow VO-driven closing scenes plus generous tolerance so long-form / brand films are never over-penalized
      const allowedEndingSec = Math.max(profile.ctaMaxSec + 1.5, voDur > 0 ? voDur + 0.8 : 0);
      if (lastScene.durationSec > allowedEndingSec) {
        warnings.push({
          sceneNumber: lastScene.sceneNumber,
          sceneId: lastScene.sceneId,
          code: 'EXCESSIVE_ENDING_DURATION',
          severity: 'warning',
          message: `Closing Scene #${lastScene.sceneNumber} (${lastScene.durationSec.toFixed(2)}s) exceeds ${profile.profileName} ending budget (${allowedEndingSec.toFixed(2)}s for ${totalDur.toFixed(1)}s ${compiled.aspectRatio || '16:9'}).`,
        });
      }
    }
  }

  // 5. Requested duration tolerance check
  const targetDurSec = plan?.requestedDurationSec ?? plan?.totalDurationSec;
  if (targetDurSec) {
    const dev = Math.abs((compiled.totalDurationSec || 0) - targetDurSec);
    if (dev > 1.0) {
      errors.push({
        sceneNumber: 0,
        sceneId: 'master',
        code: 'DURATION_DEVIATION',
        severity: 'error',
        message: `Master duration ${compiled.totalDurationSec}s deviates from requested ${targetDurSec}s by ${dev.toFixed(2)}s.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedScenes: (compiled.scenes || []).length,
  };
}
