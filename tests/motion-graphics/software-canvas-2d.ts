/**
 * Pure deterministic RGBA software rasterizer implementing the CanvasRenderingContext2D
 * subset used by DeterministicMotionGraphicsCanvasRenderer and renderProceduralFxToCanvas.
 *
 * Used by headless Node regression & visual parity tests to verify actual rendered pixels,
 * transforms, clipping, gradients, blending, dashed strokes, and glyph coverage with
 * zero OS/GPU font variance.
 */

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number; // 0..1
}

type Mat2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

interface ClipRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface SubPath {
  points: Array<{ x: number; y: number }>;
  closed: boolean;
}

interface CanvasState {
  matrix: Mat2D;
  clip: ClipRect;
  globalAlpha: number;
  globalCompositeOperation: string;
  fillStyle: any;
  strokeStyle: any;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  lineDash: number[];
  lineDashOffset: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  direction: string;
  letterSpacing: string;
}

export interface SoftwareTextDrawRecord {
  text: string;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  direction: string;
  letterSpacing: string;
  font: string;
  fontSize: number;
  fillStyle: string;
}

function isZeroWidthBidiControl(ch: string): boolean {
  const code = ch.codePointAt(0) || 0;
  return (
    code === 0x061c ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

function parseLetterSpacingPx(raw: string, fontSize: number): number {
  if (!raw || raw === 'normal') return 0;
  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed === '0' || trimmed === '0px') return 0;
  const pxMatch = trimmed.match(/^(-?[\d.]+)px$/);
  if (pxMatch) return Number(pxMatch[1]) || 0;
  const emMatch = trimmed.match(/^(-?[\d.]+)em$/);
  if (emMatch) return (Number(emMatch[1]) || 0) * fontSize;
  const bare = Number(trimmed);
  return Number.isFinite(bare) ? bare : 0;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function parseCssColor(input: unknown): RgbaColor {
  if (typeof input !== 'string') return { r: 0, g: 0, b: 0, a: 1 };
  const s = input.trim();
  if (!s || s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16) || 0,
        g: parseInt(hex[1] + hex[1], 16) || 0,
        b: parseInt(hex[2] + hex[2], 16) || 0,
        a: 1,
      };
    }
    if (hex.length === 6) {
      const n = parseInt(hex, 16) || 0;
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
    }
    if (hex.length === 8) {
      const n = parseInt(hex.slice(0, 6), 16) || 0;
      const a = (parseInt(hex.slice(6, 8), 16) || 0) / 255;
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
    }
  }

  const rgbaMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgbaMatch) {
    return {
      r: clamp(Math.round(Number(rgbaMatch[1])), 0, 255),
      g: clamp(Math.round(Number(rgbaMatch[2])), 0, 255),
      b: clamp(Math.round(Number(rgbaMatch[3])), 0, 255),
      a: rgbaMatch[4] !== undefined ? clamp(Number(rgbaMatch[4]), 0, 1) : 1,
    };
  }

  return { r: 255, g: 255, b: 255, a: 1 };
}

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function invertMat(m: Mat2D): Mat2D | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-9) return null;
  const invDet = 1 / det;
  const a = m[3] * invDet;
  const b = -m[1] * invDet;
  const c = -m[2] * invDet;
  const d = m[0] * invDet;
  const e = -(a * m[4] + c * m[5]);
  const f = -(b * m[4] + d * m[5]);
  return [a, b, c, d, e, f];
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

class SoftwareGradient {
  public stops: Array<{ offset: number; color: RgbaColor }> = [];
  constructor(
    public readonly kind: 'linear' | 'radial',
    public readonly coords: number[]
  ) {}

  public addColorStop(offset: number, color: string): void {
    this.stops.push({ offset: clamp(offset, 0, 1), color: parseCssColor(color) });
    this.stops.sort((a, b) => a.offset - b.offset);
  }

