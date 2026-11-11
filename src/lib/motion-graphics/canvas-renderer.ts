import { evaluateMotionSceneAtTime } from './evaluator';
import { EvaluatedElementState, MotionGraphicsDocument, MotionArtDirection } from './types';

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
  /**
   * Renders a complete Motion Graphics scene onto a target 2D canvas context at timestamp `timeSeconds`.
   */
  public static renderScene(
    ctx: CanvasRenderingContext2D,
    doc: MotionGraphicsDocument,
    timeSeconds: number,
    renderWidth: number = doc.width,
    renderHeight: number = doc.height,
    imageBitmaps?: Map<string, any>
  ): void {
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
    const bgAnim = doc.backgroundAnimation || 'subtle-zoom';

    ctx.save();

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

    // Restore background camera transform to unscaled canvas before scaling design space
    ctx.restore();

    ctx.save();
    // Apply document coordinate scale so all subpixel vector rendering,
    // font metrics, coordinates, and shapes scale identically
    ctx.scale(scaleX, scaleY);

    // 2. Evaluate all elements at timestamp in doc coordinates
    const evaluatedElements = evaluateMotionSceneAtTime(doc, timeSeconds, docW, docH);

    // 3. Render each visible element in z-index order
    for (const elState of evaluatedElements) {
      if (!elState.isVisible || elState.opacity <= 0.001) continue;

      this.renderElement(ctx, elState, docW, docH, imageBitmaps, art);
    }

    ctx.restore();
  }

  private static renderElement(
    ctx: CanvasRenderingContext2D,
    state: EvaluatedElementState,
    canvasWidth: number,
    canvasHeight: number,
    imageBitmaps?: Map<string, any>,
    artDirection?: MotionArtDirection
  ): void {
    const { element, x, y, width, height, scale, rotation, opacity, displayValue, progress } = state;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

    // Directional Wipe Clipping (Phase 7C)
    if (state.wipeDirection && typeof state.wipeProgress === 'number' && state.wipeProgress < 0.999) {
      const wp = Math.max(0, Math.min(1, state.wipeProgress));
      ctx.beginPath();
      if (state.wipeDirection === 'left') {
        ctx.rect(x, y, width * wp, height);
      } else if (state.wipeDirection === 'right') {
        ctx.rect(x + width * (1 - wp), y, width * wp, height);
      } else if (state.wipeDirection === 'down') {
        ctx.rect(x, y, width, height * wp);
      } else if (state.wipeDirection === 'up') {
        ctx.rect(x, y + height * (1 - wp), width, height * wp);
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
    if (scale !== 1) {
      ctx.scale(scale, scale);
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
        // If card has text or media, render inner content
        const innerText = element.content || element.text;
        if (innerText) {
          this.renderText(ctx, element, width, height, innerText, state.highlightProgress, artDirection);
        }
        break;
      }

      case 'text':
      case 'counter': {
        this.renderText(ctx, element, width, height, String(displayValue), state.highlightProgress, artDirection);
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
        this.renderImage(ctx, element, width, height, imageBitmaps, state, artDirection);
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
    const fill = element.backgroundColor || element.fillColor || (element.type === 'card' ? artDirection?.palette.surface : undefined);

    // Soft radial falloff for blurred circular ambient orbs
    if (isCircle && fill && typeof element.filter === 'string' && element.filter.includes('blur')) {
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
      ctx.shadowColor = isGlowingLine && fill ? fill : 'rgba(0, 0, 0, 0.4)';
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

  private static renderText(
    ctx: CanvasRenderingContext2D,
    element: any,
    width: number,
    height: number,
    textContent: string,
    highlightProgress: number = 0,
    artDirection?: MotionArtDirection
  ): void {
    if (!textContent) return;

    const fontSize = element.fontSize || 36;
    const fontFamily = element.fontFamily || (artDirection?.typographyDirection === 'editorial' ? 'Cairo, serif' : 'Cairo, Inter, sans-serif');
    const fontWeight = element.fontWeight || '700';

    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = element.textColor || element.color || artDirection?.palette.text || '#FFFFFF';
    ctx.textBaseline = 'middle';

    const isArabic = /[\u0600-\u06FF]/.test(textContent);
    try {
      (ctx as any).direction = isArabic ? 'rtl' : 'ltr';
    } catch {}

    const textAlign = element.textAlign || 'center';
    ctx.textAlign = textAlign;

    let drawX = width / 2;
    if (textAlign === 'left') drawX = 0;
    if (textAlign === 'right') drawX = width;

    // Word wrap & newline support
    const rawLines = textContent.split('\n');
    const lines: string[] = [];
    const maxLineWidth = Math.max(width * 0.95, width - 20);

    for (const rawLine of rawLines) {
      const words = rawLine.split(' ');
      if (words.length <= 1 || ctx.measureText(rawLine).width <= maxLineWidth) {
        lines.push(rawLine);
      } else {
        let currentLine = '';
        for (const word of words) {
          const testLine = currentLine ? `${currentLine} ${word}` : word;
          if (ctx.measureText(testLine).width <= maxLineWidth) {
            currentLine = testLine;
          } else {
            if (currentLine) lines.push(currentLine);
            currentLine = word;
          }
        }
        if (currentLine) lines.push(currentLine);
      }
    }

    const lineHeight = element.lineHeight ? element.lineHeight * fontSize : fontSize * 1.25;
    const totalBlockHeight = lines.length * lineHeight;
    const startY = (height / 2) - (totalBlockHeight / 2) + (lineHeight / 2);

    // Optional text shadow
    if (element.textShadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
    }

    // Dynamic Keyword Highlight Sweep (Phase 7C / 7D.1 / 7E)
    if (highlightProgress > 0) {
      const hlColor = element.highlightColor || artDirection?.palette.highlight || 'rgba(255, 255, 255, 0.3)';
      ctx.save();
      ctx.fillStyle = hlColor;
      for (let i = 0; i < lines.length; i++) {
        const lineMetrics = ctx.measureText(lines[i]);
        const lineWidth = lineMetrics.width;
        const lineX = textAlign === 'center' ? (width / 2 - lineWidth / 2) : (textAlign === 'left' ? 0 : width - lineWidth);
        const lineY = startY + i * lineHeight - (fontSize * 0.45);
        const sweepW = Math.min(lineWidth, lineWidth * highlightProgress);
        const sweepX = isArabic && textAlign === 'right' ? (lineX + lineWidth - sweepW) : lineX;

        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(sweepX, lineY, sweepW, fontSize * 0.9, 6);
          ctx.fill();
        } else {
          ctx.fillRect(sweepX, lineY, sweepW, fontSize * 0.9);
        }
      }
      ctx.restore();
    }

    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], drawX, startY + i * lineHeight);
    }

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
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
    artDirection?: MotionArtDirection
  ): void {
    const rawUrl = this.resolveElementMediaUrl(element);
    let bitmap = imageBitmaps?.get(element.id) ||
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
    const bAspect = bw / bh;
    const dAspect = width / height;

    const pzScale = state?.panZoomScale ?? 1.0;
    const pzOffsetX = state?.panZoomOffsetX ?? 0;
    const pzOffsetY = state?.panZoomOffsetY ?? 0;

    const isCover = element.mediaFit === 'cover' || element.objectFit === 'cover';
    if (isCover) {
      let sx = 0, sy = 0, sw = bw, sh = bh;
      if (bAspect > dAspect) {
        sw = bh * dAspect;
        sx = (bw - sw) / 2;
      } else {
        sh = bw / dAspect;
        sy = (bh - sh) / 2;
      }

      ctx.save();
      if (pzScale !== 1.0 || pzOffsetX !== 0 || pzOffsetY !== 0) {
        ctx.translate(width / 2, height / 2);
        ctx.scale(pzScale, pzScale);
        ctx.translate(-width / 2 + pzOffsetX, -height / 2 + pzOffsetY);
      }
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
      ctx.restore();
    } else {
      // 'contain' or default: letterbox / pillarbox centered inside target rectangle
      let dw = width * pzScale;
      let dh = height * pzScale;
      let dx = pzOffsetX;
      let dy = pzOffsetY;
      if (bAspect > dAspect) {
        dh = (width / bAspect) * pzScale;
        dy = ((height - (width / bAspect)) / 2) + pzOffsetY;
      } else {
        dw = (height * bAspect) * pzScale;
        dx = ((width - (height * bAspect)) / 2) + pzOffsetX;
      }
      ctx.drawImage(bitmap, 0, 0, bw, bh, dx, dy, dw, dh);
    }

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
   * Premium abstract software workflow wireframe.
   * Inherits theme palette from artDirection with neutral fallbacks.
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
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(0, 0, width, height, radius);
    } else {
      ctx.rect(0, 0, width, height);
    }
    // Container
    ctx.fillStyle = pal?.surface || 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = pal?.surfaceBorder || 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();

    // Top window header
    const headerHeight = Math.min(42, height * 0.08);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(0, 0, width, headerHeight);

    // Three window control dots
    const dotY = headerHeight / 2;
    ctx.fillStyle = '#EF4444';
    ctx.beginPath(); ctx.arc(20, dotY, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath(); ctx.arc(36, dotY, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10B981';
    ctx.beginPath(); ctx.arc(52, dotY, 4.5, 0, Math.PI * 2); ctx.fill();

    // Centered URL / Search bar pill
    const pillW = Math.min(280, width * 0.38);
    const pillH = headerHeight * 0.6;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect((width - pillW) / 2, (headerHeight - pillH) / 2, pillW, pillH, pillH / 2);
    } else {
      ctx.rect((width - pillW) / 2, (headerHeight - pillH) / 2, pillW, pillH);
    }
    ctx.fill();

    // Left sidebar nav wireframe
    const sidebarW = Math.min(180, width * 0.2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
    ctx.fillRect(0, headerHeight, sidebarW, height - headerHeight);

    // Sidebar wire items
    for (let i = 0; i < 4; i++) {
      const itemY = headerHeight + 20 + i * 26;
      ctx.fillStyle = i === 1 ? (pal?.primary ? pal.primary + '66' : 'rgba(255, 255, 255, 0.25)') : 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(16, itemY, sidebarW - 32, 12, 6);
      } else {
        ctx.rect(16, itemY, sidebarW - 32, 12);
      }
      ctx.fill();
    }

    // Main central preview canvas
    const previewPad = 16;
    const previewX = sidebarW + previewPad;
    const previewY = headerHeight + previewPad;
    const timelineH = Math.min(110, height * 0.26);
    const previewW = width - previewX - previewPad;
    const previewH = height - previewY - timelineH - previewPad;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(previewX, previewY, previewW, previewH, 12);
    } else {
      ctx.rect(previewX, previewY, previewW, previewH);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Central preview play glyph with glowing halo
    const pCenterX = previewX + previewW / 2;
    const pCenterY = previewY + previewH / 2;
    ctx.fillStyle = pal?.accent ? pal.accent + '26' : 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath(); ctx.arc(pCenterX, pCenterY, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal?.accent ? pal.accent + '8c' : 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = pal?.primary || '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(pCenterX - 6, pCenterY - 9);
    ctx.lineTo(pCenterX + 9, pCenterY);
    ctx.lineTo(pCenterX - 6, pCenterY + 9);
    ctx.closePath();
    ctx.fill();

    // Bottom timeline panel wireframe
    const timeY = height - timelineH;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(sidebarW, timeY, width - sidebarW, timelineH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath(); ctx.moveTo(sidebarW, timeY); ctx.lineTo(width, timeY); ctx.stroke();

    // 3 Timeline clip tracks
    const trackH = 16;
    const trackGap = 6;
    const trackColors = [
      pal?.primary || 'rgba(255, 255, 255, 0.7)',
      pal?.accent || 'rgba(255, 255, 255, 0.5)',
      pal?.highlight || 'rgba(255, 255, 255, 0.3)'
    ];
    for (let t = 0; t < 3; t++) {
      const curY = timeY + 12 + t * (trackH + trackGap);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(sidebarW + 12, curY, width - sidebarW - 24, trackH);

      // Clip block on track
      ctx.fillStyle = trackColors[t].startsWith('#') ? (trackColors[t] + '55') : trackColors[t];
      ctx.strokeStyle = trackColors[t];
      ctx.lineWidth = 1;
      const bX = sidebarW + 20 + t * 45;
      const bW = Math.min(220, (width - sidebarW) * 0.45);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bX, curY, bW, trackH, 4);
      } else {
        ctx.rect(bX, curY, bW, trackH);
      }
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}
