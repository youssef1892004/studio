/**
 * Canonical Transform & Spatial Mathematics
 *
 * All coordinates operate in Composition World Space (Pixels).
 * Origin (0, 0) is top-left of the composition.
 * Position (x, y) specifies the exact composition pixel coordinate where the anchor point sits.
 */

import { CanonicalTransform, LayerFitMode } from './types';

export interface LegacyTransformInput {
  x?: number; // 0 - 100 percentage (center = 50)
  y?: number; // 0 - 100 percentage (center = 50)
  scale?: number; // scale multiplier
  rotation?: number; // degrees
  baseWidthPercent?: number; // percentage of container width
  baseHeightPercent?: number; // percentage of container height
  opacity?: number;
  fit?: LayerFitMode;
}

export class TransformEngine {
  /**
   * Generates a default Canonical Transform centered on the composition canvas.
   */
  public static createDefault(
    compositionWidth: number,
    compositionHeight: number,
    isBackground: boolean = false,
    fit: LayerFitMode = isBackground ? 'cover' : 'contain'
  ): CanonicalTransform {
    if (isBackground) {
      return {
        x: compositionWidth / 2,
        y: compositionHeight / 2,
        width: compositionWidth,
        height: compositionHeight,
        scaleX: 1.0,
        scaleY: 1.0,
        rotation: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1.0,
        fit: 'cover',
        isBackground: true,
      };
    }

    // Default layer: centered, 50% width of composition
    const defaultWidth = Math.round(compositionWidth * 0.5);
    const defaultHeight = Math.round(compositionHeight * 0.5);

    return {
      x: compositionWidth / 2,
      y: compositionHeight / 2,
      width: defaultWidth,
      height: defaultHeight,
      scaleX: 1.0,
      scaleY: 1.0,
      rotation: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      opacity: 1.0,
      fit,
      isBackground: false,
    };
  }

  /**
   * Normalizes legacy percentage-based transform into Canonical World Pixel Coordinates.
   *
   * @param legacy Raw transform from timeline state (x: 0-100%, y: 0-100%, scale: 1.0)
   * @param compositionWidth Output composition width in pixels
   * @param compositionHeight Output composition height in pixels
   * @param isBackground Whether this layer is the background fill layer
   * @param fallbackFit Fit mode
   */
  public static fromLegacy(
    legacy: LegacyTransformInput | undefined,
    compositionWidth: number,
    compositionHeight: number,
    isBackground: boolean = false,
    fallbackFit: LayerFitMode = isBackground ? 'cover' : 'contain'
  ): CanonicalTransform {
    if (!legacy) {
      return this.createDefault(compositionWidth, compositionHeight, isBackground, fallbackFit);
    }

    // Legacy default is (50%, 50%) center anchor
    const rawX = typeof legacy.x === 'number' && Number.isFinite(legacy.x) ? legacy.x : 50;
    const rawY = typeof legacy.y === 'number' && Number.isFinite(legacy.y) ? legacy.y : 50;
    const rawScale = typeof legacy.scale === 'number' && Number.isFinite(legacy.scale) ? legacy.scale : 1.0;
    const rawRotation = typeof legacy.rotation === 'number' && Number.isFinite(legacy.rotation) ? legacy.rotation : 0;
    const rawOpacity = typeof legacy.opacity === 'number' && Number.isFinite(legacy.opacity)
      ? Math.max(0, Math.min(1, legacy.opacity))
      : 1.0;

    const fit = legacy.fit || fallbackFit;

    if (isBackground) {
      // Background layers span full composition canvas with anchor at center
      // Any position offset shifts relative to center
      const posX = (rawX / 100) * compositionWidth;
      const posY = (rawY / 100) * compositionHeight;

      return {
        x: posX,
        y: posY,
        width: compositionWidth,
        height: compositionHeight,
        scaleX: rawScale,
        scaleY: rawScale,
        rotation: rawRotation,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: rawOpacity,
        fit: 'cover',
        isBackground: true,
      };
    }

    // Non-background layers
    const width = typeof legacy.baseWidthPercent === 'number' && Number.isFinite(legacy.baseWidthPercent)
      ? Math.round((legacy.baseWidthPercent / 100) * compositionWidth)
      : Math.round(compositionWidth * 0.5);

    const height = typeof legacy.baseHeightPercent === 'number' && Number.isFinite(legacy.baseHeightPercent)
      ? Math.round((legacy.baseHeightPercent / 100) * compositionHeight)
      : Math.round(compositionHeight * 0.5);

    const posX = Math.round((rawX / 100) * compositionWidth * 10000) / 10000;
    const posY = Math.round((rawY / 100) * compositionHeight * 10000) / 10000;

    return {
      x: posX,
      y: posY,
      width,
      height,
      scaleX: rawScale,
      scaleY: rawScale,
      rotation: rawRotation,
      anchorX: 0.5,
      anchorY: 0.5,
      opacity: rawOpacity,
      fit,
      isBackground: false,
    };
  }

  /**
   * Calculates the axis-aligned bounding box (AABB) in composition pixels.
   */
  public static getBoundingBox(transform: CanonicalTransform): {
    left: number;
    top: number;
    width: number;
    height: number;
  } {
    const scaledW = transform.width * transform.scaleX;
    const scaledH = transform.height * transform.scaleY;

    const left = transform.x - scaledW * transform.anchorX;
    const top = transform.y - scaledH * transform.anchorY;

    return {
      left,
      top,
      width: scaledW,
      height: scaledH,
    };
  }
}
