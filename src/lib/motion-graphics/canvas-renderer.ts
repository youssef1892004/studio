import {
  evaluateMotionSceneAtTime,
  inspectMotionDocumentCompatibility,
} from './evaluator';
import {
  renderProceduralFxToCanvas,
  resolveCssGradientOrFill,
} from './procedural-fx-canvas';
import {
  EvaluatedElementState,
  MotionArtDirection,
  MotionCompatibilityWarning,
  MotionGraphicsDocument,
} from './types';
import { computeCroppedMediaDrawRect } from '../composition/media-crop';

export interface CanvasRenderOptions {
  onCompatibilityWarning?: (warning: MotionCompatibilityWarning) => void;
  layerId?: string;
}

const ARABIC_UNICODE_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_COMBINING_MARK_RE = /[\u064B-\u065F\u0670]/;
const LTR_EMBEDDED_RUN_RE = /[A-Za-z0-9][A-Za-z0-9._:/+\-%]*(?:\s+[A-Za-z0-9][A-Za-z0-9._:/+\-%]*)*/g;

interface WrappedLineSpan {
  text: string;
  start: number;
  end: number;
}

interface HighlightMatchRange {
  start: number;
  end: number;
}

/**
 * Deterministic Canvas 2D rasterizer for Motion Graphics scenes.
 *
 * Guarantees 100% parity between preview and WebCodecs/WebGPU export pipeline:
 * - Draws evaluated elements at exact frame timestamp `t`.
 * - Consumes MotionArtDirection palette, backgroundTreatments, and lightingAtmosphere.
 * - Renders typography with proper Arabic RTL direction and metrics.
 * - Renders cards, geometric shapes, gradients, drop shadows, and progress bars.
 * - Interpolates metric numbers and progress percentages with zero drift.
 * - Completely free of unintended hardcoded blue defaults (uses neutral fallbacks when artDirection is omitted).
 */
export class DeterministicMotionGraphicsCanvasRenderer {
  private static emittedWarningKeys: Set<string> = new Set();
  private static lastRenderWarnings: MotionCompatibilityWarning[] = [];

  /**
   * Statically inspects a MotionGraphicsDocument and returns all compatibility warnings
   * (unsupported `procedural_fx` primitives, animation presets, or element types).
   */
  public static inspectCompatibility(doc?: MotionGraphicsDocument | null): MotionCompatibilityWarning[] {
    return inspectMotionDocumentCompatibility(doc);
  }

  /**
   * Returns compatibility warnings captured during the most recent `renderScene` invocation.
   */
  public static getLastRenderWarnings(): MotionCompatibilityWarning[] {
    return [...this.lastRenderWarnings];
  }

  public static clearCompatibilityWarningCache(): void {
    this.emittedWarningKeys.clear();
    this.lastRenderWarnings = [];
  }

  private static recordCompatibilityWarning(
    docId: string,
    warning: MotionCompatibilityWarning,
    options?: CanvasRenderOptions
  ): void {
    this.lastRenderWarnings.push(warning);
    options?.onCompatibilityWarning?.(warning);
    const dedupeKey = `${docId}::${warning.code}::${warning.elementId}::${warning.detail}`;
    if (!this.emittedWarningKeys.has(dedupeKey)) {
      if (this.emittedWarningKeys.size >= 512) {
        this.emittedWarningKeys.clear();
      }
      this.emittedWarningKeys.add(dedupeKey);
      console.warn(`[MotionGraphicsCanvasRenderer] ${warning.message}`);
    }
  }

  /**
   * Renders a complete Motion Graphics scene onto a target 2D canvas context at timestamp `timeSeconds`.
   */
  public static renderScene(
    ctx: CanvasRenderingContext2D,
    doc: MotionGraphicsDocument,
    timeSeconds: number,
    renderWidth: number = doc.width,
    renderHeight: number = doc.height,
    imageBitmaps?: Map<string, any>,
    options?: CanvasRenderOptions
  ): void {
    this.lastRenderWarnings = [];
    const docW = doc.width || 1920;
    const docH = doc.height || 1080;
    const scaleX = renderWidth / docW;
    const scaleY = renderHeight / docH;

    const art = doc.artDirection;
    const pal = art?.palette;
    const bgGradient = doc.backgroundGradient || pal?.backgroundGradient;
    const bgColor = doc.backgroundColor || pal?.background || '#090D16';
    const docDur = Math.max(0.1, doc.duration || 5.0);
    const bgProgress = Math.max(0, Math.min(1, timeSeconds / docDur));
    const hasCameraRig = Boolean(doc.metadata?.cameraRig && doc.metadata.cameraRig.enabled !== false);
    const bgAnim = doc.backgroundAnimation || (hasCameraRig ? 'none' : 'subtle-zoom');

    const isTransparentBg = doc.backgroundType === 'transparent' || doc.backgroundColor === 'transparent';

    ctx.clearRect(0, 0, renderWidth, renderHeight);
    ctx.save();

    if (!isTransparentBg) {
      // Background Dynamic Camera Push (Phase 7E Motion Continuity)
    if (bgAnim === 'subtle-zoom') {
      const bgScale = 1.0 + 0.05 * bgProgress;
      ctx.translate(renderWidth / 2, renderHeight / 2);
      ctx.scale(bgScale, bgScale);
      ctx.translate(-renderWidth / 2, -renderHeight / 2);
    } else if (bgAnim === 'pan-left') {
      const panX = renderWidth * 0.03 * (bgProgress - 0.5);
      ctx.translate(panX, 0);
    } else if (bgAnim === 'pan-right') {
      const panX = -renderWidth * 0.03 * (bgProgress - 0.5);
      ctx.translate(panX, 0);
    }

    // 1. Draw Background (Parity with artDirection & Compiler)
    if (bgGradient && bgGradient.includes('radial-gradient')) {
      const grad = ctx.createRadialGradient(
        renderWidth * 0.5, renderHeight * 0.35, 0,
        renderWidth * 0.5, renderHeight * 0.5, Math.max(renderWidth, renderHeight) * 0.75
      );
      const colorMatches = bgGradient.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g);
      if (colorMatches && colorMatches.length >= 2) {
        grad.addColorStop(0, colorMatches[0]);
        grad.addColorStop(1, colorMatches[colorMatches.length - 1]);
      } else {
        grad.addColorStop(0, pal?.surface || '#1E293B');
        grad.addColorStop(1, bgColor);
      }
      ctx.fillStyle = grad;
    } else if (bgGradient && bgGradient.includes('linear-gradient')) {
      const grad = ctx.createLinearGradient(0, 0, 0, renderHeight);
      const colorMatches = bgGradient.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g);
      if (colorMatches && colorMatches.length >= 2) {
        grad.addColorStop(0, colorMatches[0]);
        grad.addColorStop(1, colorMatches[colorMatches.length - 1]);
      } else {
        grad.addColorStop(0, pal?.surface || '#1E293B');
        grad.addColorStop(1, bgColor);
      }
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = bgColor;
    }
    ctx.fillRect(0, 0, renderWidth, renderHeight);

