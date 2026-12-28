import { SupportedProceduralFxKind } from './types';

/**
 * Canonical set of procedural motion primitives supported by Creative Brain,
 * Remotion (`ProceduralMotionLayerView.tsx`), and the deterministic Canvas 2D renderer.
 */
export const SUPPORTED_PROCEDURAL_FX_KINDS: readonly SupportedProceduralFxKind[] = [
  'server_rack_lights',
  'data_streams',
  'particle_field',
  'energy_storm_transform',
  'network_expansion',
  'volumetric_light_rays',
  'heat_stress_pulse',
  'logo_reveal_stage',
  'kinetic_underline_sweep',
] as const;

const SUPPORTED_PROCEDURAL_FX_SET = new Set<string>(SUPPORTED_PROCEDURAL_FX_KINDS);

export function isSupportedProceduralFxKind(kind: unknown): kind is SupportedProceduralFxKind {
  return typeof kind === 'string' && SUPPORTED_PROCEDURAL_FX_SET.has(kind);
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function interpolateClamped(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number
): number {
  if (inMax <= inMin) return outMax;
  const t = clamp01((value - inMin) / (inMax - inMin));
  return outMin + (outMax - outMin) * t;
}

export function deterministicProceduralNoise(frameOrIndex: number, channel: number = 1): number {
  const x = Math.sin(frameOrIndex * 12.9898 + channel * 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return frac * 2 - 1;
}

function pseudo01(index: number, channel: number): number {
  return (deterministicProceduralNoise(index + 1, channel) + 1) * 0.5;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const n = parseInt(clean.slice(0, 6), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return [6, 182, 212];
}

function colorWithAlpha(color: string, alpha: number): string {
  const a = clamp01(alpha);
  if (!color) return `rgba(255, 255, 255, ${a.toFixed(4)})`;
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const [r, g, b] = parseHexRgb(trimmed);
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(4)})`;
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${a.toFixed(4)})`;
  }
  return trimmed;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const c = clamp01(t);
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const r = Math.round(lerp(r1, r2, c));
  const g = Math.round(lerp(g1, g2, c));
  const b = Math.round(lerp(b1, b2, c));
  return `rgb(${r}, ${g}, ${b})`;
}

// Pre-allocated static topology tables to avoid per-frame allocations
const NETWORK_HUB_UNIT_COORDS: ReadonlyArray<{ dx: number; yFrac: number; tier: number }> = [
  { dx: 0, yFrac: 0.56, tier: 0 },
  { dx: -0.15, yFrac: 0.51, tier: 1 },
  { dx: 0.14, yFrac: 0.49, tier: 1 },
  { dx: -0.04, yFrac: 0.69, tier: 1 },
  { dx: -0.27, yFrac: 0.62, tier: 2 },
  { dx: 0.26, yFrac: 0.61, tier: 2 },
  { dx: -0.20, yFrac: 0.42, tier: 2 },
  { dx: 0.21, yFrac: 0.41, tier: 2 },
  { dx: 0.12, yFrac: 0.72, tier: 2 },
  { dx: -0.36, yFrac: 0.50, tier: 3 },
  { dx: 0.36, yFrac: 0.51, tier: 3 },
  { dx: -0.31, yFrac: 0.75, tier: 3 },
];

const NETWORK_ROUTES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [0, 3],
  [1, 4], [1, 6], [1, 3],
  [2, 5], [2, 7], [2, 8],
  [3, 4], [3, 8],
  [4, 9], [4, 11], [6, 9],
  [5, 10], [7, 10],
  [6, 7],
];

const STORM_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5], [0, 4],
];

const STREAM_CHANNELS: readonly number[] = [0.24, 0.38, 0.50, 0.62, 0.76];
const LIGHT_RAY_ORIGINS: readonly number[] = [0.32, 0.50, 0.68];

const DASH_EMPTY: number[] = [];
const DASH_PCB: number[] = [42, 136];
const DASH_STORM: number[] = [16, 80];
const DASH_STREAM_MAIN: number[] = [78, 165];
const DASH_STREAM_SUB: number[] = [24, 190];
const DASH_ROUTE: number[] = [18, 96];

export interface RenderProceduralFxParams {
  ctx: CanvasRenderingContext2D;
  fxKind: string;
  fxConfig?: Record<string, any>;
  width: number;
  height: number;
  localTimeSec: number;
  elementDurationSec: number;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
}

