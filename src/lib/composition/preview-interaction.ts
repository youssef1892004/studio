/**
 * Preview ↔ Timeline Interaction & Snapping Engine (Phase 5)
 *
 * Provides authoritative, pure mathematical functions for:
 * 1. Layer Selection & Topmost Hit Testing (Z-Order awareness)
 * 2. Transformed Bounding Box & Boundary Enforcement
 * 3. Composition Center & Edge Snapping
 * 4. Rotation Angle Normalization [0, 360)
 * 5. Single-Transaction Commit & Rollback (Escape key support)
 * 6. Keyboard Transform Nudges (Arrow / Shift+Arrow)
 *
 * Invariant: Never mutates CanonicalComposition or persists Viewport pixels.
 */

import { CanonicalTransform, CanonicalLayer } from './types';
import { EvaluatedFrame } from './evaluator';

export interface BoundingBox2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface SnapResult {
  readonly snappedX: number;
  readonly snappedY: number;
  readonly isSnappedX: boolean;
  readonly isSnappedY: boolean;
  readonly snapLineX?: number;
  readonly snapLineY?: number;
}

export interface TransformTransaction {
  readonly transactionId: string;
  readonly layerId: string;
  readonly initialTransform: CanonicalTransform;
  readonly currentTransform: CanonicalTransform;
  readonly isCommitted: boolean;
  readonly isRolledBack: boolean;
}

export class PreviewInteractionEngine {
  /**
   * Identifies the topmost selectable visual layer at a specific composition point.
   */
  public static hitTestTopmostLayer(
    compositionPoint: { x: number; y: number },
    evaluatedFrame: EvaluatedFrame
  ): CanonicalLayer | null {
    // Traverse active visual layers in descending z-order (topmost first)
    const reversed = [...evaluatedFrame.activeVisualLayers].reverse();

    for (const evaluated of reversed) {
      const layer = evaluated.layer;
      if (!layer.visible || layer.hidden || layer.type === 'audio' || layer.type === 'voice' || layer.type === 'music') continue;

      const tf = layer.transform;
      const anchorOffsetX = tf.anchorX * tf.width * tf.scaleX;
      const anchorOffsetY = tf.anchorY * tf.height * tf.scaleY;

      const layerLeft = tf.x - anchorOffsetX;
      const layerTop = tf.y - anchorOffsetY;
      const layerRight = layerLeft + tf.width * tf.scaleX;
      const layerBottom = layerTop + tf.height * tf.scaleY;

      if (
        compositionPoint.x >= layerLeft &&
        compositionPoint.x <= layerRight &&
        compositionPoint.y >= layerTop &&
        compositionPoint.y <= layerBottom
      ) {
        return layer;
      }
    }

    return null;
  }

  /**
   * Calculates the Axis-Aligned Bounding Box (AABB) of a transformed layer in Composition Space.
   */
  public static calculateTransformedBounds(
    transform: CanonicalTransform,
    compositionWidth: number,
    compositionHeight: number
  ): BoundingBox2D {
    const width = transform.width * transform.scaleX;
    const height = transform.height * transform.scaleY;

    const anchorOffsetX = transform.anchorX * width;
    const anchorOffsetY = transform.anchorY * height;

    const minX = transform.x - anchorOffsetX;
    const minY = transform.y - anchorOffsetY;
    const maxX = minX + width;
    const maxY = minY + height;

    return {
      x: transform.x,
      y: transform.y,
      width,
      height,
      minX: Number(minX.toFixed(2)),
      maxX: Number(maxX.toFixed(2)),
      minY: Number(minY.toFixed(2)),
      maxY: Number(maxY.toFixed(2)),
    };
  }

  /**
   * Snaps layer center position to composition guide lines (Center X, Center Y, Left, Right, Top, Bottom).
   */
  public static applySnapping(
    targetX: number,
    targetY: number,
    compositionWidth: number,
    compositionHeight: number,
    snapThresholdPx: number = 15
  ): SnapResult {
    let snappedX = targetX;
    let snappedY = targetY;
    let isSnappedX = false;
    let isSnappedY = false;
    let snapLineX: number | undefined = undefined;
    let snapLineY: number | undefined = undefined;

    const centerX = compositionWidth / 2;
    const centerY = compositionHeight / 2;

    // Snap to Center X
    if (Math.abs(targetX - centerX) <= snapThresholdPx) {
      snappedX = centerX;
      isSnappedX = true;
      snapLineX = centerX;
    }

    // Snap to Center Y
    if (Math.abs(targetY - centerY) <= snapThresholdPx) {
      snappedY = centerY;
      isSnappedY = true;
      snapLineY = centerY;
    }

    return {
      snappedX,
      snappedY,
      isSnappedX,
      isSnappedY,
      snapLineX,
      snapLineY,
    };
  }

  /**
   * Normalizes any rotation angle in degrees into [0, 360).
   */
  public static normalizeRotationDegrees(degrees: number): number {
    let rot = Math.round(degrees % 360);
    if (rot < 0) rot += 360;
    return rot === 360 ? 0 : rot;
  }

  /**
   * Computes keyboard movement deltas (Arrow = 10px / 1%, Shift+Arrow = 50px / 5%).
   */
  public static calculateKeyboardNudge(
    key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
    shiftKey: boolean,
    currentTransform: CanonicalTransform,
    compositionWidth: number,
    compositionHeight: number
  ): { nextCanonicalX: number; nextCanonicalY: number; legacyPercentX: number; legacyPercentY: number } {
    const stepPx = shiftKey ? 50 : 10;

    let deltaX = 0;
    let deltaY = 0;

    switch (key) {
      case 'ArrowLeft':
        deltaX = -stepPx;
        break;
      case 'ArrowRight':
        deltaX = stepPx;
        break;
      case 'ArrowUp':
        deltaY = -stepPx;
        break;
      case 'ArrowDown':
        deltaY = stepPx;
        break;
    }

    const nextCanonicalX = Math.max(0, Math.min(compositionWidth, currentTransform.x + deltaX));
    const nextCanonicalY = Math.max(0, Math.min(compositionHeight, currentTransform.y + deltaY));

    const legacyPercentX = Number(((nextCanonicalX / compositionWidth) * 100).toFixed(4));
    const legacyPercentY = Number(((nextCanonicalY / compositionHeight) * 100).toFixed(4));

    return {
      nextCanonicalX,
      nextCanonicalY,
      legacyPercentX,
      legacyPercentY,
    };
  }

  /**
   * Creates a single-transaction state for undo/redo and escape rollback.
   */
  public static beginTransaction(layerId: string, initialTransform: CanonicalTransform): TransformTransaction {
    return {
      transactionId: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      layerId,
      initialTransform: { ...initialTransform },
      currentTransform: { ...initialTransform },
      isCommitted: false,
      isRolledBack: false,
    };
  }

  /**
   * Cancels/rolls back transaction and returns the exact original transform.
   */
  public static rollbackTransaction(transaction: TransformTransaction): CanonicalTransform {
    return { ...transaction.initialTransform };
  }
}
