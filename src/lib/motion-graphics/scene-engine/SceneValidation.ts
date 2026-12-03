/**
 * Muejam Studio — Procedural Scene Validation Engine
 *
 * Strictly validates generated MotionGraphicsDocuments for:
 * - Schema & contract completeness
 * - JSON serializability
 * - Canvas boundary safety (no clipped text/cards)
 * - Sibling overlap & collision detection across active time intervals
 * - Browser WebCodecs / Remotion export compatibility
 */

import { MotionElement, MotionGraphicsDocument } from '../types';
import { SceneValidationReport } from './types';

function rectsOverlap(a: MotionElement, b: MotionElement, tolerance = 2): boolean {
  const ax1 = a.x + tolerance;
  const ay1 = a.y + tolerance;
  const ax2 = a.x + a.width - tolerance;
  const ay2 = a.y + a.height - tolerance;

  const bx1 = b.x + tolerance;
  const by1 = b.y + tolerance;
  const bx2 = b.x + b.width - tolerance;
  const by2 = b.y + b.height - tolerance;

  return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
}

function intervalsOverlap(a: MotionElement, b: MotionElement): boolean {
  const aStart = a.startTime ?? 0;
  const aEnd = aStart + (a.duration ?? 0);
  const bStart = b.startTime ?? 0;
  const bEnd = bStart + (b.duration ?? 0);
  return aStart < bEnd && bStart < aEnd;
}

export class SceneValidation {
  public static validate(doc: MotionGraphicsDocument): SceneValidationReport {
    const errors: string[] = [];
    const warnings: string[] = [];

    // 1. Core contract checks
    if (!doc || doc.version !== '1.0') {
      errors.push('Invalid document version; expected "1.0".');
    }
    if (!doc.id || typeof doc.id !== 'string') {
      errors.push('Document must define a string id.');
    }
    if (!doc.width || doc.width < 320 || !doc.height || doc.height < 320) {
      errors.push(`Invalid composition dimensions: ${doc.width}x${doc.height}`);
    }
    if (!doc.fps || doc.fps <= 0 || !doc.duration || doc.duration <= 0) {
      errors.push(`Invalid timing contract: ${doc.duration}s @ ${doc.fps}fps`);
    }
    if (!Array.isArray(doc.elements) || doc.elements.length === 0) {
      errors.push('Document must contain at least one MotionElement.');
    }

    // 2. Serializability verification
    let isSerializable = true;
    try {
      const roundTrip = JSON.parse(JSON.stringify(doc));
      if (!roundTrip || roundTrip.id !== doc.id) {
        isSerializable = false;
        errors.push('JSON round-trip altered document structure.');
      }
    } catch (e: any) {
      isSerializable = false;
      errors.push(`Document is not JSON-serializable: ${e?.message || e}`);
    }

    // 3. Per-element geometry, timing, and WebCodecs checks
    let outOfBoundsCount = 0;
    const foregroundTextElements: MotionElement[] = [];
    const cardElements: MotionElement[] = [];

    for (const el of doc.elements || []) {
      const isAmbientGlow = el.groupId === 'background' && el.type === 'shape';

      if (el.width <= 0 || el.height <= 0) {
        errors.push(`Element "${el.id}" has non-positive size (${el.width}x${el.height}).`);
      }

      if ((el.startTime ?? 0) < 0 || (el.duration ?? 0) <= 0) {
        errors.push(`Element "${el.id}" has invalid active window (startTime=${el.startTime}, duration=${el.duration}).`);
      }

      if ((el.startTime ?? 0) >= doc.duration) {
        warnings.push(`Element "${el.id}" starts at or after scene end (${el.startTime}s >= ${doc.duration}s).`);
      }

      if (!isAmbientGlow) {
        if (
          el.x < 0 ||
          el.y < 0 ||
          el.x + el.width > doc.width + 1 ||
          el.y + el.height > doc.height + 1
        ) {
          outOfBoundsCount++;
          errors.push(
            `Element "${el.id}" exceeds canvas bounds [0..${doc.width}, 0..${doc.height}]: (${el.x}, ${el.y}, ${el.width}, ${el.height})`
          );
        }
      }

      if (el.type === 'text' || el.type === 'counter' || el.type === 'badge') {
        foregroundTextElements.push(el);
      } else if (el.type === 'card') {
        cardElements.push(el);
      }

      // WebCodecs unsupported CSS/runtime guards
      if ((el as any).style?.backdropFilter || (el.backdropBlur && el.backdropBlur > 0)) {
        warnings.push(`Element "${el.id}" uses backdrop-filter which WebCodecs HTML canvas omits.`);
      }
    }

    // 4. Overlap checks among foreground text/counters/badges and sibling cards
    let overlapConflicts = 0;

    for (let i = 0; i < foregroundTextElements.length; i++) {
      for (let j = i + 1; j < foregroundTextElements.length; j++) {
        const a = foregroundTextElements[i];
        const b = foregroundTextElements[j];
        if (intervalsOverlap(a, b) && rectsOverlap(a, b, 4)) {
          overlapConflicts++;
          errors.push(
            `Foreground overlap conflict between "${a.id}" (${a.x},${a.y},${a.width}x${a.height}) and "${b.id}" (${b.x},${b.y},${b.width}x${b.height}).`
          );
        }
      }
    }

    for (let i = 0; i < cardElements.length; i++) {
      for (let j = i + 1; j < cardElements.length; j++) {
        const a = cardElements[i];
        const b = cardElements[j];
        // Allow intentional nested child panels only if strictly different zIndex and one is fully backgrounded,
        // otherwise sibling cards at same zIndex or similar dimensions should never overlap.
        if (a.zIndex === b.zIndex && intervalsOverlap(a, b) && rectsOverlap(a, b, 4)) {
          overlapConflicts++;
          errors.push(`Sibling card overlap conflict between "${a.id}" and "${b.id}".`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      stats: {
        elementCount: (doc.elements || []).length,
        textElementCount: foregroundTextElements.length,
        overlapConflicts,
        outOfBoundsCount,
        isSerializable,
      },
    };
  }
}
