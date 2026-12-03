/**
 * Muejam Studio — Procedural Layout Engine
 *
 * Resolution-independent grid math, safe-zone preservation, RTL-aware ordering,
 * adaptive font sizing, and overlap-free bounding box partitioning.
 */

export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class LayoutEngine {
  /**
   * Computes safe stage area inset from composition edges.
   */
  public static getSafeBounds(canvasWidth: number, canvasHeight: number, marginRatioX = 0.055, marginRatioY = 0.065): LayoutRect {
    const mx = Math.round(canvasWidth * marginRatioX);
    const my = Math.round(canvasHeight * marginRatioY);
    return {
      x: mx,
      y: my,
      width: Math.max(200, canvasWidth - mx * 2),
      height: Math.max(200, canvasHeight - my * 2),
    };
  }

  /**
   * Returns an inset copy of any bounding box.
   */
  public static insetRect(rect: LayoutRect, padX: number, padY = padX): LayoutRect {
    return {
      x: Math.round(rect.x + padX),
      y: Math.round(rect.y + padY),
      width: Math.max(20, Math.round(rect.width - padX * 2)),
      height: Math.max(20, Math.round(rect.height - padY * 2)),
    };
  }

  /**
   * Divides a rectangle into N equal-width columns with clean gutters.
   * When rtl=true, index 0 sits on the right-most edge so reading flow starts right-to-left.
   */
  public static splitColumns(bounds: LayoutRect, count: number, gap: number, rtl = false): LayoutRect[] {
    if (count <= 0) return [];
    const totalGap = gap * (count - 1);
    const colWidth = Math.floor((bounds.width - totalGap) / count);
    const cols: LayoutRect[] = [];

    for (let i = 0; i < count; i++) {
      const logicalIdx = rtl ? count - 1 - i : i;
      cols.push({
        x: Math.round(bounds.x + logicalIdx * (colWidth + gap)),
        y: Math.round(bounds.y),
        width: colWidth,
        height: Math.round(bounds.height),
      });
    }

    return cols;
  }

  /**
   * Divides a rectangle into N equal-height horizontal rows.
   */
  public static splitRows(bounds: LayoutRect, count: number, gap: number): LayoutRect[] {
    if (count <= 0) return [];
    const totalGap = gap * (count - 1);
    const rowHeight = Math.floor((bounds.height - totalGap) / count);
    const rows: LayoutRect[] = [];

    for (let i = 0; i < count; i++) {
      rows.push({
        x: Math.round(bounds.x),
        y: Math.round(bounds.y + i * (rowHeight + gap)),
        width: Math.round(bounds.width),
        height: rowHeight,
      });
    }

    return rows;
  }

  /**
   * Divides bounds cleanly into asymmetric primary + secondary zones.
   */
  public static splitAsymmetric(
    bounds: LayoutRect,
    primaryRatio: number,
    axis: 'horizontal' | 'vertical',
    gap: number,
    reverseOrder = false
  ): { primary: LayoutRect; secondary: LayoutRect } {
    const ratio = Math.max(0.2, Math.min(0.8, primaryRatio));

    if (axis === 'horizontal') {
      const usableW = bounds.width - gap;
      const wPrimary = Math.round(usableW * ratio);
      const wSecondary = usableW - wPrimary;

      if (reverseOrder) {
        return {
          secondary: { x: bounds.x, y: bounds.y, width: wSecondary, height: bounds.height },
          primary: { x: bounds.x + wSecondary + gap, y: bounds.y, width: wPrimary, height: bounds.height },
        };
      }

      return {
        primary: { x: bounds.x, y: bounds.y, width: wPrimary, height: bounds.height },
        secondary: { x: bounds.x + wPrimary + gap, y: bounds.y, width: wSecondary, height: bounds.height },
      };
    } else {
      const usableH = bounds.height - gap;
      const hPrimary = Math.round(usableH * ratio);
      const hSecondary = usableH - hPrimary;

      if (reverseOrder) {
        return {
          secondary: { x: bounds.x, y: bounds.y, width: bounds.width, height: hSecondary },
          primary: { x: bounds.x, y: bounds.y + hSecondary + gap, width: bounds.width, height: hPrimary },
        };
      }

      return {
        primary: { x: bounds.x, y: bounds.y, width: bounds.width, height: hPrimary },
        secondary: { x: bounds.x, y: bounds.y + hPrimary + gap, width: bounds.width, height: hSecondary },
      };
    }
  }

  /**
   * Divides bounds into a 2D grid of cols x rows.
   */
  public static splitGrid(
    bounds: LayoutRect,
    cols: number,
    rows: number,
    gapX: number,
    gapY: number,
    rtl = false
  ): LayoutRect[] {
    const rowRects = this.splitRows(bounds, rows, gapY);
    const cells: LayoutRect[] = [];
    for (const rRect of rowRects) {
      cells.push(...this.splitColumns(rRect, cols, gapX, rtl));
    }
    return cells;
  }

  /**
   * Computes adaptive font size scaled to canvas width and string length to prevent edge clipping.
   */
  public static computeAdaptiveFontSize(
    text: string,
    maxFontSize: number,
    minFontSize: number,
    boxWidth: number,
    canvasWidth = 1920
  ): number {
    const scaleFactor = canvasWidth / 1920;
    const len = Math.max(1, (text || '').trim().length);
    let target = maxFontSize * scaleFactor;

    if (len > 48) {
      target *= 0.68;
    } else if (len > 34) {
      target *= 0.80;
    } else if (len > 22) {
      target *= 0.90;
    }

    // Extra squeeze guard if container is narrow
    if (boxWidth < canvasWidth * 0.42 && len > 25) {
      target *= 0.86;
    }

    return Math.round(Math.max(minFontSize * scaleFactor, Math.min(maxFontSize * scaleFactor, target)));
  }

  /**
   * Ensures a layout box strictly stays within canvas bounds [0..width, 0..height].
   */
  public static clampRect(rect: LayoutRect, canvasWidth: number, canvasHeight: number): LayoutRect {
    const x = Math.max(0, Math.min(canvasWidth - 20, Math.round(rect.x)));
    const y = Math.max(0, Math.min(canvasHeight - 20, Math.round(rect.y)));
    const width = Math.max(20, Math.min(canvasWidth - x, Math.round(rect.width)));
    const height = Math.max(20, Math.min(canvasHeight - y, Math.round(rect.height)));
    return { x, y, width, height };
  }
}
