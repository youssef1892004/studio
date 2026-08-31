/**
 * Adaptive Viewport & Quality Engine (Phase 4)
 *
 * Implements:
 * 1. Viewport Fit Modes: FIT (contain), FILL (cover), ACTUAL_SIZE (1:1 logical pixels)
 * 2. Extended Zoom Presets: 25%, 50%, 75%, 100%, 125%, 150%, 200%, 400%, Fit View, Fit Width, Fit Height
 * 3. Capped DPR strategy for high-DPI (Retina 2x, 3x) without memory exhaustion
 * 4. Adaptive internal render resolution calculator (AUTO, PERFORMANCE, BALANCED, QUALITY, FULL)
 *
 * Invariant: Viewport scaling NEVER modifies CanonicalComposition coordinates.
 */

import { CompositionDimensions, ViewportDimensions } from './preview-transform';

export type ViewportFitMode = 'FIT' | 'FILL' | 'ACTUAL_SIZE';

export type ExtendedZoomPreset =
  | 'fit'
  | 'fit_width'
  | 'fit_height'
  | 0.25
  | 0.5
  | 0.75
  | 1.0
  | 1.25
  | 1.5
  | 2.0
  | 4.0;

export type PreviewQualityTier =
  | 'AUTO'
  | 'PERFORMANCE'
  | 'BALANCED'
  | 'QUALITY'
  | 'FULL';

export interface AdaptiveViewportState {
  /** Effective scale factor from composition to viewport */
  readonly effectiveScale: number;
  /** Uniform scale for FIT mode */
  readonly fitScale: number;
  /** Current viewport mode (FIT, FILL, ACTUAL_SIZE) */
  readonly fitMode: ViewportFitMode;
  /** Current zoom level multiplier */
  readonly zoomMultiplier: number;
  /** Zoom mode setting */
  readonly zoomMode: ExtendedZoomPreset;
  /** Rendered width in viewport CSS pixels */
  readonly renderWidth: number;
  /** Rendered height in viewport CSS pixels */
  readonly renderHeight: number;
  /** Centering + pan offset X */
  readonly offsetX: number;
  /** Centering + pan offset Y */
  readonly offsetY: number;
  /** Capped device pixel ratio (capped at 2.0 to prevent 4K/Retina GPU exhaustion) */
  readonly cappedDpr: number;
  /** Recommended internal render width (taking quality tier into account) */
  readonly internalWidth: number;
  /** Recommended internal render height (taking quality tier into account) */
  readonly internalHeight: number;
  /** Current quality tier */
  readonly qualityTier: PreviewQualityTier;
}

export class AdaptiveViewportEngine {
  public static readonly EXTENDED_ZOOM_PRESETS: readonly { readonly id: ExtendedZoomPreset; readonly label: string }[] = [
    { id: 'fit', label: 'Fit to View' },
    { id: 'fit_width', label: 'Fit Width' },
    { id: 'fit_height', label: 'Fit Height' },
    { id: 0.25, label: '25%' },
    { id: 0.5, label: '50%' },
    { id: 0.75, label: '75%' },
    { id: 1.0, label: '100% (Actual)' },
    { id: 1.25, label: '125%' },
    { id: 1.5, label: '150%' },
    { id: 2.0, label: '200%' },
    { id: 4.0, label: '400%' },
  ];

  /**
   * Caps device pixel ratio safely to protect GPU memory on 3x/4x mobile/retina displays.
   */
  public static getCappedDpr(rawDpr: number = 1.0, qualityTier: PreviewQualityTier = 'AUTO'): number {
    const dpr = Math.max(1.0, Number.isFinite(rawDpr) ? rawDpr : 1.0);

    if (qualityTier === 'PERFORMANCE') return 1.0;
    if (qualityTier === 'FULL') return dpr;

    // Default AUTO / BALANCED / QUALITY: Cap at 2.0x
    return Math.min(2.0, dpr);
  }

  /**
   * Computes the complete AdaptiveViewportState deterministically.
   */
  public static calculateAdaptiveViewport(options: {
    composition: CompositionDimensions;
    viewport: ViewportDimensions;
    fitMode?: ViewportFitMode;
    zoomMode?: ExtendedZoomPreset;
    pan?: { x: number; y: number };
    dpr?: number;
    qualityTier?: PreviewQualityTier;
    layerCount?: number;
  }): AdaptiveViewportState {
    const {
      composition,
      viewport,
      fitMode = 'FIT',
      zoomMode = 'fit',
      pan = { x: 0, y: 0 },
      dpr = 1.0,
      qualityTier = 'AUTO',
      layerCount = 1,
    } = options;

    const compW = Math.max(1, composition.width);
    const compH = Math.max(1, composition.height);
    const viewW = Math.max(1, viewport.width);
    const viewH = Math.max(1, viewport.height);

    const scaleX = viewW / compW;
    const scaleY = viewH / compH;

    // 1. Calculate Base Fit Scale
    let baseScale: number;
    if (fitMode === 'FILL') {
      baseScale = Math.max(scaleX, scaleY);
    } else if (fitMode === 'ACTUAL_SIZE') {
      baseScale = 1.0;
    } else {
      // FIT mode
      if (zoomMode === 'fit_width') {
        baseScale = scaleX;
      } else if (zoomMode === 'fit_height') {
        baseScale = scaleY;
      } else {
        baseScale = Math.min(scaleX, scaleY);
      }
    }

    // 2. Resolve Zoom Multiplier
    let zoomMultiplier: number;
    if (typeof zoomMode === 'number') {
      zoomMultiplier = zoomMode;
    } else {
      zoomMultiplier = 1.0;
    }

    const effectiveScale = (fitMode === 'ACTUAL_SIZE' ? 1.0 : (typeof zoomMode === 'number' ? (Math.min(scaleX, scaleY) * zoomMultiplier) : baseScale));

    const renderWidth = Math.round(compW * effectiveScale);
    const renderHeight = Math.round(compH * effectiveScale);

    const offsetX = Math.round((viewW - renderWidth) / 2) + pan.x;
    const offsetY = Math.round((viewH - renderHeight) / 2) + pan.y;

    // 3. Capped DPR and Adaptive Internal Render Dimensions
    const cappedDpr = this.getCappedDpr(dpr, qualityTier);

    let qualityScale = 1.0;
    if (qualityTier === 'PERFORMANCE' || (qualityTier === 'AUTO' && layerCount > 10)) {
      qualityScale = 0.5; // Downscale rendering cost for heavy scenes
    } else if (qualityTier === 'BALANCED' || qualityTier === 'AUTO') {
      qualityScale = Math.min(1.0, (viewW * cappedDpr) / compW);
    } else if (qualityTier === 'QUALITY') {
      qualityScale = Math.min(1.5, (viewW * cappedDpr) / compW);
    } else if (qualityTier === 'FULL') {
      qualityScale = 1.0;
    }

    const internalWidth = Math.max(2, Math.round((compW * qualityScale) / 2) * 2);
    const internalHeight = Math.max(2, Math.round((compH * qualityScale) / 2) * 2);

    return {
      effectiveScale,
      fitScale: Math.min(scaleX, scaleY),
      fitMode,
      zoomMultiplier,
      zoomMode,
      renderWidth,
      renderHeight,
      offsetX,
      offsetY,
      cappedDpr,
      internalWidth,
      internalHeight,
      qualityTier,
    };
  }
}
