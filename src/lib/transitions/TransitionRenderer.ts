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

  public static exposureFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }

    const flash = Math.pow(Math.sin(progress * Math.PI), 2) * (params.intensity || 0.9);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = flash;
    ctx.fillStyle = '#fffae8';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  public static brightnessDip({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = progress;
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();

    const dip = Math.sin(progress * Math.PI) * (params.intensity || 0.5);
    ctx.save();
    ctx.globalAlpha = dip;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  public static colorFlash({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const flashColor = params.color || '#3b82f6';
    if (progress < 0.5) {
      ctx.drawImage(from, 0, 0, width, height);
    } else {
      ctx.drawImage(to, 0, 0, width, height);
    }

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 0.85);
    ctx.save();
    ctx.globalAlpha = intensity;
    ctx.fillStyle = flashColor;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // --- Glitch & Digital Transitions ---

  public static digitalGlitch({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    ctx.drawImage(current, 0, 0, width, height);

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 1.0);
    if (intensity > 0.05) {
      const numSlices = Math.floor(6 + intensity * 12);
      ctx.save();
      for (let i = 0; i < numSlices; i++) {
        const sliceY = (i / numSlices) * height;
        const sliceH = (height / numSlices) * (0.5 + 0.5 * Math.sin(i * 99 + progress * 20));
        const offsetX = (Math.sin(i * 37 + progress * 50) * 45) * intensity;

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
    const current = progress < 0.5 ? from : to;
    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 1.0);
    const offset = intensity * 18;

    if (offset < 1) {
      ctx.drawImage(current, 0, 0, width, height);
      return;
    }

    ctx.save();
    ctx.drawImage(current, 0, 0, width, height);

    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.6, intensity * 0.8);
    // Red Shift
    ctx.drawImage(current, -offset, 0, width, height);
    // Cyan/Blue Shift
    ctx.drawImage(current, offset, 0, width, height);
    ctx.restore();
  }

  public static horizontalGlitch({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    ctx.drawImage(current, 0, 0, width, height);

    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 1.0);
    if (intensity > 0.08) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      const step = 6;
      for (let y = 0; y < height; y += step * 2) {
        ctx.fillRect(0, y, width, step);
      }
      ctx.restore();
    }
  }

  public static pixelDissolve({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    const intensity = Math.sin(progress * Math.PI);
    const pixelSize = Math.max(1, Math.floor(intensity * (params.pixelSize || 24)));

    if (pixelSize <= 2) {
      TransitionRenderer.crossDissolve({ ctx, from, to, progress, params, width, height });
      return;
    }

    // High performance pixelated step blend
    const wScaled = Math.max(1, Math.floor(width / pixelSize));
    const hScaled = Math.max(1, Math.floor(height / pixelSize));

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(from, 0, 0, wScaled, hScaled);
    ctx.drawImage(ctx.canvas, 0, 0, wScaled, hScaled, 0, 0, width, height);

    ctx.globalAlpha = progress;
    ctx.drawImage(to, 0, 0, wScaled, hScaled);
    ctx.drawImage(ctx.canvas, 0, 0, wScaled, hScaled, 0, 0, width, height);
    ctx.restore();
  }

  public static signalDistortion({ ctx, from, to, progress, params, width, height }: TransitionRenderContext): void {
    const current = progress < 0.5 ? from : to;
    const intensity = Math.sin(progress * Math.PI) * (params.intensity || 1.0);

    ctx.save();
    const rollY = (progress * height * 2) % height;
    ctx.drawImage(current, 0, 0, width, height);

    if (intensity > 0.1) {
      // Analog VHS/CRT noise bar
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.35, intensity * 0.4)})`;
      ctx.fillRect(0, rollY, width, 30);
    }
    ctx.restore();
  }

  // --- Creative & Shape Transitions ---

  public static circularWipe({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    const maxRadius = Math.hypot(width, height);
    const radius = progress * maxRadius;

    ctx.beginPath();
    ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static diagonalWipe({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

    ctx.save();
    const maxDistance = width + height;
    const d = progress * maxDistance;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(d, 0);
    ctx.lineTo(0, d);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }

  public static radialReveal({ ctx, from, to, progress, width, height }: TransitionRenderContext): void {
    ctx.drawImage(from, 0, 0, width, height);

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

    ctx.save();
    const cx = width / 2;
    const cy = height / 2;
    const maxD = Math.max(width, height) * 1.5;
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

    ctx.save();
    const splitX = progress * width;
    ctx.beginPath();
    ctx.rect(0, 0, splitX, height);
    ctx.clip();
    ctx.drawImage(to, 0, 0, width, height);
    ctx.restore();
  }
}
