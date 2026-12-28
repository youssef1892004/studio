import type {
  DetectedRegionBounds,
  DetectedTextBand,
  MediaCropRect,
} from '@/lib/composition/media-crop';

export interface StructuralShotFingerprint {
  readonly gridLum: number[];
  readonly bandProfile: number[];
  readonly aspectRatio: number;
  readonly backdropColor: string;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`.toUpperCase();
}

/**
 * Samples border and dominant interior color clusters of an RGBA frame to derive a
 * harmonious product palette (background, surface, primary, secondary) without letting
 * a single tiny high-saturation button hijack the whole video palette.
 */
export function sampleBackdropColorsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array | Buffer,
  width: number,
  height: number
): {
  backdropColor: string;
  backdropAccentColor: string;
  backdropSecondaryColor: string;
  hasAccentCluster: boolean;
} {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  let borderR = 0, borderG = 0, borderB = 0, borderN = 0;

  const stepX = Math.max(1, Math.floor(safeW / 60));
  const stepY = Math.max(1, Math.floor(safeH / 60));
  const bandX = Math.max(2, Math.floor(safeW * 0.06));
  const bandY = Math.max(2, Math.floor(safeH * 0.06));

  // Quantize non-neutral chromatic pixels into hue/color clusters to surface the true
  // most-saturated accent cluster (e.g. yellow CTA / badges / prices on navy background).
  const buckets = new Map<
    string,
    { r: number; g: number; b: number; count: number; hsvSatSum: number; hueBucket: number }
  >();

  for (let y = 0; y < safeH; y += stepY) {
    for (let x = 0; x < safeW; x += stepX) {
      const idx = (y * safeW + x) * 4;
      const a = rgba[idx + 3] ?? 255;
      if (a < 200) continue;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;

      const onBorder = x < bandX || x >= safeW - bandX || y < bandY || y >= safeH - bandY;
      if (onBorder) {
        borderR += r;
        borderG += g;
        borderB += b;
        borderN++;
      }

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const hsvSat = maxC > 0 ? sat / maxC : 0;
      const lum = (maxC + minC) / 2;
      // Exclude near-black, near-white, and dull/neutral grays so saturated brand accents win
      if (sat < 45 || hsvSat < 0.25 || lum < 30 || lum > 240) continue;

      const qr = Math.round(r / 32) * 32;
      const qg = Math.round(g / 32) * 32;
      const qb = Math.round(b / 32) * 32;
      let hue = 0;
      if (maxC === r) hue = ((g - b) / sat + (g < b ? 6 : 0)) * 60;
      else if (maxC === g) hue = ((b - r) / sat + 2) * 60;
      else hue = ((r - g) / sat + 4) * 60;
      const hueBucket = Math.floor(hue / 30);

      const key = `${qr}_${qg}_${qb}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.r += r;
        existing.g += g;
        existing.b += b;
        existing.count += 1;
        existing.hsvSatSum += hsvSat;
      } else {
        buckets.set(key, { r, g, b, count: 1, hsvSatSum: hsvSat, hueBucket });
      }
    }
  }

  const backdropColor =
    borderN > 0 ? rgbToHex(borderR / borderN, borderG / borderN, borderB / borderN) : '#0A1228';

  // Weight clusters by sqrt(count) * saturation^2.2 so crisp, vibrant brand accents (like yellow
  // buttons/badges) beat large low-saturation tints while still ignoring single-pixel noise.
  const ranked = Array.from(buckets.values())
    .filter((bk) => bk.count >= 2)
    .sort((a, b) => {
      const avgSatA = a.hsvSatSum / Math.max(1, a.count);
      const avgSatB = b.hsvSatSum / Math.max(1, b.count);
      const scoreA = Math.sqrt(a.count) * Math.pow(avgSatA, 2.2);
      const scoreB = Math.sqrt(b.count) * Math.pow(avgSatB, 2.2);
      return scoreB - scoreA;
    });

  const fallbackRank = ranked.length > 0 ? ranked : Array.from(buckets.values());
  const primaryBucket = fallbackRank[0];
  const secondaryBucket = fallbackRank.find(
    (b) =>
      primaryBucket &&
      Math.min(
        Math.abs(b.hueBucket - primaryBucket.hueBucket),
        12 - Math.abs(b.hueBucket - primaryBucket.hueBucket)
      ) >= 2
  );

  const hasAccentCluster = Boolean(primaryBucket);
  const backdropAccentColor = primaryBucket
    ? rgbToHex(
        primaryBucket.r / primaryBucket.count,
        primaryBucket.g / primaryBucket.count,
        primaryBucket.b / primaryBucket.count
      )
    : '#F5B800';
  const backdropSecondaryColor = secondaryBucket
    ? rgbToHex(
        secondaryBucket.r / secondaryBucket.count,
        secondaryBucket.g / secondaryBucket.count,
        secondaryBucket.b / secondaryBucket.count
      )
    : backdropAccentColor;

  return { backdropColor, backdropAccentColor, backdropSecondaryColor, hasAccentCluster };
}