  public sampleAtLocal(lx: number, ly: number): RgbaColor {
    if (this.stops.length === 0) return { r: 0, g: 0, b: 0, a: 0 };
    if (this.stops.length === 1) return this.stops[0].color;

    let t = 0;
    if (this.kind === 'linear') {
      const [x0, y0, x1, y1] = this.coords;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const lenSq = dx * dx + dy * dy;
      t = lenSq > 1e-6 ? clamp(((lx - x0) * dx + (ly - y0) * dy) / lenSq, 0, 1) : 0;
    } else {
      const [_x0, _y0, r0, x1, y1, r1] = this.coords;
      const dist = Math.hypot(lx - x1, ly - y1);
      const span = Math.max(1e-5, r1 - r0);
      t = clamp((dist - r0) / span, 0, 1);
    }

    if (t <= this.stops[0].offset) return this.stops[0].color;
    const last = this.stops[this.stops.length - 1];
    if (t >= last.offset) return last.color;

    for (let i = 0; i < this.stops.length - 1; i++) {
      const s0 = this.stops[i];
      const s1 = this.stops[i + 1];
      if (t >= s0.offset && t <= s1.offset) {
        const span = Math.max(1e-6, s1.offset - s0.offset);
        const f = (t - s0.offset) / span;
        return {
          r: Math.round(s0.color.r + (s1.color.r - s0.color.r) * f),
          g: Math.round(s0.color.g + (s1.color.g - s0.color.g) * f),
          b: Math.round(s0.color.b + (s1.color.b - s0.color.b) * f),
          a: s0.color.a + (s1.color.a - s0.color.a) * f,
        };
      }
    }
    return last.color;
  }
}

export class SoftwareCanvas2DContext {
  public readonly width: number;
  public readonly height: number;
  public readonly pixels: Uint8ClampedArray;
  public readonly textDraws: SoftwareTextDrawRecord[] = [];

