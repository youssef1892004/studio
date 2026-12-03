/**
 * Muejam Studio — Deterministic Post-Compile Composition Validator
 *
 * Performs zero-LLM-cost geometric, asset, continuity, and duration validation
 * on compiled MotionGraphicsDocuments before preview/export.
 */

import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { MotionElement } from '@/lib/motion-graphics/types';

export interface CompositionValidationIssue {
  sceneNumber: number;
  sceneId: string;
  code:
    | 'DUPLICATE_LOGO_IN_SCENE'
    | 'LOGO_COVER_CROP_RISK'
    | 'ELEMENT_OUT_OF_BOUNDS'
    | 'TEXT_OVERLAP'
    | 'TEXT_LOGO_OVERLAP'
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

    // 4. Opening scene visibility check (prevent weak/near-black opening)
    if (sc.sceneNumber === 1) {
      const brightForeground = els.some(
        (e) =>
          (e.type === 'text' || e.type === 'image' || e.type === 'video') &&
          (e.opacity ?? 1) >= 0.65 &&
          (e.startTime ?? 0) <= 0.45
      );
      if (!brightForeground) {
        warnings.push({
          sceneNumber: 1,
          sceneId: sc.sceneId,
          code: 'WEAK_DARK_OPENING',
          severity: 'warning',
          message: 'Scene #1 lacks a clearly visible foreground element within the first 0.45s.',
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
