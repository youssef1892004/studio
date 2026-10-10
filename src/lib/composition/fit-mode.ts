/**
 * Canonical Fit & Crop Geometry Engine (Phase 3)
 *
 * Centralizes mathematical calculations for scaling, containment, cropping, and aspect ratios
 * shared identically between the Live Preview Surface and the Export Engine.
 */

import { LayerFitMode } from './types';

export interface FitCalculationResult {
  readonly mode: LayerFitMode;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly renderWidth: number;
  readonly renderHeight: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly cropRegion?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export class FitModeEngine {
  /**
   * Calculates precise spatial geometry for fitting media into a target canvas box.
   */
  public static calculateFit(
    mode: LayerFitMode,
    sourceWidth: number,
    sourceHeight: number,
    targetWidth: number,
    targetHeight: number
  ): FitCalculationResult {
    const srcW = Math.max(1, sourceWidth);
    const srcH = Math.max(1, sourceHeight);
    const dstW = Math.max(1, targetWidth);
    const dstH = Math.max(1, targetHeight);

    let scaleX = 1.0;
    let scaleY = 1.0;

    switch (mode) {
      case 'cover': {
        const ratio = Math.max(dstW / srcW, dstH / srcH);
        scaleX = ratio;
        scaleY = ratio;
        break;
      }
      case 'fill': {
        scaleX = dstW / srcW;
        scaleY = dstH / srcH;
        break;
      }
      case 'native': {
        scaleX = 1.0;
        scaleY = 1.0;
        break;
      }
      case 'contain':
      default: {
        const ratio = Math.min(dstW / srcW, dstH / srcH);
        scaleX = ratio;
        scaleY = ratio;
        break;
      }
    }

    const renderWidth = Math.round(srcW * scaleX);
    const renderHeight = Math.round(srcH * scaleY);

    const offsetX = Math.round((dstW - renderWidth) / 2);
    const offsetY = Math.round((dstH - renderHeight) / 2);

    let cropRegion: { x: number; y: number; width: number; height: number } | undefined = undefined;

    if (mode === 'cover' && (renderWidth > dstW || renderHeight > dstH)) {
      const cropX = Math.max(0, Math.round((renderWidth - dstW) / (2 * scaleX)));
      const cropY = Math.max(0, Math.round((renderHeight - dstH) / (2 * scaleY)));
      const cropW = Math.round(dstW / scaleX);
      const cropH = Math.round(dstH / scaleY);

      cropRegion = {
        x: cropX,
        y: cropY,
        width: cropW,
        height: cropH,
      };
    }

    return {
      mode,
      scaleX,
      scaleY,
      renderWidth,
      renderHeight,
      offsetX,
      offsetY,
      cropRegion,
    };
  }

  /**
   * Generates standard FFmpeg video filter scale strings matching the canonical fit mode.
   */
  public static toFFmpegFilter(mode: LayerFitMode, targetWidth: number, targetHeight: number, scaleMultiplier: number = 1.0): string {
    const sc = Number.isFinite(scaleMultiplier) ? scaleMultiplier : 1.0;

    switch (mode) {
      case 'native':
        return `scale=w='iw*${sc}':h='ih*${sc}'`;
      case 'cover':
        return `scale=w='iw*max(${targetWidth}/iw,${targetHeight}/ih)*${sc}':h='ih*max(${targetWidth}/iw,${targetHeight}/ih)*${sc}'`;
      case 'fill':
        return `scale=w='${targetWidth}*${sc}':h='${targetHeight}*${sc}'`;
      case 'contain':
      default:
        return `scale=w='iw*min(${targetWidth}/iw,${targetHeight}/ih)*${sc}':h='ih*min(${targetWidth}/iw,${targetHeight}/ih)*${sc}'`;
    }
  }
}