  private state: CanvasState;
  private stack: CanvasState[] = [];
  private subPaths: SubPath[] = [];
  private currentSubPath: SubPath | null = null;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8ClampedArray(width * height * 4);
    this.state = {
      matrix: [1, 0, 0, 1, 0, 0],
      clip: { x0: 0, y0: 0, x1: width, y1: height },
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDash: [],
      lineDashOffset: 0,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetY: 0,
      font: '700 36px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      direction: 'ltr',
      letterSpacing: '0px',
    };
  }

  public get globalAlpha(): number { return this.state.globalAlpha; }
  public set globalAlpha(v: number) { this.state.globalAlpha = clamp(Number(v) || 0, 0, 1); }

  public get globalCompositeOperation(): string { return this.state.globalCompositeOperation; }
  public set globalCompositeOperation(v: string) { this.state.globalCompositeOperation = v || 'source-over'; }

  public get fillStyle(): any { return this.state.fillStyle; }
  public set fillStyle(v: any) { this.state.fillStyle = v; }

  public get strokeStyle(): any { return this.state.strokeStyle; }
  public set strokeStyle(v: any) { this.state.strokeStyle = v; }

  public get lineWidth(): number { return this.state.lineWidth; }
  public set lineWidth(v: number) { this.state.lineWidth = Math.max(0.1, Number(v) || 1); }

  public get lineCap(): string { return this.state.lineCap; }
  public set lineCap(v: string) { this.state.lineCap = v; }

  public get lineJoin(): string { return this.state.lineJoin; }
  public set lineJoin(v: string) { this.state.lineJoin = v; }

  public get lineDashOffset(): number { return this.state.lineDashOffset; }
  public set lineDashOffset(v: number) { this.state.lineDashOffset = Number(v) || 0; }

  public get shadowColor(): string { return this.state.shadowColor; }
  public set shadowColor(v: string) { this.state.shadowColor = v; }

  public get shadowBlur(): number { return this.state.shadowBlur; }
  public set shadowBlur(v: number) { this.state.shadowBlur = Number(v) || 0; }

  public get shadowOffsetY(): number { return this.state.shadowOffsetY; }
  public set shadowOffsetY(v: number) { this.state.shadowOffsetY = Number(v) || 0; }

  public get font(): string { return this.state.font; }
  public set font(v: string) { this.state.font = v; }

  public get textAlign(): string { return this.state.textAlign; }
  public set textAlign(v: string) { this.state.textAlign = v; }

  public get textBaseline(): string { return this.state.textBaseline; }
  public set textBaseline(v: string) { this.state.textBaseline = v; }

  public get direction(): string { return this.state.direction; }
  public set direction(v: string) { this.state.direction = v === 'rtl' ? 'rtl' : 'ltr'; }

  public get letterSpacing(): string { return this.state.letterSpacing; }
  public set letterSpacing(v: string | number) {
    if (typeof v === 'number') {
      this.state.letterSpacing = Number.isFinite(v) ? `${v}px` : '0px';
    } else if (typeof v === 'string' && v.trim()) {
      this.state.letterSpacing = v.trim();
    } else {
      this.state.letterSpacing = '0px';
    }
  }

  public save(): void {
    this.stack.push({
      ...this.state,
      matrix: [...this.state.matrix] as Mat2D,
      clip: { ...this.state.clip },
      lineDash: [...this.state.lineDash],
    });
  }

  public restore(): void {
    const prev = this.stack.pop();
    if (prev) this.state = prev;
  }

  public translate(tx: number, ty: number): void {
    this.state.matrix = mulMat(this.state.matrix, [1, 0, 0, 1, tx, ty]);
  }

  public scale(sx: number, sy: number): void {
    this.state.matrix = mulMat(this.state.matrix, [sx, 0, 0, sy, 0, 0]);
  }

  public rotate(rad: number): void {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    this.state.matrix = mulMat(this.state.matrix, [c, s, -s, c, 0, 0]);
  }

  public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.state.matrix = mulMat(this.state.matrix, [a, b, c, d, e, f]);
  }

  public setLineDash(segments: number[]): void {
    this.state.lineDash = Array.isArray(segments) ? segments.filter((n) => n > 0) : [];
  }

  public createLinearGradient(x0: number, y0: number, x1: number, y1: number): SoftwareGradient {
    return new SoftwareGradient('linear', [x0, y0, x1, y1]);
  }

  public createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): SoftwareGradient {
    return new SoftwareGradient('radial', [x0, y0, r0, x1, y1, r1]);
  }

  public clearRect(x: number, y: number, w: number, h: number): void {
    if (x <= 0 && y <= 0 && w >= this.width && h >= this.height && this.state.matrix[0] === 1 && this.state.matrix[3] === 1) {
      this.pixels.fill(0);
      return;
    }
    const p0 = applyMat(this.state.matrix, x, y);
    const p1 = applyMat(this.state.matrix, x + w, y + h);
    const ix0 = clamp(Math.floor(Math.min(p0.x, p1.x)), 0, this.width);
    const iy0 = clamp(Math.floor(Math.min(p0.y, p1.y)), 0, this.height);
    const ix1 = clamp(Math.ceil(Math.max(p0.x, p1.x)), 0, this.width);
    const iy1 = clamp(Math.ceil(Math.max(p0.y, p1.y)), 0, this.height);
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        const idx = (py * this.width + px) * 4;
        this.pixels[idx] = 0;
        this.pixels[idx + 1] = 0;
        this.pixels[idx + 2] = 0;
        this.pixels[idx + 3] = 0;
      }
    }
  }

  public beginPath(): void {
    this.subPaths = [];
    this.currentSubPath = null;
  }

  public closePath(): void {
    if (this.currentSubPath && this.currentSubPath.points.length > 1) {
      this.currentSubPath.closed = true;
    }
  }

  public moveTo(x: number, y: number): void {
    const pt = applyMat(this.state.matrix, x, y);
    this.currentSubPath = { points: [pt], closed: false };
    this.subPaths.push(this.currentSubPath);
  }

  public lineTo(x: number, y: number): void {
    const pt = applyMat(this.state.matrix, x, y);
    if (!this.currentSubPath) {
      this.currentSubPath = { points: [pt], closed: false };
      this.subPaths.push(this.currentSubPath);
    } else {
      this.currentSubPath.points.push(pt);
    }
  }

  public quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    const inv = this.currentSubPath?.points[this.currentSubPath.points.length - 1];
    if (!inv) {
      this.moveTo(x, y);
      return;
    }
    const p1 = applyMat(this.state.matrix, cpx, cpy);
    const p2 = applyMat(this.state.matrix, x, y);
    const p0 = inv;
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      this.currentSubPath!.points.push({
        x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
        y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
      });
    }
  }

  public bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void {
    const p0 = this.currentSubPath?.points[this.currentSubPath.points.length - 1];
    if (!p0) {
      this.moveTo(x, y);
      return;
    }
    const p1 = applyMat(this.state.matrix, cp1x, cp1y);
    const p2 = applyMat(this.state.matrix, cp2x, cp2y);
    const p3 = applyMat(this.state.matrix, x, y);
    const steps = 18;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      this.currentSubPath!.points.push({
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
      });
    }
  }

  public rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  public roundRect(x: number, y: number, w: number, h: number, _radii?: number | number[]): void {
    this.rect(x, y, w, h);
  }

  public arc(cx: number, cy: number, r: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void {
    this.ellipse(cx, cy, r, r, 0, startAngle, endAngle, counterclockwise);
  }

  public ellipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void {
    if (rx <= 0 || ry <= 0) return;
    let delta = endAngle - startAngle;
    if (!counterclockwise && delta < 0) delta += Math.PI * 2;
    if (counterclockwise && delta > 0) delta -= Math.PI * 2;
    const steps = Math.max(12, Math.min(48, Math.ceil(Math.abs(delta) * 8)));
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    for (let i = 0; i <= steps; i++) {
      const a = startAngle + (delta * i) / steps;
      const ex = Math.cos(a) * rx;
      const ey = Math.sin(a) * ry;
      const lx = cx + ex * cosR - ey * sinR;
      const ly = cy + ex * sinR + ey * cosR;
      if (i === 0 && !this.currentSubPath) {
        this.moveTo(lx, ly);
      } else {
        this.lineTo(lx, ly);
      }
    }
    if (Math.abs(Math.abs(delta) - Math.PI * 2) < 1e-3 && this.currentSubPath) {
      this.currentSubPath.closed = true;
    }
  }

  public clip(): void {
    if (this.subPaths.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const sp of this.subPaths) {
      for (const p of sp.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (minX <= maxX && minY <= maxY) {
      const nextX0 = Math.max(this.state.clip.x0, Math.floor(minX));
      const nextY0 = Math.max(this.state.clip.y0, Math.floor(minY));
      const nextX1 = Math.max(nextX0, Math.min(this.state.clip.x1, Math.ceil(maxX)));
      const nextY1 = Math.max(nextY0, Math.min(this.state.clip.y1, Math.ceil(maxY)));
      this.state.clip = { x0: nextX0, y0: nextY0, x1: nextX1, y1: nextY1 };
    }
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    const prev = this.subPaths;
    const prevCur = this.currentSubPath;
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
    this.subPaths = prev;
    this.currentSubPath = prevCur;
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    const prev = this.subPaths;
    const prevCur = this.currentSubPath;
    this.beginPath();
    this.rect(x, y, w, h);
    this.stroke();
    this.subPaths = prev;
    this.currentSubPath = prevCur;
  }

  private blendPixel(px: number, py: number, color: RgbaColor): void {
    if (
      px < this.state.clip.x0 ||
      px >= this.state.clip.x1 ||
      py < this.state.clip.y0 ||
      py >= this.state.clip.y1 ||
      px < 0 ||
      px >= this.width ||
      py < 0 ||
      py >= this.height
    ) {
      return;
    }
    const srcA = clamp(color.a * this.state.globalAlpha, 0, 1);
    if (srcA <= 0.001) return;

    const idx = (py * this.width + px) * 4;
    const dstR = this.pixels[idx];
    const dstG = this.pixels[idx + 1];
    const dstB = this.pixels[idx + 2];
    const dstA = this.pixels[idx + 3] / 255;

    const op = this.state.globalCompositeOperation;
    if (op === 'screen') {
      const sr = color.r * srcA;
      const sg = color.g * srcA;
      const sb = color.b * srcA;
      this.pixels[idx] = clamp(Math.round(255 - ((255 - dstR) * (255 - sr)) / 255), 0, 255);
      this.pixels[idx + 1] = clamp(Math.round(255 - ((255 - dstG) * (255 - sg)) / 255), 0, 255);
      this.pixels[idx + 2] = clamp(Math.round(255 - ((255 - dstB) * (255 - sb)) / 255), 0, 255);
      this.pixels[idx + 3] = clamp(Math.round((srcA + dstA * (1 - srcA)) * 255), 0, 255);
      return;
    }

    if (op === 'lighter') {
      this.pixels[idx] = clamp(Math.round(dstR + color.r * srcA), 0, 255);
      this.pixels[idx + 1] = clamp(Math.round(dstG + color.g * srcA), 0, 255);
      this.pixels[idx + 2] = clamp(Math.round(dstB + color.b * srcA), 0, 255);
      this.pixels[idx + 3] = clamp(Math.round((srcA + dstA * (1 - srcA)) * 255), 0, 255);
      return;
    }

    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 1e-6) return;
    this.pixels[idx] = clamp(Math.round((color.r * srcA + dstR * dstA * (1 - srcA)) / outA), 0, 255);
    this.pixels[idx + 1] = clamp(Math.round((color.g * srcA + dstG * dstA * (1 - srcA)) / outA), 0, 255);
    this.pixels[idx + 2] = clamp(Math.round((color.b * srcA + dstB * dstA * (1 - srcA)) / outA), 0, 255);
    this.pixels[idx + 3] = clamp(Math.round(outA * 255), 0, 255);
  }

  private resolveStyleAtScreen(style: any, sx: number, sy: number, invMat: Mat2D | null): RgbaColor {
    if (style instanceof SoftwareGradient) {
      if (!invMat) return style.sampleAtLocal(sx, sy);
      const local = applyMat(invMat, sx, sy);
      return style.sampleAtLocal(local.x, local.y);
    }
    return parseCssColor(style);
  }

  public fill(): void {
    if (this.subPaths.length === 0) return;
    const isGrad = this.state.fillStyle instanceof SoftwareGradient;
    const solid = isGrad ? null : parseCssColor(this.state.fillStyle);
    if (solid && solid.a * this.state.globalAlpha <= 0.001) return;
    const invMat = isGrad ? invertMat(this.state.matrix) : null;

    for (const sp of this.subPaths) {
      const pts = sp.points;
      if (pts.length < 3) continue;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const yStart = Math.max(this.state.clip.y0, 0, Math.floor(minY));
      const yEnd = Math.min(this.state.clip.y1, this.height, Math.ceil(maxY));
      const intersections: number[] = [];

      for (let py = yStart; py < yEnd; py++) {
        const scanY = py + 0.5;
        intersections.length = 0;
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i];
          const p1 = pts[(i + 1) % pts.length];
          if ((p0.y <= scanY && p1.y > scanY) || (p1.y <= scanY && p0.y > scanY)) {
            const t = (scanY - p0.y) / (p1.y - p0.y);
            intersections.push(p0.x + t * (p1.x - p0.x));
          }
        }
        intersections.sort((a, b) => a - b);
        for (let k = 0; k + 1 < intersections.length; k += 2) {
          const xStart = Math.max(this.state.clip.x0, 0, Math.floor(intersections[k]));
          const xEnd = Math.min(this.state.clip.x1, this.width, Math.ceil(intersections[k + 1]));
          for (let px = xStart; px < xEnd; px++) {
            const col = solid || this.resolveStyleAtScreen(this.state.fillStyle, px + 0.5, scanY, invMat);
            this.blendPixel(px, py, col);
          }
        }
      }
    }
  }

  public stroke(): void {
    if (this.subPaths.length === 0) return;
    const isGrad = this.state.strokeStyle instanceof SoftwareGradient;
    const solid = isGrad ? null : parseCssColor(this.state.strokeStyle);
    if (solid && solid.a * this.state.globalAlpha <= 0.001) return;
    const invMat = isGrad ? invertMat(this.state.matrix) : null;

    const scaleApprox = Math.hypot(this.state.matrix[0], this.state.matrix[1]) || 1;
    const halfW = Math.max(0.5, (this.state.lineWidth * scaleApprox) * 0.5);
    const r = Math.max(0, Math.floor(halfW));
    const dash = this.state.lineDash;
    const dashPeriod = dash.reduce((acc, v) => acc + v, 0);

    for (const sp of this.subPaths) {
      const pts = sp.points;
      if (pts.length < 2) continue;
      const segCount = sp.closed ? pts.length : pts.length - 1;
      let distAcc = ((this.state.lineDashOffset % (dashPeriod || 1)) + (dashPeriod || 1)) % (dashPeriod || 1);

      for (let i = 0; i < segCount; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % pts.length];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 0.05) continue;
        const steps = Math.max(1, Math.ceil(segLen * 1.5));
        const stepLen = segLen / steps;

        for (let s = 0; s <= steps; s++) {
          const curDist = distAcc + s * stepLen;
          if (dashPeriod > 0) {
            let rem = curDist % dashPeriod;
            let on = true;
            for (let d = 0; d < dash.length; d++) {
              if (rem <= dash[d]) {
                on = d % 2 === 0;
                break;
              }
              rem -= dash[d];
            }
            if (!on) continue;
          }

          const t = s / steps;
          const cx = Math.round(p0.x + dx * t);
          const cy = Math.round(p0.y + dy * t);
          const col = solid || this.resolveStyleAtScreen(this.state.strokeStyle, cx, cy, invMat);
          if (r === 0) {
            this.blendPixel(cx, cy, col);
          } else {
            for (let oy = -r; oy <= r; oy++) {
              for (let ox = -r; ox <= r; ox++) {
                if (ox * ox + oy * oy <= (r + 0.5) * (r + 0.5)) {
                  this.blendPixel(cx + ox, cy + oy, col);
                }
              }
            }
          }
        }
        distAcc += segLen;
      }
    }
  }

  private parseFontSize(): number {
    const m = this.state.font.match(/([\d.]+)px/i);
    return m ? Math.max(6, Number(m[1])) : 24;
  }

  public measureText(text: string): {
    width: number;
    actualBoundingBoxAscent: number;
    actualBoundingBoxDescent: number;
  } {
    const fontSize = this.parseFontSize();
    const spacingPx = parseLetterSpacingPx(this.state.letterSpacing, fontSize);
    const chars = Array.from(text || '').filter((ch) => !isZeroWidthBidiControl(ch));
    let widthUnits = 0;
    for (const ch of chars) {
      widthUnits += ch === ' ' ? 0.34 : 0.58;
    }
    const extraSpacing = chars.length > 1 ? spacingPx * (chars.length - 1) : 0;
    return {
      width: Math.max(0, widthUnits * fontSize + extraSpacing),
      actualBoundingBoxAscent: fontSize * 0.78,
      actualBoundingBoxDescent: fontSize * 0.22,
    };
  }

  /**
   * Deterministic procedural 5x7 glyph stamp in local design coordinates so every distinct
   * non-space character produces a deterministic, distinct, transform-aware pixel footprint.
   */
  public fillText(text: string, x: number, y: number): void {
    if (!text) return;
    const fontSize = this.parseFontSize();
    const spacingPx = parseLetterSpacingPx(this.state.letterSpacing, fontSize);
    const totalW = this.measureText(text).width;
    const isRtl = this.state.direction === 'rtl';

    let effectiveAlign = this.state.textAlign;
    if (effectiveAlign === 'start') effectiveAlign = isRtl ? 'right' : 'left';
    else if (effectiveAlign === 'end') effectiveAlign = isRtl ? 'left' : 'right';

    let startX = x;
    if (effectiveAlign === 'center') startX = x - totalW / 2;
    else if (effectiveAlign === 'right') startX = x - totalW;

    let topY = y - fontSize * 0.75;
    if (this.state.textBaseline === 'middle') topY = y - fontSize * 0.42;
    else if (this.state.textBaseline === 'top') topY = y;

    const screenPos = applyMat(this.state.matrix, x, y);
    this.textDraws.push({
      text,
      x,
      y,
      screenX: Number(screenPos.x.toFixed(2)),
      screenY: Number(screenPos.y.toFixed(2)),
      direction: this.state.direction,
      letterSpacing: this.state.letterSpacing,
      font: this.state.font,
      fontSize,
      fillStyle: typeof this.state.fillStyle === 'string' ? this.state.fillStyle : 'gradient',
    });

    const glyphH = fontSize * 0.84;
    const chars = Array.from(text).filter((ch) => !isZeroWidthBidiControl(ch));
    let cursorX = isRtl ? startX + totalW : startX;

    for (let idx = 0; idx < chars.length; idx++) {
      const ch = chars[idx];
      const adv = (ch === ' ' ? 0.34 : 0.58) * fontSize;
      const step = adv + (idx < chars.length - 1 ? spacingPx : 0);
      if (ch === ' ') {
        cursorX += isRtl ? -step : step;
        continue;
      }
      const gx = isRtl ? cursorX - adv : cursorX;
      const code = ch.codePointAt(0) || 65;
      const cellW = (adv * 0.82) / 5;
      const cellH = glyphH / 7;

      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          const bitHash = ((code * 31 + row * 17 + col * 13) ^ (code >> (row % 4))) & 3;
          const border = row === 0 || row === 6 || col === 0;
          if (bitHash !== 0 || border) {
            this.fillRect(gx + col * cellW, topY + row * cellH, Math.max(1, cellW * 0.92), Math.max(1, cellH * 0.92));
          }
        }
      }
      cursorX += isRtl ? -step : step;
    }
  }
}
