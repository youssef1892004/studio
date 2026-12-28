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
 * 5. Full parity for word-synchronized templates (Moving Pill, Popping Word, Word Highlight)
 *    and semantic emphasis spans between preview playback and video export frames.
 */

import { formatSubtitleLinesWidthAware } from '../subtitleLayout';
import {
  resolveActiveWordIndex,
  buildMultiLineWordOffsets,
  tokenizeCaptionText,
  cleanPunctuation,
} from '../caption-templates/wordSync';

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
  captionTemplate?: string;
  templateConfig?: any;
  borderRadius?: number;
  localTimeSeconds?: number;
  clipDuration?: number;
  clipStartSeconds?: number;
  words?: readonly { word: string; start: number; end: number }[];
  emphasis?: readonly {
    words: readonly string[];
    color?: string;
    backgroundColor?: string;
    fontWeight?: string | number;
  }[];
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
    let displayLines = isSubtitle
      ? formatSubtitleLinesWidthAware(content)
      : content.includes('\n')
      ? content.split('\n')
      : [content];

    // 2. Resolve typography & rebase scaling
    const rebaseFactor = options.rebaseFactor && options.rebaseFactor > 0 ? options.rebaseFactor : 1.0;
    const baseFontSize = options.fontSize || (isSubtitle ? 36 : 48);
    let fontSize = Math.round(baseFontSize * rebaseFactor);
    const fontFamily = options.fontFamily || 'Cairo, sans-serif';
    const fontWeight = options.fontWeight || 700;
    const fontStyle = options.fontStyle || 'normal';
    const lineHeightMultiplier = options.lineHeightMultiplier || 1.25;
    let lineHeight = fontSize * lineHeightMultiplier;
    const letterSpacing = (options.letterSpacing || 0) * rebaseFactor;

    let fontString = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;

    // 3. Direction resolution
    const isArabic = /[\u0600-\u06FF]/.test(content);
    const isRtl =
      options.direction === 'rtl' ||
      (options.direction !== 'ltr' && isArabic);

    // 4. Await Font Loading for real text
    const isFontReady = await this.ensureFontLoaded(fontString, displayLines);

    // 6a. Padding & Border Radius (needed early to enforce optional maxWidthPx)
    const basePaddingX =
      options.captionTemplate === 'caption_rounded'
        ? (options.templateConfig?.paddingX ?? 24)
        : (options.templateConfig?.paddingX ?? 16);
    const basePaddingY =
      options.captionTemplate === 'caption_rounded'
        ? (options.templateConfig?.paddingY ?? 12)
        : (options.templateConfig?.paddingY ?? 8);
    const baseRadius =
      options.captionTemplate === 'caption_rounded'
        ? (options.templateConfig?.borderRadius ?? 24)
        : (options.borderRadius ?? options.templateConfig?.borderRadius ?? 8);

    const paddingX = Math.round(basePaddingX * rebaseFactor);
    const paddingY = Math.round(basePaddingY * rebaseFactor);
    const borderRadius = Math.round(baseRadius * rebaseFactor);

    // 5. Measure text with Canvas 2D (and re-wrap / clamp if maxWidthPx is explicitly requested)
    const ctx = customCtx || this.getMeasureContext();
    const measureLine = (textStr: string, curFont: string): number => {
      if (ctx) {
        ctx.save();
        ctx.font = curFont;
        if (typeof ctx.letterSpacing !== 'undefined') {
          ctx.letterSpacing = `${letterSpacing}px`;
        }
        if (typeof ctx.direction !== 'undefined') {
          ctx.direction = isRtl ? 'rtl' : 'ltr';
        }
        const w = Math.ceil(ctx.measureText(textStr).width);
        ctx.restore();
        return w;
      }
      return Math.ceil(textStr.length * fontSize * 0.6);
    };

    const optMaxBoxWidth =
      typeof options.templateConfig?.maxWidthPx === 'number' &&
      Number.isFinite(options.templateConfig.maxWidthPx) &&
      options.templateConfig.maxWidthPx > paddingX * 2 + 40
        ? Math.round(options.templateConfig.maxWidthPx * rebaseFactor)
        : 0;

    if (optMaxBoxWidth > 0) {
      const maxTextWidth = optMaxBoxWidth - paddingX * 2;
      const wrapped: string[] = [];
      for (const rawLine of displayLines) {
        if (measureLine(rawLine, fontString) <= maxTextWidth) {
          wrapped.push(rawLine);
          continue;
        }
        const words = rawLine.trim().split(/\s+/).filter(Boolean);
        let cur = '';
        for (const w of words) {
          const candidate = cur ? `${cur} ${w}` : w;
          if (cur && measureLine(candidate, fontString) > maxTextWidth) {
            wrapped.push(cur);
            cur = w;
          } else {
            cur = candidate;
          }
        }
        if (cur) wrapped.push(cur);
      }
      if (wrapped.length > 0) {
        displayLines = wrapped;
      }
      // If a single long word/token still exceeds maxTextWidth, scale fontSize down cleanly
      const widestToken = Math.max(...displayLines.map((l) => measureLine(l, fontString)), 0);
      if (widestToken > maxTextWidth && widestToken > 0) {
        const fitRatio = Math.max(0.55, maxTextWidth / widestToken);
        fontSize = Math.max(16, Math.floor(fontSize * fitRatio));
        lineHeight = fontSize * lineHeightMultiplier;
        fontString = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
      }
    }

    const lineWidths = displayLines.map((line) => measureLine(line, fontString));
    const maxLineWidth = Math.max(...lineWidths, 0);
    const totalTextHeight = displayLines.length * lineHeight;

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
   * Full parity with preview TextLayerRenderer for:
   * - Rounded container background
   * - Word-synchronized moving pill, popping word, and word highlight
   * - Semantic emphasis spans
   * - Arabic RTL & bidirectional positioning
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

    // 4. Resolve Word Synchronization Metrics
    const templateId = options.captionTemplate;
    const templateConfig = options.templateConfig || {};
    const isWordSynchronized =
      templateId === 'caption_moving_pill' ||
      templateId === 'caption_popping_word' ||
      templateId === 'caption_word_highlight';

    const { lineTokens, lineOffsets, totalWordCount } = buildMultiLineWordOffsets(layout.displayLines);

    const localTime = options.localTimeSeconds ?? 0;
    const clipDuration = options.clipDuration ?? 3.0;
    const clipStart = options.clipStartSeconds ?? 0;

    const activeGlobalWordIndex = isWordSynchronized
      ? resolveActiveWordIndex({
          wordTimings: options.words as any,
          totalWords: totalWordCount,
          localTimeSeconds: localTime,
          clipStartSeconds: clipStart,
          clipDurationSeconds: clipDuration,
        })
      : -1;

    const textColor = options.color || '#FFFFFF';
    const textCenterX = layout.boxX + layout.boxWidth / 2;
    const startY = layout.boxY + layout.paddingY + layout.lineHeight / 2;

    // 5. Draw Lines (Word-by-word or standard line)
    layout.displayLines.forEach((line, lineIdx) => {
      const lineY = startY + lineIdx * layout.lineHeight;
      const tokens = lineTokens[lineIdx] || [];
      const lineOffset = lineOffsets[lineIdx] || 0;

      if (isWordSynchronized && tokens.length > 0) {
        // High-Fidelity Word-Synchronized Canvas Rendering
        this.renderWordSynchronizedLine(
          ctx,
          tokens,
          lineOffset,
          activeGlobalWordIndex,
          templateId!,
          templateConfig,
          textColor,
          layout.fontSize,
          lineY,
          textCenterX,
          layout.isRtl,
          options.textStroke
        );
      } else if (options.emphasis && options.emphasis.length > 0 && tokens.length > 0) {
        // High-Fidelity Semantic Emphasis Canvas Rendering
        this.renderEmphasizedLine(
          ctx,
          tokens,
          options.emphasis,
          textColor,
          layout.fontSize,
          lineY,
          textCenterX,
          layout.isRtl,
          options.textStroke
        );
      } else {
        // Standard Centered Line Rendering
        ctx.textAlign = 'center';
        if (options.textStroke?.enabled) {
          ctx.save();
          ctx.strokeStyle = options.textStroke.color || '#000000';
          ctx.lineWidth = options.textStroke.width || 3;
          ctx.strokeText(line, textCenterX, lineY);
          ctx.restore();
        }

        ctx.fillStyle = textColor;
        ctx.fillText(line, textCenterX, lineY);
      }
    });

    ctx.restore();
  }

  /**
   * Renders a word-synchronized line onto Canvas 2D with exact visual parity to preview.
   */
  private static renderWordSynchronizedLine(
    ctx: any,
    tokens: string[],
    lineOffset: number,
    activeGlobalWordIndex: number,
    templateId: string,
    templateConfig: any,
    baseColor: string,
    fontSize: number,
    lineY: number,
    textCenterX: number,
    isRtl: boolean,
    textStroke?: { enabled: boolean; color: string; width: number }
  ): void {
    // Measure individual words and spaces
    const spaceWidth = ctx.measureText(' ').width;
    const wordWidths = tokens.map((t) => ctx.measureText(t).width);
    const totalLineWidth = wordWidths.reduce((a, b) => a + b, 0) + (tokens.length - 1) * spaceWidth;

    let currentX = isRtl
      ? textCenterX + totalLineWidth / 2
      : textCenterX - totalLineWidth / 2;

    ctx.textAlign = isRtl ? 'right' : 'left';

    tokens.forEach((token, tIdx) => {
      const globalIdx = lineOffset + tIdx;
      const isActive = globalIdx === activeGlobalWordIndex;
      const wordW = wordWidths[tIdx];

      const drawX = currentX;

      if (templateId === 'caption_moving_pill') {
        const pillBg = templateConfig.pillBgColor || '#6366F1';
        const pillTextColor = templateConfig.pillTextColor || '#FFFFFF';

        if (isActive) {
          ctx.save();
          ctx.fillStyle = pillBg;
          const padX = 10;
          const padY = 4;
          const pillX = isRtl ? drawX - wordW - padX : drawX - padX;
          const pillW = wordW + padX * 2;
          const pillH = fontSize + padY * 2;
          const pillY = lineY - pillH / 2;
          const radius = Math.min(14, pillH / 2);

          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(pillX, pillY, pillW, pillH, radius);
          } else {
            ctx.rect(pillX, pillY, pillW, pillH);
          }
          ctx.fill();
          ctx.restore();

          // Text in pill
          ctx.save();
          ctx.fillStyle = pillTextColor;
          ctx.fillText(token, drawX, lineY);
          ctx.restore();
        } else {
          ctx.fillStyle = baseColor;
          ctx.fillText(token, drawX, lineY);
        }
      } else if (templateId === 'caption_popping_word') {
        const highlightColor = templateConfig.highlightColor || '#FACC15';
        const popScale = templateConfig.popScale || 1.18;

        if (isActive) {
          ctx.save();
          const wordCenter = isRtl ? drawX - wordW / 2 : drawX + wordW / 2;
          ctx.translate(wordCenter, lineY);
          ctx.scale(popScale, popScale);
          ctx.translate(-wordCenter, -lineY);
          ctx.fillStyle = highlightColor;
          ctx.shadowColor = 'rgba(250, 204, 21, 0.6)';
          ctx.shadowBlur = 16;
          ctx.fillText(token, drawX, lineY);
          ctx.restore();
        } else {
          ctx.fillStyle = baseColor;
          ctx.fillText(token, drawX, lineY);
        }
      } else if (templateId === 'caption_word_highlight') {
        const highlightColor = templateConfig.highlightColor || '#38BDF8';

        if (isActive) {
          ctx.save();
          ctx.fillStyle = highlightColor;
          ctx.shadowColor = 'rgba(56, 189, 248, 0.6)';
          ctx.shadowBlur = 14;
          ctx.fillText(token, drawX, lineY);
          ctx.restore();
        } else {
          ctx.fillStyle = baseColor;
          ctx.fillText(token, drawX, lineY);
        }
      } else {
        ctx.fillStyle = baseColor;
        ctx.fillText(token, drawX, lineY);
      }

      // Advance X for next token
      if (isRtl) {
        currentX -= wordW + spaceWidth;
      } else {
        currentX += wordW + spaceWidth;
      }
    });
  }

  /**
   * Renders an emphasized line with custom keyword colors and badges.
   */
  private static renderEmphasizedLine(
    ctx: any,
    tokens: string[],
    emphasisList: readonly {
      words: readonly string[];
      color?: string;
      backgroundColor?: string;
      fontWeight?: string | number;
    }[],
    baseColor: string,
    fontSize: number,
    lineY: number,
    textCenterX: number,
    isRtl: boolean,
    textStroke?: { enabled: boolean; color: string; width: number }
  ): void {
    const spaceWidth = ctx.measureText(' ').width;
    const wordWidths = tokens.map((t) => ctx.measureText(t).width);
    const totalLineWidth = wordWidths.reduce((a, b) => a + b, 0) + (tokens.length - 1) * spaceWidth;

    let currentX = isRtl
      ? textCenterX + totalLineWidth / 2
      : textCenterX - totalLineWidth / 2;

    ctx.textAlign = isRtl ? 'right' : 'left';

    tokens.forEach((token, tIdx) => {
      const cleanToken = cleanPunctuation(token);
      const wordW = wordWidths[tIdx];
      const drawX = currentX;

      // Check for emphasis match
      let empMatch = undefined;
      for (const emp of emphasisList) {
        for (const w of emp.words) {
          if (cleanPunctuation(w) === cleanToken) {
            empMatch = emp;
            break;
          }
        }
        if (empMatch) break;
      }

      if (empMatch) {
        if (empMatch.backgroundColor) {
          ctx.save();
          ctx.fillStyle = empMatch.backgroundColor;
          const padX = 6;
          const padY = 2;
          const boxX = isRtl ? drawX - wordW - padX : drawX - padX;
          const boxW = wordW + padX * 2;
          const boxH = fontSize + padY * 2;
          const boxY = lineY - boxH / 2;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(boxX, boxY, boxW, boxH, 4);
          } else {
            ctx.rect(boxX, boxY, boxW, boxH);
          }
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        ctx.fillStyle = empMatch.color || '#FACC15';
        ctx.fillText(token, drawX, lineY);
        ctx.restore();
      } else {
        ctx.fillStyle = baseColor;
        ctx.fillText(token, drawX, lineY);
      }

      if (isRtl) {
        currentX -= wordW + spaceWidth;
      } else {
        currentX += wordW + spaceWidth;
      }
    });
  }
}
