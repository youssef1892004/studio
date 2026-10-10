/**
 * Preview Viewport & Composition Transform Mathematics
 *
 * Provides pure, deterministic mappings between Composition World Space (Pixels)
 * and Viewport Display Space (CSS Pixels), handling aspect-ratio contain fitting,
 * zoom scaling (Fit, 25% - 200%), panning, and coordinate conversions.
 *
 * Invariant: Never mutates Composition or Timeline data.
 */

export type ZoomPreset = 'fit' | 0.25 | 0.5 | 0.75 | 1.0 | 1.5 | 2.0;

export interface ViewportDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CompositionDimensions {
  readonly width: number;
  readonly height: number;
}

export interface PreviewTransformState {
  /** Uniform scale factor fitting composition into viewport (at 100% zoom) */
  readonly fitScale: number;
  /** Effective scale factor combining fitScale * zoomLevel */
  readonly effectiveScale: number;
  /** Current zoom level multiplier (e.g. 1.0 for fit, 2.0 for 200%) */
  readonly zoomLevel: number;
  /** Zoom mode ('fit' or numeric percentage) */
  readonly zoomMode: ZoomPreset;
  /** Computed render width of the composition in viewport CSS pixels */
  readonly renderWidth: number;
  /** Computed render height of the composition in viewport CSS pixels */
  readonly renderHeight: number;
  /** Horizontal translation offset in viewport CSS pixels to center/pan */
  readonly offsetX: number;
  /** Vertical translation offset in viewport CSS pixels to center/pan */
  readonly offsetY: number;
  /** Pan horizontal offset */
  readonly panX: number;
  /** Pan vertical offset */
  readonly panY: number;
}

export class PreviewTransformEngine {
  public static readonly ZOOM_PRESETS: readonly { readonly id: ZoomPreset; readonly label: string }[] = [
    { id: 'fit', label: 'Fit' },
    { id: 0.25, label: '25%' },
    { id: 0.5, label: '50%' },
    { id: 0.75, label: '75%' },
    { id: 1.0, label: '100%' },
    { id: 1.5, label: '150%' },
    { id: 2.0, label: '200%' },
  ];

  /**
   * Calculates the deterministic PreviewTransformState from composition and viewport dimensions.
   */
  public static calculateTransform(
    composition: CompositionDimensions,
    viewport: ViewportDimensions,
    zoomMode: ZoomPreset = 'fit',
    pan: { readonly x: number; readonly y: number } = { x: 0, y: 0 }
  ): PreviewTransformState {
    const compW = Math.max(1, composition.width);
    const compH = Math.max(1, composition.height);
    const viewW = Math.max(1, viewport.width);
    const viewH = Math.max(1, viewport.height);

    // 1. Calculate fit scale factor (Contain mode)
    const scaleX = viewW / compW;
    const scaleY = viewH / compH;
    const fitScale = Math.min(scaleX, scaleY);

    // 2. Resolve zoom level
    const numericZoom = zoomMode === 'fit' ? 1.0 : zoomMode;
    const effectiveScale = fitScale * numericZoom;

    // 3. Calculate rendered composition size in viewport CSS pixels
    const renderWidth = compW * effectiveScale;
    const renderHeight = compH * effectiveScale;

    // 4. Calculate centering offset + pan
    const centerX = (viewW - renderWidth) / 2;
    const centerY = (viewH - renderHeight) / 2;

    const offsetX = centerX + pan.x;
    const offsetY = centerY + pan.y;

    return {
      fitScale,
      effectiveScale,
      zoomLevel: numericZoom,
      zoomMode,
      renderWidth,
      renderHeight,
      offsetX,
      offsetY,
      panX: pan.x,
      panY: pan.y,
    };
  }

  /**
   * Converts a point from Viewport CSS Pixel coordinates to Composition World Pixel coordinates.
   * Useful for mouse picking, interactive dragging, and bounding box interaction.
   */
  public static viewportToCompositionPoint(
    point: { readonly x: number; readonly y: number },
    transform: PreviewTransformState
  ): { readonly x: number; readonly y: number } {
    if (transform.effectiveScale <= 0) return { x: 0, y: 0 };

    const compX = (point.x - transform.offsetX) / transform.effectiveScale;
    const compY = (point.y - transform.offsetY) / transform.effectiveScale;

    return {
      x: compX,
      y: compY,
    };
  }

  /**
   * Converts a point from Composition World Pixel coordinates to Viewport CSS Pixel coordinates.
   */
  public static compositionToViewportPoint(
    point: { readonly x: number; readonly y: number },
    transform: PreviewTransformState
  ): { readonly x: number; readonly y: number } {
    const viewX = point.x * transform.effectiveScale + transform.offsetX;
    const viewY = point.y * transform.effectiveScale + transform.offsetY;

    return {
      x: viewX,
      y: viewY,
    };
  }
}
