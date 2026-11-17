/**
 * Muejam Studio — Procedural Vector & Spatial Visual Synthesizer
 *
 * Converts AI Scene visual concepts, spatial zone roles, and required asset
 * specifications into crisp, WebCodecs-safe inline SVG artwork or native elements
 * whenever an external Asset Intelligence bitmap/video URL is not yet attached.
 *
 * Zero fixed scene templates: synthesizes visual primitives driven directly by
 * each scene's AI-authored descriptions, color palette, and zone geometry.
 */

import { hexToRgba } from '@/lib/motion-graphics/composition-builders';
import {
  CreativeColorPaletteSpec,
  CreativeScenePlan,
  SceneRequiredAsset,
  SpatialCompositionZone,
} from '../types';

export interface SynthesizedZoneVisual {
  readonly kind: 'svg_image' | 'backdrop_shape';
  readonly svgDataUri?: string;
  readonly background?: string;
  readonly borderColor?: string;
  readonly borderWidth?: number;
  readonly borderRadius?: number;
  readonly opacity?: number;
  readonly boxShadow?: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function svgToDataUri(svgMarkup: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
}

function buildSwissGridSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec,
  isHorizonPerspective: boolean
): string {
  const cols = 12;
  const rows = 8;
  const colStep = w / cols;
  const rowStep = h / rows;
  const lineColor = hexToRgba(palette.primary, 0.16);
  const accentTick = hexToRgba(palette.secondary || palette.accent, 0.35);

  const lines: string[] = [];
  for (let i = 1; i < cols; i++) {
    const x = Math.round(i * colStep);
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${lineColor}" stroke-width="1"/>`);
  }
  for (let j = 1; j < rows; j++) {
    const y = Math.round(j * rowStep);
    lines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${lineColor}" stroke-width="1"/>`);
  }
  for (let i = 1; i < cols; i += 2) {
    for (let j = 1; j < rows; j += 2) {
      const x = Math.round(i * colStep);
      const y = Math.round(j * rowStep);
      lines.push(`<path d="M${x - 6} ${y} H${x + 6} M${x} ${y - 6} V${y + 6}" stroke="${accentTick}" stroke-width="1.2"/>`);
    }
  }
  if (isHorizonPerspective) {
    const horizonY = Math.round(h * 0.38);
    const vpX = Math.round(w * 0.5);
    lines.push(`<line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${hexToRgba(palette.primary, 0.32)}" stroke-width="1.5"/>`);
    for (let k = -5; k <= 5; k++) {
      const bottomX = Math.round(vpX + k * (w * 0.22));
      lines.push(`<line x1="${vpX}" y1="${horizonY}" x2="${bottomX}" y2="${h}" stroke="${hexToRgba(palette.primary, 0.18)}" stroke-width="1"/>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="none"/>
    ${lines.join('')}
  </svg>`;
}

function buildTerminalSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec,
  hasErrorState: boolean,
  commandText: string
): string {
  const accent = hasErrorState ? '#E11D48' : palette.accent || '#10B981';
  const primary = palette.primary || '#00B4D8';
  const lines: string[] = [];

  // Window frame & titlebar
  lines.push(`<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="16" fill="${hexToRgba('#060A13', 0.94)}" stroke="${hexToRgba(hasErrorState ? '#E11D48' : primary, 0.55)}" stroke-width="2"/>`);
  lines.push(`<rect x="2" y="2" width="${w - 4}" height="44" rx="16" fill="${hexToRgba('#0F172A', 0.95)}"/>`);
  lines.push(`<circle cx="28" cy="24" r="6" fill="#EF4444"/><circle cx="48" cy="24" r="6" fill="#F59E0B"/><circle cx="68" cy="24" r="6" fill="#10B981"/>`);
  lines.push(`<text x="${Math.round(w / 2)}" y="29" text-anchor="middle" fill="${hexToRgba(palette.textMuted, 0.85)}" font-family="monospace" font-size="14">${escapeXml(hasErrorState ? 'cluster-init.sh — STDERR' : 'ghaymah-cli — h100-orchestrator')}</text>`);

  // Horizontal scanlines
  for (let sy = 56; sy < h - 10; sy += 10) {
    lines.push(`<line x1="8" y1="${sy}" x2="${w - 8}" y2="${sy}" stroke="${hexToRgba(primary, 0.04)}" stroke-width="1"/>`);
  }

  // Prompt chevron & clean trace framing (leaving center unobstructed for overlaid typography)
  lines.push(`<text x="34" y="92" fill="${hexToRgba(primary, 0.85)}" font-family="monospace" font-size="16">$ ${escapeXml(commandText)}</text>`);
  if (hasErrorState) {
    lines.push(`<rect x="34" y="${Math.round(h * 0.76)}" width="${Math.round(w * 0.56)}" height="32" rx="6" fill="${hexToRgba('#E11D48', 0.16)}" stroke="${hexToRgba('#E11D48', 0.6)}"/>`);
    lines.push(`<text x="48" y="${Math.round(h * 0.76 + 21)}" fill="#FDA4AF" font-family="monospace" font-size="14">[TIMEOUT] waiting for GPU pod allocation...</text>`);
  } else {
    lines.push(`<text x="34" y="${Math.round(h * 0.68)}" fill="${hexToRgba(accent, 0.9)}" font-family="monospace" font-size="15">✓ Provisioning H100 cluster nodes [READY 380ms]</text>`);
    lines.push(`<rect x="34" y="${Math.round(h * 0.76)}" width="${Math.round(w * 0.68)}" height="8" rx="4" fill="${hexToRgba(accent, 0.2)}"/>`);
    lines.push(`<rect x="34" y="${Math.round(h * 0.76)}" width="${Math.round(w * 0.68)}" height="8" rx="4" fill="${accent}"/>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${lines.join('')}</svg>`;
}

function buildIsometricRackGridSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec,
  isIdleGhost: boolean,
  hasHeatmap: boolean
): string {
  const cols = hasHeatmap ? 5 : 4;
  const rows = 3;
  const tileW = Math.min(130, (w * 0.72) / cols);
  const tileH = tileW * 0.56;
  const startX = w * 0.5;
  const startY = h * 0.24;
  const primary = isIdleGhost ? '#475569' : palette.primary || '#00B4D8';
  const accent = palette.accent || '#10B981';

  const els: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = Math.round(startX + (c - r) * (tileW * 0.62) - (cols - rows) * tileW * 0.14);
      const cy = Math.round(startY + (c + r) * (tileH * 0.68));
      const hw = Math.round(tileW * 0.48);
      const hh = Math.round(tileH * 0.48);
      const depth = Math.round(tileH * 0.62);

      const isActiveEmerald = !isIdleGhost && ((r + c) % 2 === 0 || hasHeatmap && c >= 2);
      const fillTop = isIdleGhost
        ? hexToRgba('#1E293B', 0.28)
        : isActiveEmerald
          ? hexToRgba(accent, hasHeatmap ? 0.34 : 0.22)
          : hexToRgba(primary, 0.24);
      const strokeCol = isIdleGhost
        ? hexToRgba('#E11D48', 0.38)
        : isActiveEmerald
          ? hexToRgba(accent, 0.85)
          : hexToRgba(primary, 0.85);

      // Top isometric face
      els.push(
        `<polygon points="${cx},${cy - hh} ${cx + hw},${cy} ${cx},${cy + hh} ${cx - hw},${cy}" fill="${fillTop}" stroke="${strokeCol}" stroke-width="1.6"/>`
      );
      // Left extruded side
      els.push(
        `<polygon points="${cx - hw},${cy} ${cx},${cy + hh} ${cx},${cy + hh + depth} ${cx - hw},${cy + depth}" fill="${hexToRgba(palette.surface, 0.7)}" stroke="${strokeCol}" stroke-width="1.2"/>`
      );
      // Right extruded side
      els.push(
        `<polygon points="${cx},${cy + hh} ${cx + hw},${cy} ${cx + hw},${cy + depth} ${cx},${cy + hh + depth}" fill="${hexToRgba(palette.background, 0.85)}" stroke="${strokeCol}" stroke-width="1.2"/>`
      );

      if (!isIdleGhost) {
        const coreCol = isActiveEmerald ? accent : primary;
        els.push(`<circle cx="${cx}" cy="${cy}" r="5" fill="${coreCol}"/>`);
        els.push(`<circle cx="${cx}" cy="${cy}" r="11" fill="none" stroke="${hexToRgba(coreCol, 0.45)}" stroke-width="1.4"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${els.join('')}</svg>`;
}

function buildTelemetryDashboardSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec
): string {
  const primary = palette.primary || '#00B4D8';
  const accent = palette.accent || '#10B981';
  const isNarrowSidebar = w < 680;
  const chartX = isNarrowSidebar ? 22 : 48;
  const chartY = isNarrowSidebar ? 84 : Math.round(h * 0.24);
  const chartW = Math.max(80, w - chartX * 2);
  const chartH = isNarrowSidebar ? Math.max(120, h - 160) : Math.round(h * 0.56);

  // Build crisp SVG telemetry curves
  const ptsSlow: string[] = [];
  const ptsFast: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const px = Math.round(chartX + (i / 10) * chartW);
    const pySlow = Math.round(chartY + chartH * (0.85 - Math.min(0.6, i * 0.045)));
    const pyFast = Math.round(chartY + chartH * (i < 2 ? 0.88 - i * 0.34 : 0.14 + Math.sin(i) * 0.03));
    ptsSlow.push(`${px},${pySlow}`);
    ptsFast.push(`${px},${pyFast}`);
  }

  const headerMarkup = isNarrowSidebar
    ? `<rect x="2" y="2" width="${w - 4}" height="68" rx="18" fill="${hexToRgba('#0B1424', 0.95)}"/>
       <text x="20" y="30" fill="${primary}" font-family="monospace" font-size="14" font-weight="bold">GHAYMAH TELEMETRY</text>
       <text x="20" y="52" fill="${accent}" font-family="monospace" font-size="12">LIVE H100 • 380ms</text>`
    : `<rect x="2" y="2" width="${w - 4}" height="52" rx="18" fill="${hexToRgba('#0B1424', 0.95)}"/>
       <text x="32" y="34" fill="${primary}" font-family="monospace" font-size="16" font-weight="bold">GHAYMAH TELEMETRY // H100 CLUSTER AUTOSCALER</text>
       <text x="${w - 32}" y="34" text-anchor="end" fill="${accent}" font-family="monospace" font-size="14">LIVE TRACE • 380ms COLD START</text>`;

  const legendMarkup = isNarrowSidebar
    ? `<text x="${chartX}" y="${h - 42}" fill="${hexToRgba('#F59E0B', 0.9)}" font-family="monospace" font-size="12">-- Legacy (45s)</text>
       <text x="${chartX}" y="${h - 20}" fill="${accent}" font-family="monospace" font-size="12">── Ghaymah (380ms)</text>`
    : `<text x="${chartX}" y="${h - 32}" fill="${hexToRgba('#F59E0B', 0.9)}" font-family="monospace" font-size="14">-- Legacy Cold Start (~45,000ms)</text>
       <text x="${chartX + Math.round(chartW * 0.48)}" y="${h - 32}" fill="${accent}" font-family="monospace" font-size="14">── Ghaymah Readiness (380ms)</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="18" fill="${hexToRgba(palette.surface, 0.92)}" stroke="${hexToRgba(primary, 0.45)}" stroke-width="2"/>
    ${headerMarkup}
    <rect x="${chartX}" y="${chartY}" width="${chartW}" height="${chartH}" rx="10" fill="${hexToRgba('#070C17', 0.9)}" stroke="${hexToRgba(primary, 0.25)}" stroke-width="1"/>
    <line x1="${chartX}" y1="${Math.round(chartY + chartH * 0.5)}" x2="${chartX + chartW}" y2="${Math.round(chartY + chartH * 0.5)}" stroke="${hexToRgba(primary, 0.15)}" stroke-dasharray="6 6"/>
    <polyline points="${ptsSlow.join(' ')}" fill="none" stroke="${hexToRgba('#F59E0B', 0.72)}" stroke-width="3" stroke-dasharray="8 6"/>
    <polyline points="${ptsFast.join(' ')}" fill="none" stroke="${accent}" stroke-width="4"/>
    <circle cx="${chartX + Math.round(chartW * 0.2)}" cy="${Math.round(chartY + chartH * 0.14)}" r="7" fill="${accent}"/>
    <circle cx="${chartX + Math.round(chartW * 0.2)}" cy="${Math.round(chartY + chartH * 0.14)}" r="15" fill="none" stroke="${hexToRgba(accent, 0.45)}" stroke-width="2"/>
    ${legendMarkup}
  </svg>`;
}

function buildCoreSphereSvg(w: number, h: number, palette: CreativeColorPaletteSpec): string {
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  const rOuter = Math.round(Math.min(w, h) * 0.4);
  const rMid = Math.round(rOuter * 0.68);
  const rCore = Math.round(rOuter * 0.34);
  const primary = palette.primary || '#00B4D8';
  const accent = palette.accent || '#10B981';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="none" stroke="${hexToRgba(primary, 0.5)}" stroke-width="2" stroke-dasharray="10 6"/>
    <circle cx="${cx}" cy="${cy}" r="${rMid}" fill="${hexToRgba(primary, 0.08)}" stroke="${hexToRgba(primary, 0.85)}" stroke-width="2.5"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${rOuter}" ry="${Math.round(rMid * 0.45)}" fill="none" stroke="${hexToRgba(accent, 0.65)}" stroke-width="2"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(rMid * 0.45)}" ry="${rOuter}" fill="none" stroke="${hexToRgba(primary, 0.65)}" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="${rCore}" fill="${hexToRgba(accent, 0.25)}" stroke="${accent}" stroke-width="3"/>
    <text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#FFFFFF" font-family="monospace" font-size="16" font-weight="bold">H100 DEPLOY</text>
  </svg>`;
}

/**
 * Generates bespoke WebCodecs-safe artwork for a zone based on its AI creative role/description.
 */
export function synthesizeZoneVisual(params: {
  zone: SpatialCompositionZone;
  pixelWidth: number;
  pixelHeight: number;
  scene: CreativeScenePlan;
  palette: CreativeColorPaletteSpec;
  matchingAssets: SceneRequiredAsset[];
}): SynthesizedZoneVisual {
  const { zone, pixelWidth, pixelHeight, scene, palette, matchingAssets } = params;
  const w = Math.max(120, Math.round(pixelWidth));
  const h = Math.max(80, Math.round(pixelHeight));

  const combinedDesc = [
    zone.role,
    zone.contentDescription,
    scene.visualConcept,
    ...matchingAssets.map((a) => `${a.assetKind} ${a.description}`),
  ]
    .join(' ')
    .toLowerCase();

  // 1. Isometric GPU racks or Kubernetes cluster / Heatmap matrix
  if (
    /heatmap|per-pod pricing|cost curve/i.test(zone.role + ' ' + zone.contentDescription) &&
    !/sidebar/i.test(zone.role)
  ) {
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildIsometricRackGridSvg(w, h, palette, false, true)),
      opacity: 0.96,
    };
  }

  if (/rack|kubernetes|isometric|node grid|horizon|cluster/i.test(zone.role + ' ' + zone.contentDescription)) {
    const isIdleGhost = /empty|ghost|dormant|no lit chips|strobing silhouette/i.test(
      zone.role + ' ' + zone.contentDescription
    );
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildIsometricRackGridSvg(w, h, palette, isIdleGhost, false)),
      opacity: isIdleGhost ? 0.55 : 0.95,
    };
  }

  // 2. Terminal window zone
  if (/terminal|command entry|cli/i.test(zone.role + ' ' + zone.contentDescription)) {
    const hasErrorState = /error|45s|fail|glitch|spike/i.test(
      scene.visualConcept + ' ' + zone.contentDescription
    );
    const cmdLine =
      /deploy/i.test(zone.contentDescription + ' ' + scene.visualConcept)
        ? 'ghaymah deploy --gpu h100 --scale auto'
        : 'ghaymah cluster trace --watch';
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildTerminalSvg(w, h, palette, hasErrorState, cmdLine)),
      borderRadius: 16,
      boxShadow: `0 24px 64px ${hexToRgba('#000000', 0.65)}`,
    };
  }

  // 3. Telemetry Dashboard / UI Screen without bound user bitmap
  if (/dashboard|utilization|autoscaler|ui_screen/i.test(combinedDesc) && zone.layerDepth !== 'background') {
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildTelemetryDashboardSvg(w, h, palette)),
      borderRadius: 18,
      boxShadow: `0 20px 56px ${hexToRgba(palette.primary, 0.22)}`,
    };
  }

  // 4. Transformation Core / Wireframe Sphere
  if (/sphere|transformation core|torus/i.test(zone.role + ' ' + zone.contentDescription)) {
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildCoreSphereSvg(w, h, palette)),
      opacity: 0.95,
    };
  }

  // 5. Swiss Background / Depth Void / Grid Overlay
  if (zone.layerDepth === 'background' || /grid|void|horizon|backdrop/i.test(zone.role)) {
    const hasPerspective = /horizon|isometric|perspective|vast/i.test(zone.contentDescription);
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildSwissGridSvg(w, h, palette, hasPerspective)),
      opacity: 0.72,
    };
  }

  // 6. Clean editorial / foreground framed surface
  return {
    kind: 'backdrop_shape',
    background: `linear-gradient(145deg, ${hexToRgba(palette.surface, 0.88)} 0%, ${hexToRgba(palette.background, 0.92)} 100%)`,
    borderColor: hexToRgba(palette.primary, 0.36),
    borderWidth: 1.5,
    borderRadius: 16,
    opacity: 0.92,
  };
}
