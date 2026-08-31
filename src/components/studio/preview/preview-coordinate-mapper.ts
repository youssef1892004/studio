/**
 * Interactive Preview ↔ Viewport Coordinate Mapper (Phase 5)
 *
 * Provides authoritative bidirectional coordinate and delta mappings between
 * Viewport Display Space (CSS pixels) and Composition World Space (Pixels).
 *
 * Invariants:
 * - Viewport zoom/pan/DPR NEVER alters Canonical Composition coordinates.
 * - Pointer deltas are cleanly scaled by effectiveScale.
 * - Legacy percentage conversions are purely computed at the commit boundary.
 */

import { AdaptiveViewportState } from '@/lib/composition/adaptive-viewport';
import { CanonicalTransform } from '@/lib/composition/types';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface DragDeltaResult {
  /** Delta in Composition World Pixels */
  readonly deltaCompositionX: number;
  readonly deltaCompositionY: number;
  /** New canonical X in composition pixels */
  readonly nextCanonicalX: number;
  /** New canonical Y in composition pixels */
  readonly nextCanonicalY: number;
  /** Legacy percentage X [0 - 100] for backward compatibility */
  readonly legacyPercentX: number;
  /** Legacy percentage Y [0 - 100] for backward compatibility */
  readonly legacyPercentY: number;
}

export class PreviewCoordinateMapper {
  /**
   * Maps a viewport pointer delta (dx, dy in CSS pixels) into Composition World Pixels and legacy percentages.
   */
  public static mapPointerDelta(
    viewportDelta: Point2D,
    initialCanonicalTransform: CanonicalTransform,
    compositionDimensions: { width: number; height: number },
    viewportState: AdaptiveViewportState
  ): DragDeltaResult {
    const scale = Math.max(0.0001, viewportState.effectiveScale);
    const compW = Math.max(1, compositionDimensions.width);
    const compH = Math.max(1, compositionDimensions.height);

    // 1. Convert viewport delta (CSS px) -> Composition Space (Pixels)
    const deltaCompX = viewportDelta.x / scale;
    const deltaCompY = viewportDelta.y / scale;

    // 2. Compute new canonical coordinates
    let nextCompX = initialCanonicalTransform.x + deltaCompX;
    let nextCompY = initialCanonicalTransform.y + deltaCompY;

    // Prevent NaN / Infinity
    if (!Number.isFinite(nextCompX)) nextCompX = compW / 2;
    if (!Number.isFinite(nextCompY)) nextCompY = compH / 2;

    // 3. Compute legacy percentage coordinates (0 - 100)
    const legacyX = Number(((nextCompX / compW) * 100).toFixed(4));
    const legacyY = Number(((nextCompY / compH) * 100).toFixed(4));

    return {
      deltaCompositionX: deltaCompX,
      deltaCompositionY: deltaCompY,
      nextCanonicalX: Number(nextCompX.toFixed(2)),
      nextCanonicalY: Number(nextCompY.toFixed(2)),
      legacyPercentX: legacyX,
      legacyPercentY: legacyY,
    };
  }

  /**
   * Converts a Composition World Point (x, y) to Viewport CSS coordinates.
   */
  public static compositionToViewport(
    compositionPoint: Point2D,
    viewportState: AdaptiveViewportState
  ): Point2D {
    return {
      x: compositionPoint.x * viewportState.effectiveScale + viewportState.offsetX,
      y: compositionPoint.y * viewportState.effectiveScale + viewportState.offsetY,
    };
  }

  /**
   * Converts a Viewport CSS Point (x, y) to Composition World coordinates.
   */
  public static viewportToComposition(
    viewportPoint: Point2D,
    viewportState: AdaptiveViewportState
  ): Point2D {
    const scale = Math.max(0.0001, viewportState.effectiveScale);
    return {
      x: (viewportPoint.x - viewportState.offsetX) / scale,
      y: (viewportPoint.y - viewportState.offsetY) / scale,
    };
  }
}
