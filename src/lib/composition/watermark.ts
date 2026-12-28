/**
 * Muejam Studio Watermark & CapCut-Style Animated Outro Renderer.
 * - Free users always receive a subtle translucent corner watermark AND a 2.5s animated end card.
 * - Paid subscribers (active non-free plan) and Super Admins can export cleanly without either.
 * - Drawn dynamically from canvas dimensions so 9:16, 16:9, and 1:1 all look sharp and balanced.
 */

export type WatermarkPosition = 'top-right' | 'bottom-right';

export interface WatermarkConfig {
  readonly enabled: boolean;
  readonly position?: WatermarkPosition;
  readonly includeOutro?: boolean;
  readonly outroDurationSeconds?: number;
  readonly brandName?: string;
  readonly domain?: string;
  readonly locale?: 'ar' | 'en';
}

export const DEFAULT_OUTRO_DURATION_SECONDS = 2.5;
export const DEFAULT_WATERMARK_BRAND = 'Muejam Studio';
export const DEFAULT_WATERMARK_DOMAIN = 'studio.muejam.com';

/**
 * Determines whether the user is allowed to remove the watermark & animated outro.
 * Allowed ONLY for Super Admins/Admins or users on an active paid (non-free) subscription plan.
 */
export function canUserRemoveWatermark(params: {
  role?: string | null;
  subscription?: {
    plan?: {
      name?: string | null;
      price?: number | null;
      id?: string | null;
    } | null;
    status?: string | null;
  } | null;
}): boolean {
  const role = String(params.role || '').toLowerCase().trim();
  if (role === 'super_admin' || role === 'superadmin' || role === 'admin') {
    return true;
  }

  const plan = params.subscription?.plan;
  if (!plan) return false;

  const planName = String(plan.name || '').toLowerCase().trim();
  const planId = String(plan.id || '').toLowerCase().trim();
  const price = typeof plan.price === 'number' ? plan.price : 0;

  if (price > 0) return true;
  if (
    planName &&
    planName !== 'free' &&
    planName !== 'مجاني' &&
    planName !== 'مجانية' &&
    planName !== 'trial' &&
    planId !== 'free'
  ) {
    return true;
  }

  return false;
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawMuejamMark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  accentColor: string = '#2563eb'
): void {
  const half = size / 2;
  ctx.save();
  ctx.translate(cx, cy);

  // Rounded dark badge
  drawRoundedRectPath(ctx, -half, -half, size, size, size * 0.24);
  ctx.fillStyle = accentColor;
  ctx.fill();

  // Subtle play-triangle "M" mark inside
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  const s = size * 0.24;
  ctx.moveTo(-s * 0.72, -s * 0.95);
  ctx.lineTo(s * 0.95, 0);
  ctx.lineTo(-s * 0.72, s * 0.95);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * Draws a subtle, translucent corner watermark pill on top of normal video frames.
 */
export function drawCornerWatermark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  config?: Partial<WatermarkConfig>
): void {
  const position: WatermarkPosition = config?.position || 'top-right';
  const brandName = config?.brandName || DEFAULT_WATERMARK_BRAND;
  const minDim = Math.max(320, Math.min(width, height));

  const fontSize = Math.round(Math.max(14, Math.min(34, minDim * 0.028)));
  const iconSize = Math.round(fontSize * 1.35);
  const padX = Math.round(fontSize * 0.75);
  const padY = Math.round(fontSize * 0.45);
  const gap = Math.round(fontSize * 0.48);
  const margin = Math.round(Math.max(16, minDim * 0.032));

  ctx.save();
  ctx.globalAlpha = 0.62;
  ctx.font = `700 ${fontSize}px "Cairo", "Inter", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const textWidth = ctx.measureText(brandName).width;
  const pillW = padX + iconSize + gap + textWidth + padX;
  const pillH = Math.max(iconSize, fontSize) + padY * 2;

  const x = width - margin - pillW;
  const y = position === 'bottom-right' ? height - margin - pillH : margin;

  // Translucent dark pill background
  drawRoundedRectPath(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(11, 14, 20, 0.58)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, minDim * 0.0018);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.stroke();

  // Vector Muejam icon
  drawMuejamMark(ctx, x + padX + iconSize / 2, y + pillH / 2, iconSize, '#2563eb');

  // Brand label
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillText(brandName, x + padX + iconSize + gap, y + pillH / 2 + 1);

  ctx.restore();
}

/**
 * Renders one frame of the CapCut-style animated Muejam Studio outro card.
 * `localSeconds` runs from 0 to `durationSeconds` (default 2.5s).
 */
export function drawAnimatedOutroFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  localSeconds: number,
  durationSeconds: number = DEFAULT_OUTRO_DURATION_SECONDS,
  config?: Partial<WatermarkConfig>
): void {
  const brandName = config?.brandName || DEFAULT_WATERMARK_BRAND;
  const domain = config?.domain || DEFAULT_WATERMARK_DOMAIN;
  const isArabic = config?.locale !== 'en';
  const subtitle = isArabic ? 'صُنع باستخدام' : 'Made with';
  const minDim = Math.max(320, Math.min(width, height));

  const cx = width / 2;
  const cy = height / 2;

  // 1. Dark Studio Charcoal Background
  ctx.save();
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, width, height);

  // 2. Soft Expanding Radial Glow
  const glowProgress = easeOutCubic(localSeconds / 1.1);
  const glowRadius = minDim * (0.28 + 0.34 * glowProgress);
  const glow = ctx.createRadialGradient(cx, cy - minDim * 0.04, 0, cx, cy - minDim * 0.04, glowRadius);
  glow.addColorStop(0, `rgba(37, 99, 235, ${(0.38 * glowProgress).toFixed(3)})`);
  glow.addColorStop(0.55, `rgba(59, 130, 246, ${(0.12 * glowProgress).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(11, 14, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Global fade-out at the very end (last 0.35s)
  const fadeOutStart = Math.max(0.5, durationSeconds - 0.35);
  const masterAlpha =
    localSeconds > fadeOutStart
      ? Math.max(0, 1 - (localSeconds - fadeOutStart) / 0.35)
      : 1;
  ctx.globalAlpha = masterAlpha;

  // 3. Expanding Ring Pulse behind logo
  const ringT = Math.max(0, Math.min(1, localSeconds / 1.3));
  if (ringT > 0 && ringT < 1) {
    const ringR = minDim * (0.09 + 0.22 * easeOutCubic(ringT));
    ctx.save();
    ctx.globalAlpha = masterAlpha * (1 - ringT) * 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy - minDim * 0.09, ringR, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, minDim * 0.004);
    ctx.strokeStyle = '#3b82f6';
    ctx.stroke();
    ctx.restore();
  }

  // 4. Logo Mark (spring scale reveal 0.0s -> 0.65s)
  const logoSize = Math.round(minDim * 0.145);
  const logoScale = easeOutBack(localSeconds / 0.65);
  const logoY = cy - minDim * 0.09;
  ctx.save();
  ctx.translate(cx, logoY);
  ctx.scale(logoScale, logoScale);
  drawMuejamMark(ctx, 0, 0, logoSize, '#2563eb');
  ctx.restore();

  // 5. Subtitle ("صُنع باستخدام" / "Made with") 0.35s -> 0.9s
  const subT = easeOutCubic((localSeconds - 0.35) / 0.55);
  if (subT > 0) {
    const subFontSize = Math.round(minDim * 0.036);
    const subY = cy + minDim * 0.04 + (1 - subT) * minDim * 0.025;
    ctx.save();
    ctx.globalAlpha = masterAlpha * subT;
    ctx.font = `600 ${subFontSize}px "Cairo", "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(subtitle, cx, subY);
    ctx.restore();
  }

  // 6. Main Brand Wordmark ("Muejam Studio") 0.55s -> 1.15s
  const brandT = easeOutCubic((localSeconds - 0.55) / 0.6);
  if (brandT > 0) {
    const brandFontSize = Math.round(minDim * 0.072);
    const brandY = cy + minDim * 0.105 + (1 - brandT) * minDim * 0.03;
    ctx.save();
    ctx.globalAlpha = masterAlpha * brandT;
    ctx.font = `800 ${brandFontSize}px "Cairo", "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandName, cx, brandY);
    ctx.restore();
  }

  // 7. Domain Pill ("studio.muejam.com") 0.95s -> 1.55s
  const domT = easeOutCubic((localSeconds - 0.95) / 0.55);
  if (domT > 0) {
    const domFontSize = Math.round(minDim * 0.028);
    ctx.save();
    ctx.globalAlpha = masterAlpha * domT;
    ctx.font = `600 ${domFontSize}px "JetBrains Mono", "Inter", monospace`;
    const textW = ctx.measureText(domain).width;
    const pillW = textW + domFontSize * 2.2;
    const pillH = domFontSize * 2.05;
    const pillX = cx - pillW / 2;
    const pillY = cy + minDim * 0.175 + (1 - domT) * minDim * 0.02;

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.18)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, minDim * 0.0022);
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.55)';
    ctx.stroke();

    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(domain, cx, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  ctx.restore();
}