    // 1b. Background Treatment & Texture (Phase 7E Parity with Compiler)
    const bgTreatmentType = art?.backgroundTreatment?.type || (typeof (art?.backgroundTreatment as any) === 'string' ? (art?.backgroundTreatment as any) : undefined);
    if (bgTreatmentType === 'grid') {
      const gridSize = 60 * scaleX;
      ctx.strokeStyle = pal?.surfaceBorder || 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 0; gx <= renderWidth; gx += gridSize) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, renderHeight);
      }
      for (let gy = 0; gy <= renderHeight; gy += gridSize) {
        ctx.moveTo(0, gy);
        ctx.lineTo(renderWidth, gy);
      }
      ctx.stroke();
    } else if (bgTreatmentType === 'mesh' && pal) {
      // Soft ambient mesh gradient blooms
      const mesh1 = ctx.createRadialGradient(renderWidth * 0.2, renderHeight * 0.2, 0, renderWidth * 0.2, renderHeight * 0.2, renderWidth * 0.5);
      mesh1.addColorStop(0, (pal.primary || '#FFFFFF') + '26');
      mesh1.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mesh1;
      ctx.fillRect(0, 0, renderWidth, renderHeight);

      const mesh2 = ctx.createRadialGradient(renderWidth * 0.8, renderHeight * 0.7, 0, renderWidth * 0.8, renderHeight * 0.7, renderWidth * 0.5);
      mesh2.addColorStop(0, (pal.accent || 'rgba(255, 255, 255, 0.75)') + '20');
      mesh2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mesh2;
      ctx.fillRect(0, 0, renderWidth, renderHeight);
    }

    // 1c. Lighting Atmosphere (Phase 7E Parity with Compiler)
    if (art?.lightingAtmosphere === 'subtle-glow' && pal) {
      const glow = ctx.createRadialGradient(renderWidth * 0.5, 0, 0, renderWidth * 0.5, 0, renderHeight * 0.85);
      glow.addColorStop(0, (pal.accent || pal.primary) + '2e');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, renderWidth, renderHeight);
    } else if (art?.lightingAtmosphere === 'soft-ambient' && pal) {
      const warm = ctx.createRadialGradient(renderWidth * 0.5, renderHeight * 0.5, 0, renderWidth * 0.5, renderHeight * 0.5, renderWidth * 0.75);
      warm.addColorStop(0, (pal.highlight || pal.accent) + '1f');
      warm.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = warm;
      ctx.fillRect(0, 0, renderWidth, renderHeight);
    } else if (art?.lightingAtmosphere === 'high-contrast' && pal) {
      const neon = ctx.createRadialGradient(renderWidth * 0.5, renderHeight * 0.3, 0, renderWidth * 0.5, renderHeight * 0.3, renderWidth * 0.6);
      neon.addColorStop(0, (pal.primary) + '29');
      neon.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = neon;
      ctx.fillRect(0, 0, renderWidth, renderHeight);
    }
    }

    // Restore background camera transform to unscaled canvas before scaling design space
    ctx.restore();

    ctx.save();
    // Apply document coordinate scale so all subpixel vector rendering,
    // font metrics, coordinates, and shapes scale identically
    ctx.scale(scaleX, scaleY);

    // 2. Evaluate all elements at timestamp in doc coordinates
    const evaluatedElements = evaluateMotionSceneAtTime(doc, timeSeconds, docW, docH);
    const docId = doc.id || 'motion_doc';

    // 3. Surface any compatibility warnings explicitly & render visible elements in z-index order
    for (const elState of evaluatedElements) {
      if (elState.compatibilityWarnings && elState.compatibilityWarnings.length > 0) {
        for (const w of elState.compatibilityWarnings) {
          this.recordCompatibilityWarning(docId, w, options);
        }
      }
      if (!elState.isVisible || elState.opacity <= 0.001) continue;

      this.renderElement(ctx, elState, docW, docH, imageBitmaps, art, doc, options?.layerId);
    }

    ctx.restore();
  }

  private static resolveCanvasCompositeOp(mixBlendMode?: string): GlobalCompositeOperation | undefined {
    if (!mixBlendMode) return undefined;
    switch (mixBlendMode) {
      case 'screen':
      case 'multiply':
      case 'overlay':
      case 'lighten':
      case 'darken':
      case 'lighter':
        return mixBlendMode;
      case 'plus-lighter':
      case 'add':
        return 'lighter';
      default:
        return undefined;
    }
  }

  private static renderElement(
    ctx: CanvasRenderingContext2D,
    state: EvaluatedElementState,
    canvasWidth: number,
    canvasHeight: number,
    imageBitmaps?: Map<string, any>,
    artDirection?: MotionArtDirection,
    doc?: MotionGraphicsDocument,
    layerId?: string
  ): void {
    const { element, x, y, width, height, scale, rotation, opacity, displayValue, progress } = state;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

    const compositeOp = this.resolveCanvasCompositeOp(element.mixBlendMode);
    if (compositeOp) {
      try {
        ctx.globalCompositeOperation = compositeOp;
      } catch {}
    }

    // Apply 2D / 2.5D Camera Rig & Per-Layer Parallax Transform around camera origin
    if (state.cameraTransform) {
      const cam = state.cameraTransform;
      ctx.translate(cam.originX + cam.txPx, cam.originY + cam.tyPx);
      if (Math.abs(cam.rotateDeg) > 0.001) {
        ctx.rotate((cam.rotateDeg * Math.PI) / 180);
      }
      if (Math.abs(cam.rotateXDeg) > 0.01 || Math.abs(cam.rotateYDeg) > 0.01) {
        const radX = (cam.rotateXDeg * Math.PI) / 180;
        const radY = (cam.rotateYDeg * Math.PI) / 180;
        const perspFactor = 0.35 * (Math.max(canvasWidth, canvasHeight) / Math.max(600, cam.perspectivePx));
        const cosY = Math.cos(radY);
        const cosX = Math.cos(radX);
        const skewY = Math.sin(radY) * perspFactor;
        const skewX = -Math.sin(radX) * perspFactor;
        if (typeof ctx.transform === 'function') {
          ctx.transform(cosY, skewY, skewX, cosX, 0, 0);
        }
      }
      if (Math.abs(cam.scale - 1) > 0.0001) {
        ctx.scale(cam.scale, cam.scale);
      }
      ctx.translate(-cam.originX, -cam.originY);
    }

    // Directional Wipe Clipping (Phase 7C + symmetrical curtain_reveal & wipe_out)
    if (state.wipeDirection && typeof state.wipeProgress === 'number' && state.wipeProgress < 0.999) {
      const wp = Math.max(0, Math.min(1, state.wipeProgress));
      ctx.beginPath();
      if (state.wipeDirection === 'left') {
        ctx.rect(x, y, width * wp, height);
      } else if (state.wipeDirection === 'right' || state.wipeDirection === 'wipe_out_left') {
        ctx.rect(x + width * (1 - wp), y, width * wp, height);
      } else if (state.wipeDirection === 'down') {
        ctx.rect(x, y, width, height * wp);
      } else if (state.wipeDirection === 'up') {
        ctx.rect(x, y + height * (1 - wp), width, height * wp);
      } else if (state.wipeDirection === 'center_x') {
        const revealW = width * wp;
        ctx.rect(x + (width - revealW) / 2, y, revealW, height);
      }
      ctx.clip();
    }

    // Translate to center for scaling and rotation
    const centerX = x + width / 2;
    const centerY = y + height / 2;

    ctx.translate(centerX, centerY);
    if (rotation !== 0) {
      ctx.rotate((rotation * Math.PI) / 180);
    }
    const effScaleX = scale * (state.scaleX ?? 1);
    const effScaleY = scale * (state.scaleY ?? 1);
    if (effScaleX !== 1 || effScaleY !== 1) {
      ctx.scale(effScaleX, effScaleY);
    }
    // Return to top-left of element
    ctx.translate(-width / 2, -height / 2);

    switch (element.type) {
      case 'shape':
      case 'card':
      case 'badge':
      case 'divider':
      case 'region':
      case 'container': {
        this.renderShapeOrCard(ctx, element, width, height, state, artDirection);
        // Honor evaluated displayValue on badges and animated cards (including typewriter/counter reveals)
        const usesDynamicDisplayValue =
          element.type === 'badge' ||
          Boolean(state.showTypewriterCursor) ||
          (typeof displayValue === 'string' &&
            displayValue.length > 0 &&
            displayValue !== (element.content || element.text || ''));
        const innerText = usesDynamicDisplayValue
          ? String(displayValue ?? '')
          : String(element.content || element.text || '');
        if (innerText || state.showTypewriterCursor) {
          this.renderText(
            ctx,
            element,
            width,
            height,
            innerText || '',
            state.highlightProgress,
            artDirection,
            state.showTypewriterCursor
          );
        }
        break;
      }

      case 'text':
      case 'counter': {
        this.renderText(
          ctx,
          element,
          width,
          height,
          String(displayValue ?? ''),
          state.highlightProgress,
          artDirection,
          state.showTypewriterCursor
        );
        break;
      }

      case 'progress_bar':
      case 'progressBar': {
        this.renderProgressBar(ctx, element, width, height, progress, artDirection);
        break;
      }

      case 'waveform': {
        this.renderWaveform(ctx, element, width, height, progress, artDirection);
        break;
      }

      case 'image':
      case 'video': {
        this.renderImage(ctx, element, width, height, imageBitmaps, state, artDirection, layerId);
        break;
      }

      case 'procedural_fx': {
        const fxKind = String(element.fxKind || (element as any).proceduralKind || '');
        renderProceduralFxToCanvas({
          ctx,
          fxKind,
          fxConfig: element.fxConfig,
          width,
          height,
          localTimeSec: state.localTime ?? 0,
          elementDurationSec: state.elementDuration ?? doc?.duration ?? 5.0,
          primaryColor:
            element.fillColor ||
            doc?.styleTokens?.primaryColor ||
            artDirection?.palette.primary,
          secondaryColor:
            element.strokeColor ||
            artDirection?.palette.secondary,
          accentColor:
            element.highlightColor ||
            doc?.styleTokens?.accentColor ||
            artDirection?.palette.accent,
        });
        break;
      }
    }

    ctx.restore();
  }

  private static renderWaveform(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    progress: number,
    artDirection?: MotionArtDirection
  ): void {
    const barCount = 24;
    const barSpacing = width / barCount;
    const barWidth = Math.max(3, barSpacing * 0.55);
    const centerY = height / 2;
    const color = element.color || element.fillColor || artDirection?.palette.primary || 'rgba(255, 255, 255, 0.85)';

    ctx.save();
    ctx.fillStyle = color;

    for (let i = 0; i < barCount; i++) {
      const normIdx = i / barCount;
      const wave = Math.sin(normIdx * Math.PI * 3 + (progress / 10)) * 0.4 + 0.5;
      const barH = Math.max(6, wave * height * 0.8);
      const bx = i * barSpacing + (barSpacing - barWidth) / 2;
      const by = centerY - barH / 2;

      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, barWidth, barH, barWidth / 2);
      } else {
        ctx.rect(bx, by, barWidth, barH);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  private static renderShapeOrCard(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    state?: EvaluatedElementState,
    artDirection?: MotionArtDirection
  ): void {
    const radius = state?.borderRadius ?? element.borderRadius ?? 0;
    const isCircle = element.shapeKind === 'circle' || element.shapeType === 'circle';
    const cssBgFill =
      typeof element.background === 'string'
        ? resolveCssGradientOrFill(ctx, element.background, width, height)
        : undefined;
    const fill =
      cssBgFill ||
      element.backgroundColor ||
      element.fillColor ||
      (element.type === 'card' ? artDirection?.palette.surface : undefined);

    // Soft radial falloff for blurred circular ambient orbs
    if (isCircle && typeof fill === 'string' && typeof element.filter === 'string' && element.filter.includes('blur')) {
      const r = Math.min(width, height) / 2;
      if (r > 0) {
        const grad = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, r);
        grad.addColorStop(0, fill);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, r, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
    }

    ctx.beginPath();
    if (isCircle) {
      const r = Math.min(width, height) / 2;
      ctx.arc(width / 2, height / 2, r, 0, Math.PI * 2);
    } else if (radius > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(0, 0, width, height, radius);
    } else {
      ctx.rect(0, 0, width, height);
    }

    // Shadow
    if (element.boxShadow) {
      const isGlowingLine = element.type === 'divider' || height <= 8;
      ctx.shadowColor = isGlowingLine && typeof fill === 'string' ? fill : 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = isGlowingLine ? 16 : 20;
      ctx.shadowOffsetY = isGlowingLine ? 0 : 6;
    }

    // Fill
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }

    // Reset shadow before stroke
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Stroke
    const stroke = element.borderColor || element.strokeColor || (element.type === 'card' ? artDirection?.palette.surfaceBorder : undefined);
    const strokeW = element.borderWidth ?? element.strokeWidth;
    if (stroke && strokeW) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeW;
      ctx.stroke();
    }
  }

  private static splitGraphemeClusters(word: string): string[] {
    const chars = Array.from(word);
    const clusters: string[] = [];
    for (const ch of chars) {
      if (clusters.length > 0 && ARABIC_COMBINING_MARK_RE.test(ch)) {
        clusters[clusters.length - 1] += ch;
      } else {
        clusters.push(ch);
      }
    }
    return clusters;
  }

  private static wrapTextWithSpans(
    ctx: CanvasRenderingContext2D,
    fullText: string,
    maxLineWidth: number
  ): WrappedLineSpan[] {
    const spans: WrappedLineSpan[] = [];
    let cursor = 0;
    const paragraphs = fullText.split('\n');

    for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
      const para = paragraphs[pIdx];
      const paraStart = cursor;
      cursor += para.length + (pIdx < paragraphs.length - 1 ? 1 : 0);

      if (!para) {
        spans.push({ text: '', start: paraStart, end: paraStart });
        continue;
      }

      if (ctx.measureText(para).width <= maxLineWidth) {
        spans.push({ text: para, start: paraStart, end: paraStart + para.length });
        continue;
      }

      // Tokenize keeping exact character offsets inside `fullText`
      const tokens: Array<{ text: string; start: number; end: number }> = [];
      const tokenRe = /\S+/g;
      let m: RegExpExecArray | null;
      while ((m = tokenRe.exec(para)) !== null) {
        tokens.push({
          text: m[0],
          start: paraStart + m.index,
          end: paraStart + m.index + m[0].length,
        });
      }

      if (tokens.length === 0) {
        spans.push({ text: para, start: paraStart, end: paraStart + para.length });
        continue;
      }

      let curText = '';
      let curStart = tokens[0].start;
      let curEnd = tokens[0].start;

      const flushCurrent = () => {
        if (curText) {
          spans.push({ text: curText, start: curStart, end: curEnd });
          curText = '';
        }
      };

      const pushOversizedToken = (tok: { text: string; start: number; end: number }) => {
        const clusters = this.splitGraphemeClusters(tok.text);
        let chunk = '';
        let chunkStart = tok.start;
        let offset = tok.start;
        for (const cl of clusters) {
          const candidate = chunk + cl;
          if (chunk && ctx.measureText(candidate).width > maxLineWidth) {
            spans.push({ text: chunk, start: chunkStart, end: offset });
            chunk = cl;
            chunkStart = offset;
          } else {
            chunk = candidate;
          }
          offset += cl.length;
        }
        if (chunk) {
          curText = chunk;
          curStart = chunkStart;
          curEnd = offset;
        }
      };

      for (const tok of tokens) {
        if (!curText) {
          if (ctx.measureText(tok.text).width > maxLineWidth) {
            pushOversizedToken(tok);
          } else {
            curText = tok.text;
            curStart = tok.start;
            curEnd = tok.end;
          }
          continue;
        }

        const candidate = `${curText} ${tok.text}`;
        if (ctx.measureText(candidate).width <= maxLineWidth) {
          curText = candidate;
          curEnd = tok.end;
        } else {
          flushCurrent();
          if (ctx.measureText(tok.text).width > maxLineWidth) {
            pushOversizedToken(tok);
          } else {
            curText = tok.text;
            curStart = tok.start;
            curEnd = tok.end;
          }
        }
      }
      flushCurrent();
    }

    return spans;
  }

  private static applyBidiIsolation(
    line: string,
    isRtl: boolean,
    supportsZeroWidthBidi: boolean
  ): string {
    if (!supportsZeroWidthBidi || !isRtl || !line) return line;
    if (!ARABIC_UNICODE_RE.test(line)) {
      return `\u2066${line}\u2069`;
    }
    const isolated = line.replace(LTR_EMBEDDED_RUN_RE, (run) => `\u2066${run}\u2069`);
    return `\u2067${isolated}\u2069`;
  }

  private static findHighlightRanges(line: string, highlightWords: string[]): HighlightMatchRange[] {
    if (!line || highlightWords.length === 0) return [];
    const sortedPhrases = [...highlightWords]
      .map((w) => w.trim())
      .filter((w) => w.length > 0)
      .sort((a, b) => b.length - a.length);
    if (sortedPhrases.length === 0) return [];

    const lowerLine = line.toLowerCase();
    const rawMatches: HighlightMatchRange[] = [];

    for (const phrase of sortedPhrases) {
      const needle = phrase.toLowerCase();
      let searchFrom = 0;
      while (searchFrom < lowerLine.length) {
        const idx = lowerLine.indexOf(needle, searchFrom);
        if (idx === -1) break;
        const end = idx + needle.length;
        // Enforce token boundaries around Latin/digit runs so partial substrings don't falsely match
        const prevChar = idx > 0 ? lowerLine[idx - 1] : '';
        const nextChar = end < lowerLine.length ? lowerLine[end] : '';
        const boundaryOk =
          (!prevChar || !/[a-z0-9\u0600-\u06FF]/i.test(prevChar)) &&
          (!nextChar || !/[a-z0-9\u0600-\u06FF]/i.test(nextChar));
        if (boundaryOk) {
          rawMatches.push({ start: idx, end });
        }
        searchFrom = end;
      }
    }

    if (rawMatches.length === 0) return [];
    rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged: HighlightMatchRange[] = [];
    for (const r of rawMatches) {
      const prev = merged[merged.length - 1];
      if (!prev || r.start >= prev.end) {
        merged.push(r);
      } else if (r.end > prev.end) {
        prev.end = r.end;
      }
    }
    return merged;
  }

  private static renderText(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    textContent: string,
    highlightProgress: number = 0,
    artDirection?: MotionArtDirection,
    showTypewriterCursor: boolean = false
  ): void {
    if (!textContent && !showTypewriterCursor) return;

    const baseFontSize = Math.max(10, Number(element.fontSize) || 36);
    const fontFamily =
      element.fontFamily ||
      (artDirection?.typographyDirection === 'editorial' ? 'Cairo, serif' : 'Cairo, Inter, sans-serif');
    const fontWeight = element.fontWeight || '700';
    const resolvedTextColor = element.textColor || element.color || artDirection?.palette.text || '#FFFFFF';
    const lineHeightMult =
      typeof element.lineHeight === 'number' && element.lineHeight > 0.8 ? element.lineHeight : 1.25;

    const fullTextSource = String(element.content ?? element.text ?? textContent ?? '');
    const probeText = fullTextSource || textContent;
    const hasArabic = ARABIC_UNICODE_RE.test(probeText);
    const isRtl =
      element.direction === 'rtl' ? true : element.direction === 'ltr' ? false : hasArabic;

    const textAlign: 'left' | 'center' | 'right' = element.textAlign || 'center';
    const innerPadX = Math.max(10, Math.min(24, Math.round(width * 0.06)));
    const innerPadY = Math.max(4, Math.min(16, Math.round(height * 0.06)));
    const availW = Math.max(20, width - innerPadX * 2);
    const availH = Math.max(14, height - innerPadY * 2);

    ctx.save();
    // Strict box clip guarantees zero pixels can ever spill outside card/badge/text bounds
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();

    try {
      if ('direction' in ctx) {
        (ctx as any).direction = isRtl ? 'rtl' : 'ltr';
      }
    } catch {}

    // Never apply positive letterSpacing on Arabic cursive text (breaks ligatures)
    const rawLetterSpacing =
      typeof element.letterSpacing === 'number' && Number.isFinite(element.letterSpacing)
        ? element.letterSpacing
        : 0;
    const effectiveLetterSpacing = hasArabic ? 0 : rawLetterSpacing;
    try {
      if ('letterSpacing' in ctx) {
        (ctx as any).letterSpacing = effectiveLetterSpacing !== 0 ? `${effectiveLetterSpacing}px` : '0px';
      }
    } catch {}

    ctx.fillStyle = resolvedTextColor;
    ctx.textBaseline = 'middle';

    // Handle empty initial typewriter state (cursor only)
    if (!textContent) {
      if (showTypewriterCursor) {
        ctx.font = `${fontWeight} ${baseFontSize}px ${fontFamily}`;
        const cursorW = Math.max(2, Math.round(baseFontSize * 0.08));
        const cursorH = Math.round(baseFontSize * 0.88);
        const anchorX =
          textAlign === 'left'
            ? innerPadX
            : textAlign === 'right'
              ? width - innerPadX
              : width / 2;
        const cx =
          textAlign === 'right'
            ? anchorX - cursorW - 2
            : textAlign === 'center'
              ? anchorX - cursorW / 2
              : anchorX + 2;
        ctx.fillStyle = element.highlightColor || artDirection?.palette.accent || resolvedTextColor;
        ctx.fillRect(cx, height / 2 - cursorH / 2, cursorW, cursorH);
      }
      ctx.restore();
      return;
    }

    // Zero-jump layout stability: for partial typewriter / word reveals, compute line wrapping
    // and shrink-to-fit ONCE against the full target string so earlier lines never jump!
    const isPartialReveal =
      fullTextSource.length > textContent.length && fullTextSource.startsWith(textContent);
    const layoutSource = isPartialReveal ? fullTextSource : textContent;

    const minFontSize = Math.max(10, Math.round(baseFontSize * 0.6));
    let fontSize = baseFontSize;
    let layoutSpans: WrappedLineSpan[] = [];
    let lineHeight = fontSize * lineHeightMult;

    for (let attempt = 0; attempt < 7; attempt++) {
      ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
      layoutSpans = this.wrapTextWithSpans(ctx, layoutSource, availW);
      lineHeight = fontSize * lineHeightMult;
      const totalH = layoutSpans.length * lineHeight;
      const widest = layoutSpans.reduce((m, s) => Math.max(m, ctx.measureText(s.text).width), 0);
      if ((totalH <= availH + 2 && widest <= availW + 2) || fontSize <= minFontSize) {
        break;
      }
      const heightScale = totalH > availH ? availH / totalH : 1;
      const widthScale = widest > availW ? availW / widest : 1;
      const nextSize = Math.floor(fontSize * Math.min(0.92, Math.max(0.72, Math.min(heightScale, widthScale))));
      fontSize = Math.max(minFontSize, Math.min(fontSize - 1, nextSize));
    }

    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    lineHeight = fontSize * lineHeightMult;
    const totalBlockHeight = layoutSpans.length * lineHeight;
    const startY =
      totalBlockHeight <= height
        ? height / 2 - totalBlockHeight / 2 + lineHeight / 2
        : innerPadY + lineHeight / 2;

    const supportsZeroWidthBidi =
      typeof ctx.measureText === 'function' && ctx.measureText('\u2066').width === 0;

    // Derive visible substring per fixed layout line
    const visibleLines = layoutSpans.map((span) => {
      if (!isPartialReveal) {
        return { full: span.text, visible: span.text };
      }
      const revealEnd = Math.min(span.end, textContent.length);
      if (revealEnd <= span.start) {
        return { full: span.text, visible: '' };
      }
      const vis = textContent.slice(span.start, revealEnd).trimEnd();
      return { full: span.text, visible: vis };
    });

    const rawHighlightWords: string[] = Array.isArray(element.highlightWords)
      ? element.highlightWords.map((w: any) => String(w || '').trim()).filter(Boolean)
      : [];
    const hasKeywordHighlights = rawHighlightWords.length > 0;
    const hlColor =
      element.highlightColor || artDirection?.palette.highlight || 'rgba(56, 189, 248, 0.35)';

    // Draw keyword highlight pills (works on all entrances) OR legacy full-line highlight sweep
    if (hasKeywordHighlights || highlightProgress > 0) {
      const effectiveSweep = highlightProgress > 0 ? Math.max(0, Math.min(1, highlightProgress)) : 1;
      ctx.save();
      ctx.fillStyle = hlColor;

      for (let i = 0; i < visibleLines.length; i++) {
        const { full, visible } = visibleLines[i];
        if (!visible) continue;

        const fullLineW = ctx.measureText(full).width;
        const visLineW = ctx.measureText(visible).width;
        const refW = isPartialReveal ? fullLineW : visLineW;
        const lineLeftX =
          textAlign === 'center'
            ? width / 2 - refW / 2
            : textAlign === 'left'
              ? innerPadX
              : width - innerPadX - refW;
        const lineRightX = lineLeftX + refW;
        const lineY = startY + i * lineHeight;

        if (hasKeywordHighlights) {
          const ranges = this.findHighlightRanges(visible, rawHighlightWords);
          const padX = Math.max(4, Math.round(fontSize * 0.14));
          const pillH = fontSize * 1.02;
          const pillY = lineY - pillH / 2;
          const pillR = Math.min(8, Math.round(pillH * 0.22));

          for (const range of ranges) {
            const prefixW = ctx.measureText(visible.slice(0, range.start)).width;
            const matchW = ctx.measureText(visible.slice(range.start, range.end)).width;
            if (matchW <= 0) continue;

            const boxW = matchW + padX * 2;
            const sweepW = Math.min(boxW, boxW * effectiveSweep);
            const rawBoxLeft = isRtl
              ? lineRightX - prefixW - matchW - padX
              : lineLeftX + prefixW - padX;
            const sweepX = isRtl ? rawBoxLeft + (boxW - sweepW) : rawBoxLeft;

            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(sweepX, pillY, sweepW, pillH, pillR);
            } else {
              ctx.rect(sweepX, pillY, sweepW, pillH);
            }
            ctx.fill();
          }
        } else {
          // Legacy full-line highlight sweep (RTL-aware even when textAlign === 'center')
          const pillH = fontSize * 0.92;
          const pillY = lineY - pillH / 2;
          const sweepW = Math.min(visLineW, visLineW * effectiveSweep);
          const visLeft =
            textAlign === 'center'
              ? width / 2 - visLineW / 2
              : textAlign === 'left'
                ? innerPadX
                : width - innerPadX - visLineW;
          const sweepX = isRtl ? visLeft + visLineW - sweepW : visLeft;

          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(sweepX, pillY, sweepW, pillH, 6);
          } else {
            ctx.rect(sweepX, pillY, sweepW, pillH);
          }
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Optional text shadow
    if (element.textShadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
    }

    ctx.fillStyle = resolvedTextColor;
    let lastVisibleIdx = -1;
    let lastVisLeftX = innerPadX;
    let lastVisW = 0;

    for (let i = 0; i < visibleLines.length; i++) {
      const { full, visible } = visibleLines[i];
      if (!visible) continue;

      const lineY = startY + i * lineHeight;
      const drawnText = this.applyBidiIsolation(visible, isRtl, supportsZeroWidthBidi);
      const visW = ctx.measureText(visible).width;

      if (isPartialReveal && textAlign === 'center') {
        // Anchor partial centered reveal to the fixed final line start edge so characters never shift horizontally
        const fullW = ctx.measureText(full).width;
        const fixedLeftX = width / 2 - fullW / 2;
        const fixedRightX = width / 2 + fullW / 2;
        ctx.textAlign = isRtl ? 'right' : 'left';
        const fixedDrawX = isRtl ? fixedRightX : fixedLeftX;
        ctx.fillText(drawnText, fixedDrawX, lineY);
        lastVisLeftX = isRtl ? fixedRightX - visW : fixedLeftX;
      } else {
        ctx.textAlign = textAlign;
        const drawX =
          textAlign === 'left'
            ? innerPadX
            : textAlign === 'right'
              ? width - innerPadX
              : width / 2;
        ctx.fillText(drawnText, drawX, lineY);
        lastVisLeftX =
          textAlign === 'center'
            ? width / 2 - visW / 2
            : textAlign === 'left'
              ? innerPadX
              : width - innerPadX - visW;
      }

      lastVisibleIdx = i;
      lastVisW = visW;
    }

    if (showTypewriterCursor && lastVisibleIdx >= 0) {
      const lastY = startY + lastVisibleIdx * lineHeight;
      const cursorW = Math.max(2, Math.round(fontSize * 0.08));
      const cursorH = Math.round(fontSize * 0.88);
      const cursorX = isRtl
        ? Math.max(innerPadX, lastVisLeftX - cursorW - 4)
        : Math.min(width - innerPadX - cursorW, lastVisLeftX + lastVisW + 4);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.fillStyle = element.highlightColor || artDirection?.palette.accent || resolvedTextColor;
      ctx.fillRect(cursorX, lastY - cursorH / 2, cursorW, cursorH);
    }

    ctx.restore();
  }

  private static renderProgressBar(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    currentProgressPercent: number,
    artDirection?: MotionArtDirection
  ): void {
    const trackRadius = height / 2;

    // 1. Draw track
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(0, 0, width, height, trackRadius);
    } else {
      ctx.rect(0, 0, width, height);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.fill();

    // 2. Draw progress fill
    const fillWidth = Math.max(0, Math.min(width, (currentProgressPercent / 100) * width));
    if (fillWidth > 0) {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(0, 0, fillWidth, height, trackRadius);
      } else {
        ctx.rect(0, 0, fillWidth, height);
      }
      ctx.fillStyle = element.backgroundColor || element.fillColor || artDirection?.palette.primary || 'rgba(255, 255, 255, 0.9)';
      ctx.fill();
    }
  }

  private static domImageCache: Map<string, HTMLImageElement> = new Map();
  private static resolvedDataUrlCache: Map<string, string> = new Map();
  private static failedMediaUrls: Set<string> = new Set();

  public static normalizePlayableUrl(url: unknown): string | undefined {
    if (typeof url !== 'string' || url.trim().length === 0) return undefined;
    const u = url.trim();
    if (u.startsWith('blob:') || u.startsWith('data:') || u.startsWith('/api/')) {
      return u;
    }
    if (u.startsWith('/') && !u.startsWith('//')) {
      return u;
    }
    if (u.startsWith('http://') || u.startsWith('https://')) {
      return `/api/asset-proxy?url=${encodeURIComponent(u)}`;
    }
    if (
      u.startsWith('voicestudio/') ||
      u.startsWith('studio-uploads/') ||
      u.startsWith('uploads/') ||
      u.startsWith('projects/') ||
      /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(u) ||
      /\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)(\?.*)?$/i.test(u)
    ) {
      const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${u.replace(/^\/+/, '')}`;
      return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
    }
    return undefined;
  }

  public static isValidMediaUrl(url: unknown): url is string {
    return Boolean(this.normalizePlayableUrl(url));
  }

  /**
   * Resolves the canonical media URL for an element by checking `src`, `mediaUrl`, `url`,
   * and `content` in priority order, returning only validated URL strings and never
   * treating ordinary display text as a media URL.
   */
  public static resolveElementMediaUrl(element: any): string | undefined {
    if (!element || typeof element !== 'object') return undefined;
    const candidates = [element.src, element.mediaUrl, element.url, element.content];
    for (const candidate of candidates) {
      const normalized = this.normalizePlayableUrl(candidate);
      if (normalized) {
        return normalized;
      }
    }
    return undefined;
  }

  private static shouldUseAnonymousCrossOrigin(url: string): boolean {
    if (url.startsWith('/') && !url.startsWith('//')) return false;
    if (url.startsWith('data:') || url.startsWith('blob:')) return false;
    if (typeof window !== 'undefined' && window.location?.origin && url.startsWith(window.location.origin)) {
      return false;
    }
    return true;
  }

  /**
   * Converts a loaded same-origin or CORS-enabled HTMLImageElement into a self-contained
   * `data:` URL so sandboxed `srcDoc` iframes (`sandbox="allow-scripts"` with opaque `null`
   * origin under `Cross-Origin-Embedder-Policy: require-corp`) can render the exact same
   * decoded image without COEP cross-origin network blocks.
   */
  private static cacheImageAsDataUrl(url: string, img?: HTMLImageElement): string | null {
    const existing = this.resolvedDataUrlCache.get(url);
    if (existing) return existing;

    if (url.startsWith('data:')) {
      this.resolvedDataUrlCache.set(url, url);
      this.failedMediaUrls.delete(url);
      return url;
    }

    const targetImg = img || this.domImageCache.get(url);
    if (
      targetImg &&
      targetImg.complete &&
      (targetImg.naturalWidth > 0 || targetImg.width > 0) &&
      typeof document !== 'undefined'
    ) {
      try {
        const w = targetImg.naturalWidth || targetImg.width;
        const h = targetImg.naturalHeight || targetImg.height;
        const offscreen = document.createElement('canvas');
        offscreen.width = w;
        offscreen.height = h;
        const offCtx = offscreen.getContext('2d');
        if (offCtx) {
          offCtx.drawImage(targetImg, 0, 0, w, h);
          const dataUrl = offscreen.toDataURL('image/png');
          if (dataUrl && dataUrl.startsWith('data:image/')) {
            this.resolvedDataUrlCache.set(url, dataUrl);
            this.failedMediaUrls.delete(url);
            return dataUrl;
          }
        }
      } catch {
        // If canvas is tainted by an external non-CORS resource, fall back to raw URL
      }
    }

    return null;
  }

  /**
   * Returns a map of canonical media URLs (and element IDs) to self-contained `data:` URLs
   * for all decoded images in the given MotionGraphicsDocument.
   */
  public static getResolvedMediaMap(doc?: MotionGraphicsDocument | null): Record<string, string> {
    const result: Record<string, string> = {};
    if (!doc?.elements) return result;

    for (const el of doc.elements) {
      if (el.type !== 'image' && el.type !== 'video' && !(el as any).mediaUrl) continue;
      const rawUrl = this.resolveElementMediaUrl(el);
      if (!rawUrl) continue;

      const dataUrl = this.resolvedDataUrlCache.get(rawUrl) || this.cacheImageAsDataUrl(rawUrl);
      if (dataUrl) {
        result[rawUrl] = dataUrl;
        result[el.id] = dataUrl;
        if (typeof (el as any).src === 'string' && (el as any).src.trim()) {
          result[(el as any).src.trim()] = dataUrl;
        }
        if (typeof (el as any).url === 'string' && (el as any).url.trim()) {
          result[(el as any).url.trim()] = dataUrl;
        }
      }
    }

    return result;
  }

  /**
   * Returns any canonical media URLs in the document that explicitly failed to load.
   */
  public static getFailedMediaUrls(doc?: MotionGraphicsDocument | null): string[] {
    const failed: string[] = [];
    if (!doc?.elements) return failed;

    for (const el of doc.elements) {
      if (el.type !== 'image' && el.type !== 'video' && !(el as any).mediaUrl) continue;
      const rawUrl = this.resolveElementMediaUrl(el);
      if (rawUrl && this.failedMediaUrls.has(rawUrl) && !this.resolvedDataUrlCache.has(rawUrl)) {
        failed.push(rawUrl);
      }
    }

    return failed;
  }

  /**
   * Preloads all image/media URLs referenced in a MotionGraphicsDocument directly into
   * `domImageCache` (and `resolvedDataUrlCache`) and invokes `onImageLoaded` whenever an
   * asset finishes decoding or fails.
   * Returns a cleanup function to detach pending listeners.
   */
  public static preloadSceneImages(
    doc?: MotionGraphicsDocument | null,
    onImageLoaded?: () => void
  ): () => void {
    if (!doc?.elements || typeof window === 'undefined' || typeof Image === 'undefined') {
      return () => {};
    }

    const cleanups: Array<() => void> = [];
    let notifySynchronously = false;

    for (const el of doc.elements) {
      if (el.type !== 'image' && el.type !== 'video' && !(el as any).mediaUrl) continue;
      const rawUrl = this.resolveElementMediaUrl(el);
      if (!rawUrl) continue;

      let img = this.domImageCache.get(rawUrl);
      const isBrokenCached = img && img.complete && img.naturalWidth === 0 && img.width === 0;

      if (!img || isBrokenCached) {
        img = new Image();
        if (this.shouldUseAnonymousCrossOrigin(rawUrl)) {
          img.crossOrigin = 'anonymous';
        }
        this.domImageCache.set(rawUrl, img);
        img.src = rawUrl;
      }

      if (img.complete && (img.naturalWidth > 0 || img.width > 0)) {
        this.failedMediaUrls.delete(rawUrl);
        const hadDataUrl = this.resolvedDataUrlCache.has(rawUrl);
        this.cacheImageAsDataUrl(rawUrl, img);
        if (!hadDataUrl && this.resolvedDataUrlCache.has(rawUrl)) {
          notifySynchronously = true;
        }
        continue;
      }

      const targetImg = img;
      const handleLoad = () => {
        this.failedMediaUrls.delete(rawUrl);
        const finalize = () => {
          this.cacheImageAsDataUrl(rawUrl, targetImg);
          if (onImageLoaded) onImageLoaded();
        };
        if (typeof targetImg.decode === 'function') {
          targetImg.decode().then(finalize, finalize);
        } else {
          finalize();
        }
      };

      const handleError = () => {
        this.failedMediaUrls.add(rawUrl);
        if (onImageLoaded) onImageLoaded();
      };

      targetImg.addEventListener('load', handleLoad);
      targetImg.addEventListener('error', handleError);
      cleanups.push(() => {
        targetImg.removeEventListener('load', handleLoad);
        targetImg.removeEventListener('error', handleError);
      });
    }

    if (notifySynchronously && onImageLoaded) {
      onImageLoaded();
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }

  private static renderImage(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    imageBitmaps?: Map<string, any>,
    state?: EvaluatedElementState,
    artDirection?: MotionArtDirection,
    layerId?: string
  ): void {
    const rawUrl = this.resolveElementMediaUrl(element);
    let bitmap =
      (layerId ? imageBitmaps?.get(`${layerId}::${element.id}`) : null) ||
      imageBitmaps?.get(element.id) ||
      (element.src ? imageBitmaps?.get(element.src) : null) ||
      (element.mediaUrl ? imageBitmaps?.get(element.mediaUrl) : null) ||
      (rawUrl ? imageBitmaps?.get(rawUrl) : null);

    // Browser-side cache lookup if imageBitmaps was not pre-populated
    if (!bitmap && rawUrl && typeof window !== 'undefined') {
      const cached = DeterministicMotionGraphicsCanvasRenderer.domImageCache.get(rawUrl);
      if (cached && cached.complete && (cached.naturalWidth > 0 || cached.width > 0)) {
        bitmap = cached;
        this.cacheImageAsDataUrl(rawUrl, cached);
      } else if (!cached && typeof Image !== 'undefined') {
        try {
          const img = new Image();
          if (this.shouldUseAnonymousCrossOrigin(rawUrl)) {
            img.crossOrigin = 'anonymous';
          }
          DeterministicMotionGraphicsCanvasRenderer.domImageCache.set(rawUrl, img);
          img.src = rawUrl;
          if (img.complete && (img.naturalWidth > 0 || img.width > 0)) {
            bitmap = img;
            this.cacheImageAsDataUrl(rawUrl, img);
          }
        } catch {}
      }
    }

    if (!bitmap) {
      // Render an elegant, premium, abstract software workspace wireframe instead
      this.renderIllustrativeSoftwareWireframe(ctx, element, width, height, state, artDirection);
      return;
    }

    ctx.save();
    const radius = state?.borderRadius ?? element.borderRadius ?? 0;
    if (radius > 0) {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(0, 0, width, height, radius);
      } else {
        ctx.rect(0, 0, width, height);
      }
      ctx.clip();
    }

    const bw = bitmap.naturalWidth || bitmap.width || width;
    const bh = bitmap.naturalHeight || bitmap.height || height;

    const pzScale = state?.panZoomScale ?? 1.0;
    const pzOffsetX = state?.panZoomOffsetX ?? 0;
    const pzOffsetY = state?.panZoomOffsetY ?? 0;

    const rawFit = element.mediaFit || element.objectFit || 'contain';
    const fitMode =
      rawFit === 'cover' || rawFit === 'contain' || rawFit === 'fill' || rawFit === 'native'
        ? rawFit
        : 'contain';

    const drawRect = computeCroppedMediaDrawRect({
      srcW: bw,
      srcH: bh,
      dstW: width,
      dstH: height,
      fit: fitMode,
      crop: element.crop,
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    if (pzScale !== 1.0 || pzOffsetX !== 0 || pzOffsetY !== 0) {
      ctx.translate(width / 2, height / 2);
      ctx.scale(pzScale, pzScale);
      ctx.translate(-width / 2 + pzOffsetX, -height / 2 + pzOffsetY);
    }
    ctx.drawImage(
      bitmap,
      drawRect.sx,
      drawRect.sy,
      drawRect.sw,
      drawRect.sh,
      drawRect.destX,
      drawRect.destY,
      drawRect.destW,
      drawRect.destH
    );
    ctx.restore();

    // Optional border stroke on image / media region
    const stroke = element.borderColor || element.strokeColor;
    const strokeW = element.borderWidth ?? element.strokeWidth;
    if (stroke && strokeW) {
      ctx.beginPath();
      if (radius > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(0, 0, width, height, radius);
      } else {
        ctx.rect(0, 0, width, height);
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeW;
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Neutral palette-aware media frame placeholder used only while an image asset
   * has not decoded yet or failed to load. Avoids any domain-specific video-editor wireframe.
   */
  private static renderIllustrativeSoftwareWireframe(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    state?: EvaluatedElementState,
    artDirection?: MotionArtDirection
  ): void {
    ctx.save();
    const pal = artDirection?.palette;
    const radius = state?.borderRadius ?? element.borderRadius ?? 16;

    ctx.beginPath();
    if (radius > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(0, 0, width, height, radius);
    } else {
      ctx.rect(0, 0, width, height);
    }

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, pal?.surface || 'rgba(15, 23, 42, 0.72)');
    grad.addColorStop(1, pal?.background || 'rgba(9, 13, 22, 0.85)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = pal?.surfaceBorder || 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();

    // Subtle diagonal sheen
    const sheen = ctx.createRadialGradient(
      width * 0.3,
      height * 0.25,
      0,
      width * 0.3,
      height * 0.25,
      Math.max(width, height) * 0.75
    );
    sheen.addColorStop(0, pal?.primary ? `${pal.primary}24` : 'rgba(255, 255, 255, 0.08)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, width, height);

    // Subtle minimalist corner framing ticks
    const pad = Math.max(16, Math.min(36, Math.round(Math.min(width, height) * 0.08)));
    const tick = Math.max(10, Math.min(24, Math.round(Math.min(width, height) * 0.06)));
    ctx.strokeStyle = pal?.accent ? `${pal.accent}55` : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(pad, pad + tick);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + tick, pad);
    // Top-right
    ctx.moveTo(width - pad - tick, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + tick);
    // Bottom-left
    ctx.moveTo(pad, height - pad - tick);
    ctx.lineTo(pad, height - pad);
    ctx.lineTo(pad + tick, height - pad);
    // Bottom-right
    ctx.moveTo(width - pad - tick, height - pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(width - pad, height - pad - tick);
    ctx.stroke();

    ctx.restore();
  }
}