/**
 * Deterministic contrast-block UI region detector from raw RGBA pixels.
 * Locates distinct bright/saturated foreground UI panels and text/chart rows so
 * crops can snap cleanly around real elements without paid API calls.
 */
export function detectUiRegionsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array | Buffer,
  width: number,
  height: number
): { regions: DetectedRegionBounds[]; suggestedFocusRegion: MediaCropRect } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const bg = sampleBackdropColorsFromRgba(rgba, safeW, safeH);
  const bgR = parseInt(bg.backdropColor.slice(1, 3), 16);
  const bgG = parseInt(bg.backdropColor.slice(3, 5), 16);
  const bgB = parseInt(bg.backdropColor.slice(5, 7), 16);

  const cols = 24;
  const rows = 16;
  const activeGrid: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor((gx / cols) * safeW);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) / cols) * safeW));
      const y0 = Math.floor((gy / rows) * safeH);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) / rows) * safeH));
      let highContrast = 0;
      let total = 0;
      const sx = Math.max(1, Math.floor((x1 - x0) / 8));
      const sy = Math.max(1, Math.floor((y1 - y0) / 8));
      for (let y = y0; y < y1; y += sy) {
        for (let x = x0; x < x1; x += sx) {
          const i = (y * safeW + x) * 4;
          const dr = Math.abs((rgba[i] ?? 0) - bgR);
          const dg = Math.abs((rgba[i + 1] ?? 0) - bgG);
          const db = Math.abs((rgba[i + 2] ?? 0) - bgB);
          if (dr + dg + db > 55) highContrast++;
          total++;
        }
      }
      activeGrid[gy][gx] = total > 0 && highContrast / total >= 0.012;
    }
  }

  // Flood-fill connected active cells into clean UI region bounding boxes
  const visited: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  const regions: DetectedRegionBounds[] = [];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (!activeGrid[gy][gx] || visited[gy][gx]) continue;
      const queue: Array<[number, number]> = [[gx, gy]];
      visited[gy][gx] = true;
      let minC = gx, maxC = gx, minR = gy, maxR = gy, cells = 0;

      while (queue.length > 0) {
        const [cx, cy] = queue.shift()!;
        cells++;
        if (cx < minC) minC = cx;
        if (cx > maxC) maxC = cx;
        if (cy < minR) minR = cy;
        if (cy > maxR) maxR = cy;

        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && activeGrid[ny][nx] && !visited[ny][nx]) {
            visited[ny][nx] = true;
            queue.push([nx, ny]);
          }
        }
      }

      if (cells >= 2) {
        const x = Number(((minC / cols) * 100).toFixed(2));
        const y = Number(((minR / rows) * 100).toFixed(2));
        const boxW = Number((((maxC - minC + 1) / cols) * 100).toFixed(2));
        const boxH = Number((((maxR - minR + 1) / rows) * 100).toFixed(2));
        regions.push({
          label: `UI Panel ${regions.length + 1}`,
          kind: 'ui_panel',
          x,
          y,
          width: boxW,
          height: boxH,
        });
      }
    }
  }

  regions.sort((a, b) => b.width * b.height - a.width * a.height);
  const top = regions[0];
  const suggestedFocusRegion: MediaCropRect = top
    ? { x: top.x, y: top.y, width: top.width, height: top.height }
    : { x: 8, y: 10, width: 84, height: 76 };

  return { regions: regions.slice(0, 6), suggestedFocusRegion };
}