function setDashSafe(ctx: CanvasRenderingContext2D, pattern: number[], offset: number = 0): void {
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(pattern);
  }
  if ('lineDashOffset' in ctx) {
    ctx.lineDashOffset = offset;
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  if (r > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

/**
 * Deterministic, bounded Canvas 2D implementation of all 9 Creative Brain `procedural_fx` primitives.
 * Matches `ProceduralMotionLayerView.tsx` temporal progression, geometry, and color palette.
 */
export function renderProceduralFxToCanvas(params: RenderProceduralFxParams): boolean {
  const {
    ctx,
    fxKind,
    fxConfig = {},
    width,
    height,
    localTimeSec,
    elementDurationSec,
    primaryColor = '#06B6D4',
    secondaryColor = '#0284C7',
    accentColor = '#10B981',
  } = params;

  if (!isSupportedProceduralFxKind(fxKind)) {
    return false;
  }

  const w = Math.max(10, width);
  const h = Math.max(10, height);
  const safeDur = Math.max(0.066, elementDurationSec);
  const p = clamp01(localTimeSec / safeDur);
  const rawIntensity = Number(fxConfig.intensity ?? 1.0);
  // Normalize 0..10 LLM scales seamlessly onto [0.25, 1.6] matching Remotion clamping
  const normalizedIntensity = rawIntensity > 2.0 ? Math.min(1.6, rawIntensity / 6.5) : rawIntensity;
  const intensity = Math.max(0.25, Math.min(1.6, Number.isFinite(normalizedIntensity) ? normalizedIntensity : 1.0));

  const primary = fxConfig.primaryColor || primaryColor || '#06B6D4';
  const secondary = fxConfig.secondaryColor || secondaryColor || '#0284C7';
  const accent = fxConfig.accentColor || accentColor || '#10B981';

  ctx.save();
  setDashSafe(ctx, DASH_EMPTY, 0);

  switch (fxKind) {
    case 'server_rack_lights': {
      const vpX = w * 0.5;
      const vpY = h * 0.44;
      const handoffHeat = clamp01((p - 0.84) / 0.16);

      // Perspective aisle vanishing guides
      ctx.strokeStyle = colorWithAlpha(primary, 0.16);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(vpX, vpY);
      ctx.lineTo(w * 0.06, h * 0.94);
      ctx.moveTo(vpX, vpY);
      ctx.lineTo(w * 0.94, h * 0.94);
      ctx.stroke();

      // Horizon radial glow
      const horizonR = Math.min(w, h) * 0.24;
      const grad = ctx.createRadialGradient(vpX, vpY, 0, vpX, vpY, horizonR);
      const centerStop = handoffHeat > 0.15 ? lerpHex('#38BDF8', '#EF4444', handoffHeat * 0.75) : '#E0F7FA';
      grad.addColorStop(0, colorWithAlpha(centerStop, 0.38 * clamp01(0.25 + p * 0.8)));
      grad.addColorStop(0.45, colorWithAlpha(primary, 0.18 * clamp01(0.3 + p * 0.7)));
      grad.addColorStop(1, colorWithAlpha(primary, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(vpX, vpY, horizonR, 0, Math.PI * 2);
      ctx.fill();

      const depthSteps = 10;
      const bladeCount = 6;
      for (let side = -1; side <= 1; side += 2) {
        for (let d = 0; d < depthSteps; d++) {
          const depthFrac = d / (depthSteps - 1);
          const persp = 0.16 + 0.82 * Math.pow(1 - depthFrac, 1.25);
          const rackX = vpX + side * (w * 0.43) * persp;
          const rackTopY = vpY - h * 0.34 * persp;
          const rackBottomY = vpY + h * 0.36 * persp;
          const rackH = rackBottomY - rackTopY;
          const waveFront = clamp01((p - d * 0.065) / 0.16);
          const railW = Math.max(2, 3.5 * persp);

          ctx.strokeStyle = colorWithAlpha(primary, 0.12 + 0.38 * waveFront * (0.4 + 0.6 * (1 - depthFrac)));
          ctx.lineWidth = railW;
          ctx.beginPath();
          ctx.moveTo(rackX, rackTopY);
          ctx.lineTo(rackX, rackBottomY);
          ctx.stroke();

          for (let b = 0; b < bladeCount; b++) {
            const bladeActivation = clamp01((p - d * 0.055 - b * 0.025) / 0.12);
            if (bladeActivation <= 0.02) continue;

            const bladeFrac = (b + 0.5) / bladeCount;
            const by = rackTopY + rackH * bladeFrac;
            const idx = (side > 0 ? 100 : 0) + d * 8 + b;
            const pulse =
              0.55 +
              0.45 * Math.sin(localTimeSec * (2.6 + pseudo01(idx, 3) * 3.8) + pseudo01(idx, 7) * 9);
            const alpha = bladeActivation * pulse * (0.35 + 0.55 * (1 - depthFrac)) * 0.85;
            const barW = Math.max(6, (10 + 18 * persp) * Math.sqrt(intensity));
            const barH = Math.max(1.8, 3.4 * persp);
            const barX = side < 0 ? rackX + 4 * persp : rackX - barW - 4 * persp;
            const color = b % 5 === 0 ? accent : '#38BDF8';

            ctx.fillStyle = colorWithAlpha(color, alpha);
            drawRoundedRectPath(ctx, barX, by - barH / 2, barW, barH, 1);
            ctx.fill();
          }

          if (d < 6 && waveFront > 0.01) {
            ctx.strokeStyle = colorWithAlpha(primary, waveFront * 0.24);
            ctx.lineWidth = railW * 0.9;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(rackX, rackBottomY);
            ctx.lineTo(rackX - side * 14 * persp, rackBottomY + 26 * persp);
            ctx.stroke();
          }
        }
      }
      break;
    }

    case 'heat_stress_pulse': {
      const surge = clamp01(0.18 + p * 0.82);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const thermalPulse = 0.5 + 0.5 * Math.sin(localTimeSec * (3.2 + p * 4.5));

      if (fxConfig?.variant === 'radial_tension_pulse') {
        const ringColor = fxConfig.primaryColor || primary || '#EF4444';
        const glareColor = fxConfig.accentColor || accent || '#F8FAFC';
        const maxR = Math.min(w, h) * 0.42;

        const glareGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 0.65);
        glareGrad.addColorStop(0, colorWithAlpha(glareColor, 0.28 * (0.5 + 0.5 * thermalPulse)));
        glareGrad.addColorStop(0.45, colorWithAlpha(ringColor, 0.16 * surge));
        glareGrad.addColorStop(1, colorWithAlpha(ringColor, 0));
        ctx.fillStyle = glareGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 0.65, 0, Math.PI * 2);
        ctx.fill();

        setDashSafe(ctx, DASH_EMPTY, 0);
        for (let ri = 0; ri < 3; ri++) {
          const wave = (localTimeSec * (0.9 + p * 0.8) + ri * 0.33) % 1;
          const r = Math.max(12, wave * maxR);
          const alpha = (1 - wave) * (0.48 + 0.35 * surge);
          ctx.strokeStyle = colorWithAlpha(ri % 2 === 0 ? glareColor : ringColor, alpha);
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }

      const stressColor = fxConfig.stressColor || '#EF4444';
      const heatAmber = fxConfig.amberColor || '#F59E0B';

      // Processor die radial glow
      const dieR = Math.min(w, h) * 0.34;
      const dieGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, dieR);
      dieGrad.addColorStop(0, colorWithAlpha(heatAmber, 0.34 * surge * (0.65 + 0.35 * thermalPulse)));
      dieGrad.addColorStop(0.5, colorWithAlpha(stressColor, 0.18 * surge));
      dieGrad.addColorStop(1, colorWithAlpha(stressColor, 0));
      ctx.fillStyle = dieGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, dieR, 0, Math.PI * 2);
      ctx.fill();

      // Rising convective thermal shimmer bands
      const bandH = Math.max(4, Math.round(h * 0.035));
      for (let bi = 0; bi < 3; bi++) {
        const yPos = (1 - ((localTimeSec * 0.22 + bi * 0.33) % 1)) * h * 0.65 + h * 0.1;
        const driftX = Math.sin(localTimeSec * 2.8 + bi * 1.9) * 16 * surge;
        const bx = cx - w * 0.28 + driftX;
        const bandAlpha = 0.12 + 0.20 * surge * thermalPulse;
        const bGrad = ctx.createLinearGradient(0, yPos, 0, yPos + bandH);
        bGrad.addColorStop(0, colorWithAlpha(stressColor, 0));
        bGrad.addColorStop(0.5, colorWithAlpha(heatAmber, 0.28 * bandAlpha));
        bGrad.addColorStop(1, colorWithAlpha(stressColor, 0));
        ctx.fillStyle = bGrad;
        ctx.fillRect(bx, yPos, w * 0.56, bandH);
      }

      // 8 PCB 45/90-degree traces
      const drawTracePath = (idx: number) => {
        ctx.beginPath();
        switch (idx) {
          case 0:
            ctx.moveTo(cx - 60, cy - 45);
            ctx.lineTo(w * 0.28, cy - 45);
            ctx.lineTo(w * 0.18, h * 0.24);
            ctx.lineTo(w * 0.04, h * 0.24);
            break;
          case 1:
            ctx.moveTo(cx - 75, cy + 20);
            ctx.lineTo(w * 0.30, cy + 20);
            ctx.lineTo(w * 0.20, h * 0.68);
            ctx.lineTo(w * 0.05, h * 0.68);
            break;
          case 2:
            ctx.moveTo(cx + 60, cy - 45);
            ctx.lineTo(w * 0.72, cy - 45);
            ctx.lineTo(w * 0.82, h * 0.24);
            ctx.lineTo(w * 0.96, h * 0.24);
            break;
          case 3:
            ctx.moveTo(cx + 75, cy + 20);
            ctx.lineTo(w * 0.70, cy + 20);
            ctx.lineTo(w * 0.80, h * 0.68);
            ctx.lineTo(w * 0.95, h * 0.68);
            break;
          case 4:
            ctx.moveTo(cx - 28, cy - 70);
            ctx.lineTo(cx - 28, h * 0.18);
            ctx.lineTo(w * 0.38, h * 0.06);
            break;
          case 5:
            ctx.moveTo(cx + 28, cy - 70);
            ctx.lineTo(cx + 28, h * 0.18);
            ctx.lineTo(w * 0.62, h * 0.06);
            break;
          case 6:
            ctx.moveTo(cx - 28, cy + 70);
            ctx.lineTo(cx - 28, h * 0.82);
            ctx.lineTo(w * 0.38, h * 0.94);
            break;
          case 7:
          default:
            ctx.moveTo(cx + 28, cy + 70);
            ctx.lineTo(cx + 28, h * 0.82);
            ctx.lineTo(w * 0.62, h * 0.94);
            break;
        }
      };

      ctx.lineCap = 'butt';
      for (let idx = 0; idx < 8; idx++) {
        setDashSafe(ctx, DASH_EMPTY, 0);
        ctx.strokeStyle = colorWithAlpha(stressColor, 0.18);
        ctx.lineWidth = 2.0;
        drawTracePath(idx);
        ctx.stroke();

        const speed = 220 + (idx % 4) * 55 + p * 140;
        setDashSafe(ctx, DASH_PCB, -(localTimeSec * speed));
        ctx.strokeStyle = colorWithAlpha(idx % 2 === 0 ? stressColor : heatAmber, 0.45 + 0.45 * surge);
        ctx.lineWidth = 2.8;
        drawTracePath(idx);
        ctx.stroke();
      }
      setDashSafe(ctx, DASH_EMPTY, 0);

      // Corner thermal load hairline meter
      const gaugeW = Math.round(w * 0.14);
      const gaugeX = Math.round(w * 0.79);
      const gaugeY = Math.round(h * 0.10);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(gaugeX, gaugeY);
      ctx.lineTo(gaugeX + gaugeW, gaugeY);
      ctx.stroke();

      ctx.strokeStyle = lerpHex(heatAmber, stressColor, surge);
      ctx.beginPath();
      ctx.moveTo(gaugeX, gaugeY);
      ctx.lineTo(gaugeX + gaugeW * (0.28 + 0.72 * surge), gaugeY);
      ctx.stroke();

      ctx.fillStyle = colorWithAlpha(stressColor, 0.35 + 0.65 * thermalPulse * surge);
      ctx.fillRect(gaugeX + gaugeW - 6, gaugeY - 11, 6, 6);
      break;
    }

    case 'energy_storm_transform': {
      const cx = w * 0.5;
      const cy = h * 0.46;
      const alignProgress = interpolateClamped(p, 0.22, 0.70, 0, 1);
      const structureProgress = interpolateClamped(p, 0.45, 0.92, 0, 1);

      // Core radial bloom
      const coreR = Math.min(w, h) * 0.36;
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      coreGrad.addColorStop(
        0,
        colorWithAlpha(lerpHex('#EF4444', '#E0F7FA', alignProgress), 0.28 * clamp01(0.35 + structureProgress * 0.65))
      );
      coreGrad.addColorStop(
        0.5,
        colorWithAlpha(lerpHex('#991B1B', primary, alignProgress), 0.2 * clamp01(0.25 + structureProgress * 0.75))
      );
      coreGrad.addColorStop(1, colorWithAlpha(primary, 0));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // 24 vector shards morphing from chaos to aligned flanking lanes
      const shardCount = 24;
      ctx.lineCap = 'round';
      for (let i = 0; i < shardCount; i++) {
        const chaoticAngle = pseudo01(i, 3) * Math.PI * 2 + localTimeSec * (0.65 * (1 - alignProgress));
        const chaoticRad = 0.14 + pseudo01(i, 5) * 0.36;
        const rawX = cx + Math.cos(chaoticAngle) * w * chaoticRad;
        const rawY = cy + Math.sin(chaoticAngle) * h * chaoticRad;

        const laneIdx = i % 6;
        const side = i < shardCount / 2 ? -1 : 1;
        const targetX = cx + side * w * (0.14 + (i % 4) * 0.08);
        const targetY = cy + (laneIdx - 2.5) * (h * 0.085);

        const curX = lerp(rawX, targetX, alignProgress);
        const curY = lerp(rawY, targetY, alignProgress);
        const segLen = lerp(28, 72, alignProgress);
        const segAngle = lerp(pseudo01(i, 9) * Math.PI, side > 0 ? 0 : Math.PI, alignProgress);
        const endX = curX + Math.cos(segAngle) * segLen;
        const endY = curY + Math.sin(segAngle) * segLen;

        const color = lerpHex('#EF4444', i % 4 === 0 ? accent : primary, alignProgress);
        const alpha = lerp(0.75, 0.48, structureProgress * 0.6);

        ctx.strokeStyle = colorWithAlpha(color, alpha);
        ctx.lineWidth = 2.4 + (1 - alignProgress) * 1.2;
        ctx.beginPath();
        ctx.moveTo(curX, curY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }

      if (structureProgress > 0.02) {
        // Orthogonal grid hairlines
        ctx.strokeStyle = colorWithAlpha(primary, 0.12 * structureProgress * structureProgress);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = -2; gx <= 2; gx++) {
          const xPos = cx + gx * w * 0.09;
          ctx.moveTo(xPos, cy - h * 0.22);
          ctx.lineTo(xPos, cy + h * 0.22);
        }
        ctx.stroke();

        const nodeX = [cx, cx - w * 0.13, cx + w * 0.13, cx - w * 0.18, cx, cx + w * 0.18];
        const nodeY = [
          cy - h * 0.11,
          cy - h * 0.04,
          cy - h * 0.04,
          cy + h * 0.09,
          cy + h * 0.09,
          cy + h * 0.09,
        ];

        for (let ei = 0; ei < STORM_EDGES.length; ei++) {
          const [aIdx, bIdx] = STORM_EDGES[ei];
          const ax = nodeX[aIdx];
          const ay = nodeY[aIdx];
          const bx = nodeX[bIdx];
          const by = nodeY[bIdx];
          const edgeProg = clamp01((structureProgress - ei * 0.06) / 0.4);
          if (edgeProg <= 0.01) continue;

          setDashSafe(ctx, DASH_EMPTY, 0);
          ctx.strokeStyle = colorWithAlpha(primary, 0.65 * structureProgress);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(lerp(ax, bx, edgeProg), lerp(ay, by, edgeProg));
          ctx.stroke();

          if (edgeProg > 0.8) {
            setDashSafe(ctx, DASH_STORM, -localTimeSec * 150);
            ctx.strokeStyle = colorWithAlpha('#E0F7FA', structureProgress);
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
          }
        }
        setDashSafe(ctx, DASH_EMPTY, 0);

        for (let ni = 0; ni < 6; ni++) {
          const nAppear = clamp01((structureProgress - ni * 0.07) / 0.25) * structureProgress;
          if (nAppear <= 0.01) continue;
          const sz = ni === 4 || ni === 0 ? 9 : 6.5;
          ctx.fillStyle = colorWithAlpha('#091526', nAppear);
          ctx.strokeStyle = colorWithAlpha(ni === 4 ? accent : '#38BDF8', nAppear);
          ctx.lineWidth = 2.2;
          drawRoundedRectPath(ctx, nodeX[ni] - sz, nodeY[ni] - sz, sz * 2, sz * 2, 3);
          ctx.fill();
          ctx.stroke();
        }
      }
      break;
    }

    case 'data_streams': {
      // Specular shimmer band moving gently left -> right
      const sweepX = ((localTimeSec * 0.24) % 1) * (w * 1.35) - w * 0.2;
      const sweepGrad = ctx.createLinearGradient(sweepX - w * 0.08, 0, sweepX + w * 0.16, 0);
      sweepGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      sweepGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.09)');
      sweepGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = sweepGrad;
      ctx.beginPath();
      ctx.moveTo(sweepX, 0);
      ctx.lineTo(sweepX + w * 0.16, 0);
      ctx.lineTo(sweepX + w * 0.08, h);
      ctx.lineTo(sweepX - w * 0.08, h);
      ctx.closePath();
      ctx.fill();

      ctx.lineCap = 'round';
      for (let ci = 0; ci < STREAM_CHANNELS.length; ci++) {
        const yFrac = STREAM_CHANNELS[ci];
        const baseY = h * yFrac;
        const amp = h * (0.012 + (ci % 2) * 0.008);
        const speed = 260 + ci * 45;
        const phase = localTimeSec * 1.9 + ci * 1.25;
        const yCtrl1 = baseY + Math.sin(phase) * amp;
        const yCtrl2 = baseY - Math.sin(phase) * amp;
        const dashOff = -(localTimeSec * speed);

        const traceCurve = () => {
          ctx.beginPath();
          ctx.moveTo(-40, baseY);
          ctx.bezierCurveTo(w * 0.33, yCtrl1, w * 0.66, yCtrl2, w + 40, baseY);
        };

        setDashSafe(ctx, DASH_EMPTY, 0);
        ctx.strokeStyle = colorWithAlpha(secondary, 0.18);
        ctx.lineWidth = 10;
        traceCurve();
        ctx.stroke();

        ctx.strokeStyle = colorWithAlpha(primary, 0.34);
        ctx.lineWidth = 3.2;
        traceCurve();
        ctx.stroke();

        setDashSafe(ctx, DASH_STREAM_MAIN, dashOff);
        ctx.strokeStyle = colorWithAlpha(ci % 2 === 0 ? '#7DD3FC' : '#E0F7FA', 0.72);
        ctx.lineWidth = 2.4;
        traceCurve();
        ctx.stroke();

        setDashSafe(ctx, DASH_STREAM_SUB, dashOff * 1.35 - 90);
        ctx.strokeStyle = colorWithAlpha(accent, 0.45);
        ctx.lineWidth = 1.6;
        traceCurve();
        ctx.stroke();
      }
      setDashSafe(ctx, DASH_EMPTY, 0);
      break;
    }

    case 'network_expansion': {
      const cx = w * 0.5;
      const horizonY = h * 0.34;
      const convergeBrand = clamp01((p - 0.84) / 0.16);

      const atmTop = horizonY - 40;
      const atmH = h * 0.22;
      const atmGrad = ctx.createLinearGradient(0, atmTop, 0, atmTop + atmH);
      atmGrad.addColorStop(0, 'rgba(2, 132, 199, 0)');
      atmGrad.addColorStop(0.65, colorWithAlpha(primary, 0.14 * clamp01(0.3 + p * 0.7)));
      atmGrad.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = atmGrad;
      ctx.fillRect(0, atmTop, w, atmH);

      ctx.lineCap = 'round';
      for (let ri = 0; ri < NETWORK_ROUTES.length; ri++) {
        const [fromIdx, toIdx] = NETWORK_ROUTES[ri];
        const a = NETWORK_HUB_UNIT_COORDS[fromIdx];
        const b = NETWORK_HUB_UNIT_COORDS[toIdx];
        const tierStart = Math.max(a.tier, b.tier) * 0.14 + (ri % 3) * 0.04;
        const drawProg = clamp01((p - tierStart) / 0.24);
        if (drawProg <= 0.02) continue;

        const ax = cx + a.dx * w;
        const ay = a.yFrac * h;
        const bx = cx + b.dx * w;
        const by = b.yFrac * h;
        const ctrlX = (ax + bx) / 2;
        const ctrlY = Math.min(ay, by) - h * 0.045;

        setDashSafe(ctx, DASH_EMPTY, 0);
        ctx.strokeStyle = colorWithAlpha(primary, 0.34 * drawProg);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(ctrlX, ctrlY, bx, by);
        ctx.stroke();

        if (drawProg > 0.45) {
          setDashSafe(ctx, DASH_ROUTE, -(localTimeSec * (170 + (ri % 3) * 35)));
          ctx.strokeStyle = colorWithAlpha(ri % 4 === 0 ? accent : '#BAE6FD', drawProg);
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo(ctrlX, ctrlY, bx, by);
          ctx.stroke();
        }
      }
      setDashSafe(ctx, DASH_EMPTY, 0);

      for (let hi = 0; hi < NETWORK_HUB_UNIT_COORDS.length; hi++) {
        const hub = NETWORK_HUB_UNIT_COORDS[hi];
        const appear = clamp01((p - hub.tier * 0.15 - (hi % 3) * 0.03) / 0.14);
        if (appear <= 0.02) continue;
        const hx = cx + hub.dx * w;
        const hy = hub.yFrac * h;
        const isCore = hub.tier === 0;
        const r = (isCore ? 8 : hub.tier === 1 ? 5.5 : 4) * appear;

        ctx.strokeStyle = colorWithAlpha(isCore ? accent : primary, 0.45 * appear);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(hx, hy, r * 2.2, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = colorWithAlpha(isCore ? '#E0F7FA' : '#38BDF8', appear);
        ctx.beginPath();
        ctx.arc(hx, hy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (convergeBrand > 0.04) {
        ctx.strokeStyle = colorWithAlpha('#38BDF8', 0.55 * convergeBrand);
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let ci = 0; ci < 5; ci++) {
          const hub = NETWORK_HUB_UNIT_COORDS[ci];
          const hx = cx + hub.dx * w;
          const hy = hub.yFrac * h;
          ctx.moveTo(hx, hy);
          ctx.lineTo(lerp(hx, cx, convergeBrand), lerp(hy, h * 0.34, convergeBrand));
        }
        ctx.stroke();
      }
      break;
    }

    case 'logo_reveal_stage': {
      const cx = w * 0.5;
      const logoCy = h * 0.33;
      const convergeFade =
        p <= 0.22
          ? interpolateClamped(p, 0, 0.22, 0.85, 0.45)
          : interpolateClamped(p, 0.22, 0.38, 0.45, 0);
      const convergeProgress = clamp01(p / 0.24);
      const auraReveal = clamp01((p - 0.12) / 0.35);
      const auraBreath = 0.85 + 0.15 * Math.sin(localTimeSec * 1.8);
      const ruleDraw = clamp01((p - 0.24) / 0.28);
      const sweepFrac = clamp01((p - 0.28) / 0.55);
      const sweepX = lerp(-w * 0.2, w * 1.2, sweepFrac);

      // Studio halo behind brand mark
      if (auraReveal > 0.01) {
        const haloR = Math.max(w * 0.28, h * 0.24);
        const haloGrad = ctx.createRadialGradient(cx, logoCy, 0, cx, logoCy, haloR);
        haloGrad.addColorStop(0, colorWithAlpha(primary, 0.26 * auraReveal * auraBreath));
        haloGrad.addColorStop(0.52, colorWithAlpha(secondary, 0.11 * auraReveal * auraBreath));
        haloGrad.addColorStop(1, colorWithAlpha(primary, 0));
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        if (typeof ctx.ellipse === 'function') {
          ctx.ellipse(cx, logoCy, w * 0.28, h * 0.24, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(cx, logoCy, haloR * 0.85, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // Converging bridge lines
      if (convergeFade > 0.02) {
        const originsX = [w * 0.08, w * 0.24, w * 0.76, w * 0.92];
        const originsY = [h * 0.72, h * 0.85, h * 0.85, h * 0.72];
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (let idx = 0; idx < 4; idx++) {
          ctx.strokeStyle = colorWithAlpha(idx % 2 === 0 ? primary : accent, convergeFade);
          ctx.beginPath();
          ctx.moveTo(
            lerp(originsX[idx], cx, convergeProgress * 0.55),
            lerp(originsY[idx], logoCy, convergeProgress * 0.55)
          );
          ctx.lineTo(
            lerp(originsX[idx], cx, convergeProgress),
            lerp(originsY[idx], logoCy, convergeProgress)
          );
          ctx.stroke();
        }
      }

      // Symmetrical hairline divider
      if (ruleDraw > 0.02) {
        const x1 = cx - w * 0.16 * ruleDraw;
        const x2 = cx + w * 0.16 * ruleDraw;
        const ruleY = h * 0.49;
        const rGrad = ctx.createLinearGradient(x1, ruleY, x2, ruleY);
        rGrad.addColorStop(0, colorWithAlpha(primary, 0));
        rGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.82)');
        rGrad.addColorStop(1, colorWithAlpha(accent, 0));
        ctx.strokeStyle = rGrad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, ruleY);
        ctx.lineTo(x2, ruleY);
        ctx.stroke();
      }

      // Diagonal specular light sheen
      if (sweepFrac > 0.02 && sweepFrac < 0.98) {
        const sGrad = ctx.createLinearGradient(sweepX - w * 0.10, 0, sweepX + w * 0.14, 0);
        sGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        sGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.11)');
        sGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sGrad;
        ctx.beginPath();
        ctx.moveTo(sweepX, 0);
        ctx.lineTo(sweepX + w * 0.14, 0);
        ctx.lineTo(sweepX + w * 0.04, h);
        ctx.lineTo(sweepX - w * 0.10, h);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'kinetic_underline_sweep': {
      const barW = Math.round(w * 0.24);
      const cx = Math.round(w * 0.5);
      const barY = Math.round(h * 0.72);
      const delayFrac = Math.min(0.45, Math.max(0, Number(fxConfig.delaySec ?? 1.4) / Math.max(1, safeDur)));
      const drawProgress = clamp01((p - delayFrac) / 0.24);

      if (drawProgress > 0.02) {
        const x1 = cx - barW * 0.5 * drawProgress;
        const x2 = cx + barW * 0.5 * drawProgress;
        // Soft bloom halo matching Remotion `boxShadow: 0 0 12px`
        const glowGrad = ctx.createLinearGradient(x1, barY, x2, barY);
        glowGrad.addColorStop(0, colorWithAlpha(primary, 0));
        glowGrad.addColorStop(0.5, colorWithAlpha(accent, 0.28));
        glowGrad.addColorStop(1, colorWithAlpha(primary, 0));
        ctx.strokeStyle = glowGrad;
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, barY);
        ctx.lineTo(x2, barY);
        ctx.stroke();

        const uGrad = ctx.createLinearGradient(x1, barY, x2, barY);
        uGrad.addColorStop(0, colorWithAlpha(primary, 0));
        uGrad.addColorStop(0.5, colorWithAlpha(accent, 0.92));
        uGrad.addColorStop(1, colorWithAlpha(primary, 0));
        ctx.strokeStyle = uGrad;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, barY);
        ctx.lineTo(x2, barY);
        ctx.stroke();
      }
      break;
    }

    case 'volumetric_light_rays': {
      const sway = Math.sin(localTimeSec * 0.55) * (w * 0.025);
      const breathe = 0.75 + 0.25 * Math.sin(localTimeSec * 1.2);
      const rayGrad = ctx.createLinearGradient(0, 0, w * 0.15, h);
      rayGrad.addColorStop(0, colorWithAlpha('#BAE6FD', 0.14 * breathe * intensity));
      rayGrad.addColorStop(0.6, colorWithAlpha(primary, 0.05 * breathe * intensity));
      rayGrad.addColorStop(1, colorWithAlpha(primary, 0));
      ctx.fillStyle = rayGrad;

      const rayW = w * 0.08;
      for (let idx = 0; idx < LIGHT_RAY_ORIGINS.length; idx++) {
        const rxFrac = LIGHT_RAY_ORIGINS[idx];
        const topX = w * rxFrac + sway * (idx % 2 === 0 ? 1 : -0.7);
        ctx.beginPath();
        ctx.moveTo(topX, 0);
        ctx.lineTo(topX + rayW, 0);
        ctx.lineTo(topX + rayW * 2.1, h);
        ctx.lineTo(topX - rayW * 0.5, h);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'particle_field': {
      const count = Math.min(18, Math.max(8, Number(fxConfig.count || 12)));
      for (let i = 0; i < count; i++) {
        const bx = pseudo01(i, 1);
        const by = (pseudo01(i, 2) - localTimeSec * 0.06 + 10) % 1;
        const xFrac = bx + Math.sin(localTimeSec * 0.9 + i) * 0.012;
        const alpha = Math.sin(clamp01(by) * Math.PI) * 0.34 * intensity;
        if (alpha <= 0.005) continue;
        const px = xFrac * w;
        const py = by * h;
        const glowR = 9 + (i % 3) * 3.5;
        // Soft radial bloom matching Remotion particle `boxShadow: 0 0 8px`
        const pGrad = ctx.createRadialGradient(px, py, 0, px, py, glowR);
        pGrad.addColorStop(0, colorWithAlpha(accent, Math.min(0.85, alpha * 1.9)));
        pGrad.addColorStop(0.35, colorWithAlpha(primary, alpha * 0.75));
        pGrad.addColorStop(1, colorWithAlpha(primary, 0));
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
  return true;
}

/**
 * Resolves a CSS background gradient (`radial-gradient`, `linear-gradient`, `repeating-linear-gradient`)
 * into a CanvasGradient or solid color fallback so AI transition & bloom FX shapes render on Canvas 2D.
 */
export function resolveCssGradientOrFill(
  ctx: CanvasRenderingContext2D,
  cssBackground: string | undefined,
  width: number,
  height: number
): string | CanvasGradient | undefined {
  if (!cssBackground || typeof cssBackground !== 'string') return undefined;
  const trimmed = cssBackground.trim();
  if (!trimmed) return undefined;
  if (!trimmed.includes('gradient(')) {
    return trimmed;
  }

  const colors = trimmed.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|transparent/gi);
  if (!colors || colors.length === 0) return undefined;
  const normalizeStop = (c: string) => (c.toLowerCase() === 'transparent' ? 'rgba(0, 0, 0, 0)' : c);

  if (trimmed.includes('radial-gradient')) {
    const r = Math.max(width, height) * 0.65;
    const grad = ctx.createRadialGradient(width * 0.5, height * 0.5, 0, width * 0.5, height * 0.5, r);
    if (colors.length === 1) {
      grad.addColorStop(0, normalizeStop(colors[0]));
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      for (let i = 0; i < colors.length; i++) {
        grad.addColorStop(i / (colors.length - 1), normalizeStop(colors[i]));
      }
    }
    return grad;
  }

  const isHorizontal = /90deg|to\s+right/i.test(trimmed);
  const grad = isHorizontal
    ? ctx.createLinearGradient(0, 0, width, 0)
    : ctx.createLinearGradient(0, 0, 0, height);
  if (colors.length === 1) {
    grad.addColorStop(0, normalizeStop(colors[0]));
    grad.addColorStop(1, normalizeStop(colors[0]));
  } else {
    for (let i = 0; i < colors.length; i++) {
      grad.addColorStop(i / (colors.length - 1), normalizeStop(colors[i]));
    }
  }
  return grad;
}
