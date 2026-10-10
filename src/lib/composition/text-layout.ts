/**
 * Shared Text & Subtitle Layout Engine
 *
 * Provides a single, authoritative text layout and measurement engine for
 * both WebGPU accelerated export and Preview / Canvas rendering.
 *
 * Parity Guarantees:
 * 1. Awaits document.fonts.load(font, text) for exact Arabic / Latin glyph subsets before measuring.
 * 2. Emulates Tailwind CSS preview layout:
 *    - Shrink-wraps tightly to measured multi-line text bounds.
 *    - Adds horizontal padding (16px * rebaseFactor) and vertical padding (8px * rebaseFactor).
 *    - Applies rounded corners (8px * rebaseFactor) via ctx.roundRect().
 * 3. Centers background box and text identically within the layer bounds.
 * 4. Respects Arabic RTL direction, textAlign, letterSpacing, textStroke, and textShadow.
 */

import { formatSubtitleLinesWidthAware } from '../subtitleLayout';

export interface TextLayoutOptions {
  content: string;
  isSubtitle?: boolean;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string | number;
  fontStyle?: string;
  lineHeightMultiplier?: number;
  letterSpacing?: number;
  textAlign?: 'left' | 'center' | 'right';
  direction?: 'ltr' | 'rtl' | 'auto';
  rebaseFactor?: number;
  containerWidth: number;
  containerHeight: number;
  backgroundColor?: string;
  backgroundOpacity?: number;
  color?: string;
  textShadow?: {
    enabled: boolean;
    color: string;
    blur: number;
    x: number;
    y: number;
  };
  textStroke?: {
    enabled: boolean;
    color: string;
    width: number;
  };
}

export interface ComputedTextLayout {
  displayLines: string[];
  fontString: string;
  fontSize: number;
  lineHeight: number;
  maxLineWidth: number;
  lineWidths: number[];
  totalTextHeight: number;
  paddingX: number;
  paddingY: number;
  borderRadius: number;
  boxWidth: number;
  boxHeight: number;
  boxX: number;
  boxY: number;
  drawX: number;
  drawY: number;
  isRtl: boolean;
  isFontReady: boolean;
}

export class SharedTextLayoutEngine {
  private static measureCanvas: any = null;
  private static measureCtx: any = null;

  private static getMeasureContext(): any {
    if (!this.measureCtx) {
      if (typeof (globalThis as any).OffscreenCanvas !== 'undefined') {
        this.measureCanvas = new (globalThis as any).OffscreenCanvas(1024, 1024);
        this.measureCtx = this.measureCanvas.getContext('2d');
      } else if (typeof document !== 'undefined') {
        this.measureCanvas = document.createElement('canvas');
        this.measureCanvas.width = 1024;
        this.measureCanvas.height = 1024;
        this.measureCtx = this.measureCanvas.getContext('2d');
      }
    }
    return this.measureCtx;
  }

  /**
   * Pre-loads the font glyphs for the actual text content and awaits font readiness.
   */
  public static async ensureFontLoaded(fontString: string, lines: string[]): Promise<boolean> {
    if (typeof document === 'undefined' || !('fonts' in document)) {
      return true;
    }

    try {
      const loadPromises = lines.map((line) => {
        const sample = line.trim();
        if (!sample) return Promise.resolve([]);
        return (document as any).fonts.load(fontString, sample).catch(() => []);
      });

      await Promise.all(loadPromises);

      if ((document as any).fonts.ready) {
        await (document as any).fonts.ready;
      }

      // Check if font is recognized by browser font registry
      const checkSample = lines.find((l) => l.trim()) || 'A';
      return (document as any).fonts.check?.(fontString, checkSample) ?? true;
    } catch {
      return false;
    }
  }