/**
 * Detects whether a wide screenshot contains two distinct side-by-side UI columns
 * (e.g. controls column on left + live preview column on right) separated by a vertical gutter.
 */
export function detectTwoColumnLayoutFromRgba(
  rgba: Uint8ClampedArray | Uint8Array | Buffer,
  width: number,
  height: number
): boolean {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  if (safeW / safeH < 1.35) return false;

  const bg = sampleBackdropColorsFromRgba(rgba, safeW, safeH);
  const bgR = parseInt(bg.backdropColor.slice(1, 3), 16);
  const bgG = parseInt(bg.backdropColor.slice(3, 5), 16);
  const bgB = parseInt(bg.backdropColor.slice(5, 7), 16);

  const yStart = Math.floor(safeH * 0.18);
  const yEnd = Math.floor(safeH * 0.78);

  // Sweep vertical seams across 42%..64% to detect a low-density gutter separating distinct left & right UI columns
  const cols = 96;
  const colActive = Array(cols).fill(0);
  const colTotal = Array(cols).fill(0);
  const stepX = Math.max(1, Math.floor(safeW / 288));
  const stepY = Math.max(1, Math.floor((yEnd - yStart) / 48));
  for (let y = yStart; y < yEnd; y += stepY) {
    for (let x = 0; x < safeW; x += stepX) {
      const idx = (y * safeW + x) * 4;
      const dr = Math.abs((rgba[idx] ?? 0) - bgR);
      const dg = Math.abs((rgba[idx + 1] ?? 0) - bgG);
      const db = Math.abs((rgba[idx + 2] ?? 0) - bgB);
      const active = dr + dg + db > 35 ? 1 : 0;
      const cIdx = Math.min(cols - 1, Math.floor((x / safeW) * cols));
      colActive[cIdx] += active;
      colTotal[cIdx]++;
    }
  }

  const colDens = colActive.map((a, idx) => a / Math.max(1, colTotal[idx]));
  for (let g = 40; g <= 62; g++) {
    const gutterDens = colDens[g];
    if (gutterDens > 0.022) continue;
    let leftPeak = 0;
    let rightPeak = 0;
    let leftMeanSum = 0;
    let rightMeanSum = 0;
    let leftCount = 0;
    let rightCount = 0;
    for (let c = 12; c <= g - 2; c++) {
      leftPeak = Math.max(leftPeak, colDens[c]);
      leftMeanSum += colDens[c];
      leftCount++;
    }
    for (let c = g + 2; c <= 86; c++) {
      rightPeak = Math.max(rightPeak, colDens[c]);
      rightMeanSum += colDens[c];
      rightCount++;
    }
    const leftMean = leftMeanSum / Math.max(1, leftCount);
    const rightMean = rightMeanSum / Math.max(1, rightCount);
    if (
      leftMean >= 0.008 &&
      rightMean >= 0.008 &&
      leftPeak >= Math.max(0.03, gutterDens * 2.2) &&
      rightPeak >= Math.max(0.03, gutterDens * 2.2)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts horizontal text-line pixel bands from RGBA pixels using luminance contrast
 * against the frame border color so the pre-export readability floor can measure
 * actual rendered screenshot text height cleanly offline.
 */
export function detectTextBandsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array | Buffer,
  width: number,
  height: number
): DetectedTextBand[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const bg = sampleBackdropColorsFromRgba(rgba, safeW, safeH);
  const bgLum =
    (parseInt(bg.backdropColor.slice(1, 3), 16) +
      parseInt(bg.backdropColor.slice(3, 5), 16) +
      parseInt(bg.backdropColor.slice(5, 7), 16)) /
    3;

  const rowMetrics: Array<{ y: number; n: number; minX: number; maxX: number }> = [];
  for (let y = 0; y < safeH; y++) {
    let n = 0;
    let minX = safeW;
    let maxX = 0;
    for (let x = 0; x < safeW; x++) {
      const idx = (y * safeW + x) * 4;
      const lum = ((rgba[idx] ?? 0) + (rgba[idx + 1] ?? 0) + (rgba[idx + 2] ?? 0)) / 3;
      const maxC = Math.max(rgba[idx] ?? 0, rgba[idx + 1] ?? 0, rgba[idx + 2] ?? 0);
      const minC = Math.min(rgba[idx] ?? 0, rgba[idx + 1] ?? 0, rgba[idx + 2] ?? 0);
      // Capture crisp light text or high-contrast dark text relative to backdrop
      if (Math.abs(lum - bgLum) > 78 || (maxC - minC > 75 && Math.abs(lum - bgLum) > 45)) {
        n++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    rowMetrics.push({ y, n, minX, maxX });
  }

  const rawBands: Array<{ y0: number; y1: number; minX: number; maxX: number }> = [];
  let cur: { y0: number; y1: number; minX: number; maxX: number } | null = null;
  const minRowPx = Math.max(4, Math.floor(safeW * 0.005));

  for (const rm of rowMetrics) {
    if (rm.n >= minRowPx) {
      if (!cur) {
        cur = { y0: rm.y, y1: rm.y, minX: rm.minX, maxX: rm.maxX };
      } else if (rm.y - cur.y1 <= 4) {
        cur.y1 = rm.y;
        cur.minX = Math.min(cur.minX, rm.minX);
        cur.maxX = Math.max(cur.maxX, rm.maxX);
      } else {
        rawBands.push(cur);
        cur = { y0: rm.y, y1: rm.y, minX: rm.minX, maxX: rm.maxX };
      }
    } else if (cur && rm.y - cur.y1 > 4) {
      rawBands.push(cur);
      cur = null;
    }
  }
  if (cur) rawBands.push(cur);

  return rawBands
    .map((b) => {
      const h = b.y1 - b.y0 + 1;
      const w = b.maxX - b.minX + 1;
      return {
        x: Number(((b.minX / safeW) * 100).toFixed(2)),
        y: Number(((b.y0 / safeH) * 100).toFixed(2)),
        width: Number(((w / safeW) * 100).toFixed(2)),
        height: Number(((h / safeH) * 100).toFixed(2)),
        srcPixelHeight: h,
        srcPixelWidth: w,
      };
    })
    .filter((b) => b.srcPixelHeight >= 6 && b.srcPixelHeight <= safeH * 0.16 && b.width >= 3 && b.width <= 86);
}

/**
 * Computes a compact locale-invariant structural visual fingerprint so localized captures
 * of the exact same page (e.g., EN + AR) deduplicate deterministically offline.
 */
export function computeStructuralFingerprint(
  rgba: Uint8ClampedArray | Uint8Array | Buffer,
  width: number,
  height: number
): StructuralShotFingerprint {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const bg = sampleBackdropColorsFromRgba(rgba, safeW, safeH);
  const bgR = parseInt(bg.backdropColor.slice(1, 3), 16);
  const bgG = parseInt(bg.backdropColor.slice(3, 5), 16);
  const bgB = parseInt(bg.backdropColor.slice(5, 7), 16);

  const gCols = 16;
  const gRows = 10;
  const gridLum: number[] = [];
  for (let gy = 0; gy < gRows; gy++) {
    for (let gx = 0; gx < gCols; gx++) {
      const x = Math.min(safeW - 1, Math.floor(((gx + 0.5) / gCols) * safeW));
      const y = Math.min(safeH - 1, Math.floor(((gy + 0.5) / gRows) * safeH));
      const idx = (y * safeW + x) * 4;
      const lum = ((rgba[idx] ?? 0) + (rgba[idx + 1] ?? 0) + (rgba[idx + 2] ?? 0)) / (3 * 255);
      gridLum.push(Number(lum.toFixed(3)));
    }
  }

  const strips = 24;
  const bandProfile: number[] = [];
  for (let s = 0; s < strips; s++) {
    const y0 = Math.floor((s / strips) * safeH);
    const y1 = Math.max(y0 + 1, Math.floor(((s + 1) / strips) * safeH));
    let sumLum = 0;
    let sumSat = 0;
    let active = 0;
    let n = 0;
    const stepX = Math.max(1, Math.floor(safeW / 40));
    for (let y = y0; y < y1; y += Math.max(1, Math.floor((y1 - y0) / 3))) {
      for (let x = 0; x < safeW; x += stepX) {
        const idx = (y * safeW + x) * 4;
        const r = rgba[idx] ?? 0;
        const g = rgba[idx + 1] ?? 0;
        const b = rgba[idx + 2] ?? 0;
        sumLum += (r + g + b) / (3 * 255);
        sumSat += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
        if (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) > 50) {
          active++;
        }
        n++;
      }
    }
    const denom = Math.max(1, n);
    bandProfile.push(
      Number((sumLum / denom).toFixed(3)),
      Number((sumSat / denom).toFixed(3)),
      Number((active / denom).toFixed(3))
    );
  }

  return {
    gridLum,
    bandProfile,
    aspectRatio: Number((safeW / safeH).toFixed(4)),
    backdropColor: bg.backdropColor,
  };
}

/**
 * Returns 0..1 similarity score comparing structural band layout, spatial luminance, and colors.
 */
export function computeFingerprintSimilarity(
  a?: StructuralShotFingerprint | null,
  b?: StructuralShotFingerprint | null
): number {
  if (!a || !b) return 0;
  if (Math.abs(a.aspectRatio - b.aspectRatio) > 0.15) return 0;

  let bandDiff = 0;
  const bandLen = Math.min(a.bandProfile.length, b.bandProfile.length);
  for (let i = 0; i < bandLen; i++) {
    bandDiff += Math.abs(a.bandProfile[i] - b.bandProfile[i]);
  }
  const bandSim = bandLen > 0 ? Math.max(0, 1 - (bandDiff / bandLen) * 3.0) : 0;

  let gridDiff = 0;
  let gridDiffMirror = 0;
  const gridLen = Math.min(a.gridLum.length, b.gridLum.length);
  const gCols = 16;
  for (let i = 0; i < gridLen; i++) {
    gridDiff += Math.abs(a.gridLum[i] - b.gridLum[i]);
    const row = Math.floor(i / gCols);
    const col = i % gCols;
    const mirrorIdx = row * gCols + (gCols - 1 - col);
    gridDiffMirror += Math.abs(a.gridLum[i] - (b.gridLum[mirrorIdx] ?? b.gridLum[i]));
  }
  const effectiveGridDiff = Math.min(gridDiff, gridDiffMirror);
  const gridSim = gridLen > 0 ? Math.max(0, 1 - (effectiveGridDiff / gridLen) * 2.4) : 0;

  const r1 = parseInt(a.backdropColor.slice(1, 3), 16) || 0;
  const g1 = parseInt(a.backdropColor.slice(3, 5), 16) || 0;
  const b1 = parseInt(a.backdropColor.slice(5, 7), 16) || 0;
  const r2 = parseInt(b.backdropColor.slice(1, 3), 16) || 0;
  const g2 = parseInt(b.backdropColor.slice(3, 5), 16) || 0;
  const b2 = parseInt(b.backdropColor.slice(5, 7), 16) || 0;
  const bgDist = (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2)) / (3 * 255);
  const bgSim = Math.max(0, 1 - bgDist * 2.5);

  return Number((bandSim * 0.65 + gridSim * 0.22 + bgSim * 0.13).toFixed(3));
}
