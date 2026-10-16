import { TransitionRenderContext } from './transition-registry.types';

/**
 * Pure Canvas 2D Transition Render Engine.
 * Shared 100% identically across:
 * 1. UI Transition Browser Card Previews
 * 2. Real-time Studio Timeline Preview Surface
 * 3. WebGPU / WebCodecs Frame Compositor
 * 4. Automated parity and export verification suites
 */
export class TransitionRenderer {
  // --- Easing Helpers ---
  public static easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  public static easeOutQuad(t: number): number {
    return 1 - (1 - t) * (1 - t);
  }

  public static easeInQuad(t: number): number {
    return t * t;
  }

  // --- Basic Transitions ---

  public static hardCut({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }
  }

  public static crossDissolve({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, progress));
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static fadeThroughBlack({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    if (progress <= 0.5) {
      const alpha = Math.max(0, 1 - progress * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const alpha = Math.max(0, (progress - 0.5) * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static fadeThroughWhite({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    if (progress <= 0.5) {
      const alpha = Math.max(0, 1 - progress * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const alpha = Math.max(0, (progress - 0.5) * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static dipToColor({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const color = params.color || '#000000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    if (progress <= 0.5) {
      const alpha = Math.max(0, 1 - progress * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const alpha = Math.max(0, (progress - 0.5) * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static blurDissolve({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const maxBlur = params.blurAmount || 16;
    const blur = Math.sin(progress * Math.PI) * maxBlur;

    ctx.save();
    if (typeof (ctx as any).filter !== 'undefined' && blur > 0.5) {
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
    }
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, progress));
    if (typeof (ctx as any).filter !== 'undefined' && blur > 0.5) {
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
    }
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static smoothOpacityBlend({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    const eased = TransitionRenderer.easeInOutCubic(progress);
    ctx.drawImage(from, 0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = eased;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  // --- Movement Transitions ---

  public static push({ ctx, from, to, progress, direction = 'left', width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    let fx = 0, fy = 0, tx = 0, ty = 0;

    switch (direction) {
      case 'left':
        fx = -p * width;
        tx = width - p * width;
        break;
      case 'right':
        fx = p * width;
        tx = -width + p * width;
        break;
      case 'up':
        fy = -p * height;
        ty = height - p * height;
        break;
      case 'down':
        fy = p * height;
        ty = -height + p * height;
        break;
      default:
        fx = -p * width;
        tx = width - p * width;
    }

    ctx.drawImage(from, fx, fy, width, height);
    ctx.drawImage(to, tx, ty, width, height);
  }

  public static slide({ ctx, from, to, progress, direction = 'left', width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeOutQuad(progress);
    let tx = 0, ty = 0;

    switch (direction) {
      case 'left':
        tx = width * (1 - p);
        break;
      case 'right':
        tx = -width * (1 - p);
        break;
      case 'up':
        ty = height * (1 - p);
        break;
      case 'down':
        ty = -height * (1 - p);
        break;
      default:
        tx = width * (1 - p);
    }

    ctx.drawImage(from, 0, 0, width, height);
    ctx.drawImage(to, tx, ty, width, height);
  }

  public static reveal({ ctx, from, to, progress, direction = 'left', width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    let fx = 0, fy = 0;

    switch (direction) {
      case 'left':
        fx = -p * width;
        break;
      case 'right':
        fx = p * width;
        break;
      case 'up':
        fy = -p * height;
        break;
      case 'down':
        fy = p * height;
        break;
      default:
        fx = -p * width;
    }

    ctx.drawImage(to, 0, 0, width, height);
    ctx.drawImage(from, fx, fy, width, height);
  }

  public static whipPan({ ctx, from, to, progress, direction = 'left', params, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    const motionDist = (direction === 'left' ? -1 : 1) * width * p;
    const blurAmount = Math.sin(progress * Math.PI) * (params.blurAmount || 20);

    ctx.save();
    if (typeof (ctx as any).filter !== 'undefined' && blurAmount > 1) {
      ctx.filter = `blur(${blurAmount.toFixed(1)}px)`;
    }
    if (direction === 'left') {
      ctx.drawImage(from, motionDist, 0, width, height);
      ctx.drawImage(to, width + motionDist, 0, width, height);
    } else {
      ctx.drawImage(from, motionDist, 0, width, height);
      ctx.drawImage(to, -width + motionDist, 0, width, height);
    }
    ctx.restore();
  }

  // --- Zoom Transitions ---

  public static zoomIn({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    const scale = 0.2 + 0.8 * p;
    ctx.globalAlpha = Math.max(0, Math.min(1, p * 1.5));
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static zoomOut({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    ctx.drawImage(to, 0, 0, width, height);

    ctx.save();
    const scale = 1.0 - 0.7 * p;
    ctx.globalAlpha = Math.max(0, 1 - p);
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();
  }

  public static zoomThrough({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    if (progress < 0.5) {
      const p = progress * 2;
      const scale = 1.0 + 2.5 * p;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-width / 2, -height / 2);
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const p = (progress - 0.5) * 2;
      const scale = 0.2 + 0.8 * p;
      ctx.save();
      ctx.globalAlpha = p;
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-width / 2, -height / 2);
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static smoothScale({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    const scaleFrom = 1.0 + 0.15 * Math.sin(p * Math.PI);
    const scaleTo = 0.85 + 0.15 * p;

    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scaleFrom, scaleFrom);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scaleTo, scaleTo);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static zoomBlur({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    const maxBlur = params.blurAmount || 18;
    const blur = Math.sin(progress * Math.PI) * maxBlur;

    ctx.save();
    if (typeof (ctx as any).filter !== 'undefined' && blur > 1) {
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
    }
    if (progress < 0.5) {
      const scale = 1.0 + 0.4 * (progress * 2);
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-width / 2, -height / 2);
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      const scale = 1.4 - 0.4 * ((progress - 0.5) * 2);
      ctx.translate(width / 2, height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-width / 2, -height / 2);
      ctx.drawImage(to, 0, 0, width, height);
    }
    ctx.restore();
  }

  public static centerZoom({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    const p = TransitionRenderer.easeInOutCubic(progress);
    const scale = 1 + p * 0.5;

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = p;
    const scaleTo = 1.5 - p * 0.5;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scaleTo, scaleTo);
    ctx.translate(-width / 2, -height / 2);
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  // --- Cinematic Transitions ---

  public static cinematicDissolve({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    // S-curve high-contrast dissolve with soft edge roll-off
    const p = progress * progress * (3 - 2 * progress);
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = p;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static softBlur({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const maxBlur = params.blurAmount || 24;
    const blur = Math.sin(progress * Math.PI) * maxBlur;

    ctx.save();
    if (typeof (ctx as any).filter !== 'undefined' && blur > 1) {
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
    }
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = progress;
    if (typeof (ctx as any).filter !== 'undefined' && blur > 1) {
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
    }
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static filmFade({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    // Warm vintage film tint during dip
    ctx.fillStyle = '#100b08';
    ctx.fillRect(0, 0, width, height);

    if (progress <= 0.5) {
      const alpha = Math.max(0, 1 - progress * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const alpha = Math.max(0, (progress - 0.5) * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static lightLeak({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = progress;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();

    // Organic luminous golden flare wash
    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 0.85);
    if (intensity > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = intensity;
      const grad = ctx.createRadialGradient(
        width * 0.8,
        height * 0.2,
        10,
        width * 0.5,
        height * 0.5,
        Math.max(width, height)
      );
      grad.addColorStop(0, 'rgba(255, 210, 140, 0.95)');
      grad.addColorStop(0.4, 'rgba(255, 120, 60, 0.6)');
      grad.addColorStop(0.8, 'rgba(255, 50, 20, 0.2)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  public static filmBurn({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = progress;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 0.9);
    if (intensity > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = intensity;
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
      grad.addColorStop(0.3, 'rgba(255, 150, 40, 0.8)');
      grad.addColorStop(0.7, 'rgba(255, 70, 10, 0.7)');
      grad.addColorStop(1, 'rgba(255, 220, 120, 0.9)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  public static irisOpen({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    const maxRadius = Math.hypot(width / 2, height / 2);
    const radius = progress * maxRadius;

    ctx.beginPath();
    ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static irisClose({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(to, 0, 0, width, height);

    ctx.save();
    const maxRadius = Math.hypot(width / 2, height / 2);
    const radius = (1 - progress) * maxRadius;

    ctx.beginPath();
    ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(from, 0, 0, width, height);
    ctx.restore();
  }

  // --- Light & Flash Transitions ---

  public static whiteFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 1.0);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, intensity));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  public static softFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = progress;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 0.65);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, intensity));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Deterministic 2D integer hash for cell reveal thresholding
  public static cellThreshold(col: number, row: number, seed: number = 1337): number {
    let h = (col * 374761393 + row * 668265263 + seed) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Cached scratch canvases for zero allocation overhead during RGB channel separation
  private static scratchA: any = null;
  private static scratchR: any = null;
  private static scratchC: any = null;

  public static exposureFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }

    const flash = Math.pow(Math.sin(progress * Math.PI), 2) * (params?.intensity || 0.95);
    if (flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, flash * 1.15);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  public static brightnessDip({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const dip = Math.sin(progress * Math.PI) * (params?.intensity || 0.85);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    if (progress <= 0.5) {
      const alpha = Math.max(0, 1 - progress * 2);
      ctx.save();
      ctx.globalAlpha = alpha * Math.max(0.05, 1 - dip * 0.9);
      ctx.drawImage(from, 0, 0, width, height);
      ctx.restore();
    } else {
      const alpha = Math.max(0, (progress - 0.5) * 2);
      ctx.save();
      ctx.globalAlpha = alpha * Math.max(0.05, 1 - dip * 0.9);
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
  }

  public static colorFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const flashColor = params?.color || '#3b82f6';
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }

    const intensity = Math.sin(progress * Math.PI) * (params?.intensity || 0.85);
    if (intensity > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = intensity;
      ctx.fillStyle = flashColor;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  // --- Glitch & Digital Transitions ---

  public static digitalGlitch({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    ctx.drawImage(current, 0, 0, width, height);

    const intensity = Math.sin(progress * Math.PI) * (params?.intensity || 1.0);
    if (intensity > 0.05) {
      const numSlices = Math.floor(8 + intensity * 12);
      ctx.save();
      for (let i = 0; i < numSlices; i++) {
        const sliceY = (i / numSlices) * height;
        const sliceH = (height / numSlices) * (0.6 + 0.4 * Math.sin(i * 127 + progress * 30));
        const offsetX = Math.sin(i * 47 + progress * 70) * 40 * intensity;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, sliceY, width, sliceH);
        ctx.clip();
        ctx.drawImage(current, offsetX, 0, width, height);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  public static rgbSplit({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const intensity = Math.sin(progress * Math.PI) * (params?.intensity || 1.0);
    const offset = Math.round(intensity * 18);

    if (offset < 1) {
      ctx.drawImage(progress < 0.5 ? from : to, 0, 0, width, height);
      return;
    }

    // Prepare cached scratch canvases if in browser environment
    if (typeof document !== 'undefined') {
      if (!this.scratchA) this.scratchA = document.createElement('canvas');
      if (!this.scratchR) this.scratchR = document.createElement('canvas');
      if (!this.scratchC) this.scratchC = document.createElement('canvas');
      if (this.scratchA.width !== width || this.scratchA.height !== height) {
        this.scratchA.width = width; this.scratchA.height = height;
        this.scratchR.width = width; this.scratchR.height = height;
        this.scratchC.width = width; this.scratchC.height = height;
      }

      const aCtx = this.scratchA.getContext('2d')!;
      aCtx.clearRect(0, 0, width, height);
      aCtx.drawImage(from, 0, 0, width, height);
      aCtx.save();
      aCtx.globalAlpha = progress;
      aCtx.drawImage(to, 0, 0, width, height);
      aCtx.restore();

      // Extract Red channel
      const rCtx = this.scratchR.getContext('2d')!;
      rCtx.clearRect(0, 0, width, height);
      rCtx.drawImage(this.scratchA, 0, 0);
      rCtx.globalCompositeOperation = 'multiply';
      rCtx.fillStyle = '#ff0000';
      rCtx.fillRect(0, 0, width, height);
      rCtx.globalCompositeOperation = 'source-over';

      // Extract Cyan channel
      const cCtx = this.scratchC.getContext('2d')!;
      cCtx.clearRect(0, 0, width, height);
      cCtx.drawImage(this.scratchA, 0, 0);
      cCtx.globalCompositeOperation = 'multiply';
      cCtx.fillStyle = '#00ffff';
      cCtx.fillRect(0, 0, width, height);
      cCtx.globalCompositeOperation = 'source-over';

      // Composite onto main context
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      // Cyan shifted +offset
      ctx.drawImage(this.scratchC, offset, 0, width, height);
      // Red shifted -offset with screen blend
      ctx.globalCompositeOperation = 'screen';
      ctx.drawImage(this.scratchR, -offset, 0, width, height);
      ctx.restore();
    } else {
      ctx.drawImage(progress < 0.5 ? from : to, 0, 0, width, height);
    }
  }

  public static horizontalGlitch({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    ctx.drawImage(current, 0, 0, width, height);

    const intensity = Math.sin(progress * Math.PI) * (params?.intensity || 1.0);
    if (intensity > 0.05) {
      const numBands = 16;
      const bandH = height / numBands;
      ctx.save();
      for (let i = 0; i < numBands; i++) {
        const shift = Math.sin(i * 93 + progress * 80) * 28 * intensity;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, i * bandH, width, bandH);
        ctx.clip();
        ctx.drawImage(current, shift, 0, width, height);
        ctx.restore();
      }
      // Fine scanline interference
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      for (let y = 0; y < height; y += 4) {
        ctx.fillRect(0, y, width, 1.5);
      }
      ctx.restore();
    }
  }

  public static pixelDissolve({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    const cellSize = Math.max(8, params?.pixelSize || 24);
    const cols = Math.ceil(width / cellSize);
    const rows = Math.ceil(height / cellSize);

    ctx.save();
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (TransitionRenderer.cellThreshold(c, r) < progress) {
          ctx.rect(c * cellSize, r * cellSize, cellSize, cellSize);
        }
      }
    }
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static signalDistortion({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    const intensity = Math.sin(progress * Math.PI) * (params?.intensity || 1.0);

    ctx.save();
    const rollY = (progress * height * 2.5) % height;
    ctx.drawImage(current, 0, 0, width, height);

    if (intensity > 0.05) {
      // Displace lines within the rolling tracking band
      const bandH = 45;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, rollY, width, bandH);
      ctx.clip();
      const waveOffset = Math.sin(progress * 40) * 16 * intensity;
      ctx.drawImage(current, waveOffset, 0, width, height);
      // Bright tracking noise bar
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.35, intensity * 0.45)})`;
      ctx.fillRect(0, rollY, width, bandH);
      ctx.restore();

      // CRT alternating scanlines
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.25, intensity * 0.3)})`;
      for (let y = 0; y < height; y += 3) {
        ctx.fillRect(0, y, width, 1);
      }
    }
    ctx.restore();
  }

  // --- Creative & Shape Transitions ---

  public static circularWipe({ ctx, from, to, progress, direction = 'center', width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    ctx.save();
    const maxRadius = Math.hypot(width, height) * 1.2;
    const radius = progress * maxRadius;
    const cX = direction === 'left' ? 0 : direction === 'right' ? width : direction === 'up' ? width / 2 : direction === 'down' ? width / 2 : width / 2;
    const cY = direction === 'left' ? height / 2 : direction === 'right' ? height / 2 : direction === 'up' ? 0 : direction === 'down' ? height : height / 2;

    ctx.beginPath();
    ctx.arc(cX, cY, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static diagonalWipe({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    ctx.save();
    const maxDistance = width + height;
    const d = progress * maxDistance;

    // Full 5-point advancing polygon for x + y <= d
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.min(width, d), 0);
    if (d > width) {
      ctx.lineTo(width, Math.min(height, d - width));
    }
    if (d > height) {
      ctx.lineTo(Math.min(width, d - height), height);
    }
    ctx.lineTo(0, Math.min(height, d));
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static radialReveal({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    ctx.save();
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.hypot(width, height);

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static geometricWipe({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    ctx.save();
    const cx = width / 2;
    const cy = height / 2;
    const maxD = (width + height) * 0.75;
    const d = progress * maxD;

    ctx.beginPath();
    ctx.moveTo(cx, cy - d);
    ctx.lineTo(cx + d, cy);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx - d, cy);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static softMaskReveal({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    if (progress <= 0.001) return;
    if (progress >= 0.999) {
      ctx.drawImage(to, 0, 0, width, height);
      return;
    }

    ctx.save();
    const feather = width * 0.18;
    const splitX = progress * (width + feather * 2) - feather;

    // 1. Fully revealed section
    if (splitX > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, height);
      ctx.clip();
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }

    // 2. Feathered boundary section
    if (splitX + feather > 0 && splitX < width) {
      ctx.save();
      const clipLeft = Math.max(0, splitX);
      const clipWidth = Math.min(width - clipLeft, feather);
      ctx.beginPath();
      ctx.rect(clipLeft, 0, clipWidth, height);
      ctx.clip();
      ctx.globalAlpha = Math.max(0, Math.min(1, progress * 1.2));
      ctx.drawImage(to, 0, 0, width, height);
      ctx.restore();
    }
    ctx.restore();
  }
}