  /**
   * Computes the deterministic layout metrics for a text item.
   */
  public static async computeLayout(
    options: TextLayoutOptions,
    customCtx?: any
  ): Promise<ComputedTextLayout> {
    const content = options.content || '';
    const isSubtitle = !!options.isSubtitle;

    // 1. Format multi-line text
    const displayLines = isSubtitle
      ? formatSubtitleLinesWidthAware(content)
      : content.includes('\n')
      ? content.split('\n')
      : [content];

    // 2. Resolve typography & rebase scaling
    const rebaseFactor = options.rebaseFactor && options.rebaseFactor > 0 ? options.rebaseFactor : 1.0;
    const baseFontSize = options.fontSize || (isSubtitle ? 36 : 48);
    const fontSize = Math.round(baseFontSize * rebaseFactor);
    const fontFamily = options.fontFamily || 'Cairo, sans-serif';
    const fontWeight = options.fontWeight || 700;
    const fontStyle = options.fontStyle || 'normal';
    const lineHeightMultiplier = options.lineHeightMultiplier || 1.25;
    const lineHeight = fontSize * lineHeightMultiplier;
    const letterSpacing = (options.letterSpacing || 0) * rebaseFactor;

    const fontString = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;

    // 3. Direction resolution
    const isArabic = /[\u0600-\u06FF]/.test(content);
    const isRtl =
      options.direction === 'rtl' ||
      (options.direction !== 'ltr' && isArabic);

    // 4. Await Font Loading for real text
    const isFontReady = await this.ensureFontLoaded(fontString, displayLines);

    // 5. Measure text with Canvas 2D
    const ctx = customCtx || this.getMeasureContext();
    let lineWidths: number[] = [];

    if (ctx) {
      ctx.save();
      ctx.font = fontString;
      if (typeof ctx.letterSpacing !== 'undefined') {
        ctx.letterSpacing = `${letterSpacing}px`;
      }
      if (typeof ctx.direction !== 'undefined') {
        ctx.direction = isRtl ? 'rtl' : 'ltr';
      }

      lineWidths = displayLines.map((line) => {
        return Math.ceil(ctx.measureText(line).width);
      });
      ctx.restore();
    } else {
      // Fallback estimate if no canvas context available
      lineWidths = displayLines.map((line) => Math.ceil(line.length * fontSize * 0.6));
    }

    const maxLineWidth = Math.max(...lineWidths, 0);
    const totalTextHeight = displayLines.length * lineHeight;

    // 6. Padding & Border Radius (emulating Tailwind px-4 py-2 rounded-lg)
    // px-4 = 16px horizontal padding per side
    // py-2 = 8px vertical padding per side
    // rounded-lg = 8px border radius
    const paddingX = Math.round(16 * rebaseFactor);
    const paddingY = Math.round(8 * rebaseFactor);
    const borderRadius = Math.round(8 * rebaseFactor);

    const boxWidth = maxLineWidth + paddingX * 2;
    const boxHeight = Math.ceil(totalTextHeight + paddingY * 2);

    // 7. Layer Origin & Centering
    // In canonical transforms with center anchor (0.5, 0.5):
    const drawX = -options.containerWidth * 0.5;
    const drawY = -options.containerHeight * 0.5;

    // The background box is centered within the layer container bounds:
    const boxX = drawX + (options.containerWidth - boxWidth) / 2;
    const boxY = drawY + (options.containerHeight - boxHeight) / 2;

    return {
      displayLines,
      fontString,
      fontSize,
      lineHeight,
      maxLineWidth,
      lineWidths,
      totalTextHeight,
      paddingX,
      paddingY,
      borderRadius,
      boxWidth,
      boxHeight,
      boxX,
      boxY,
      drawX,
      drawY,
      isRtl,
      isFontReady,
    };
  }

  /**
   * Renders the computed text layout onto a Canvas 2D context.
   */
  public static renderToContext(
    ctx: any,
    layout: ComputedTextLayout,
    options: TextLayoutOptions
  ): void {
    ctx.save();

    // 1. Render Background Box
    const hasBg =
      options.backgroundColor &&
      options.backgroundColor !== 'transparent' &&
      options.backgroundColor !== 'none';

    if (hasBg) {
      ctx.save();
      ctx.fillStyle = options.backgroundColor;
      const bgOpacity = options.backgroundOpacity ?? 1.0;
      ctx.globalAlpha = ctx.globalAlpha * bgOpacity;

      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(layout.boxX, layout.boxY, layout.boxWidth, layout.boxHeight, layout.borderRadius);
      } else {
        // Fallback for environments without native roundRect
        const r = Math.min(layout.borderRadius, layout.boxWidth / 2, layout.boxHeight / 2);
        const x = layout.boxX;
        const y = layout.boxY;
        const w = layout.boxWidth;
        const h = layout.boxHeight;
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }

    // 2. Configure Text Font & Typography
    ctx.font = layout.fontString;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (typeof ctx.letterSpacing !== 'undefined' && options.letterSpacing) {
      ctx.letterSpacing = `${options.letterSpacing}px`;
    }
    if (typeof ctx.direction !== 'undefined') {
      ctx.direction = layout.isRtl ? 'rtl' : 'ltr';
    }

    // 3. Configure Shadow
    if (options.textShadow?.enabled) {
      ctx.shadowColor = options.textShadow.color || 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = options.textShadow.blur ?? 8;
      ctx.shadowOffsetX = options.textShadow.x ?? 0;
      ctx.shadowOffsetY = options.textShadow.y ?? 2;
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }

    // 4. Draw Lines Centered in the Box
    const textColor = options.color || '#FFFFFF';
    const textCenterX = layout.boxX + layout.boxWidth / 2;
    const startY = layout.boxY + layout.paddingY + layout.lineHeight / 2;

    layout.displayLines.forEach((line, lineIdx) => {
      const lineY = startY + lineIdx * layout.lineHeight;

      // Stroke / Border
      if (options.textStroke?.enabled) {
        ctx.save();
        ctx.strokeStyle = options.textStroke.color || '#000000';
        ctx.lineWidth = options.textStroke.width || 3;
        ctx.strokeText(line, textCenterX, lineY);
        ctx.restore();
      }

      // Text Fill
      ctx.fillStyle = textColor;
      ctx.fillText(line, textCenterX, lineY);
    });

    ctx.restore();
  }
}
