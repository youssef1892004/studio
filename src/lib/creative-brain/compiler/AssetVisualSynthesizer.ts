/**
 * Muejam Studio — Clean Brand-Agnostic Visual & Spatial Substrate Synthesizer
 *
 * Replaces legacy hardcoded wireframe/terminal/dashboard SVG fallbacks with refined,
 * minimal vector accents purely driven by plan color tokens and scene callouts.
 * Real visual imagery comes from user uploads, FLUX.2 art-directed plates, or audited stock.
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

/**
 * Generates subtle atmospheric radial light accents matching scene palette
 * (never hardcodes grid cubes, fake monitors, or unrelated dashboard chrome).
 */
function buildMinimalAtmosphereSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec,
  seedIndex: number
): string {
  const primary = palette.primary || '#00B4D8';
  const accent = palette.accent || '#10B981';
  const cx1 = seedIndex % 2 === 0 ? Math.round(w * 0.72) : Math.round(w * 0.28);
  const cy1 = Math.round(h * 0.35);
  const r = Math.round(Math.max(w, h) * 0.45);
  const idGrad = `ambGrad_${seedIndex}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <radialGradient id="${idGrad}" cx="${cx1}" cy="${cy1}" r="${r}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="${escapeXml(primary)}" stop-opacity="0.22"/>
        <stop offset="55%" stop-color="${escapeXml(accent)}" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="${escapeXml(palette.background || '#060A13')}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#${idGrad})"/>
  </svg>`;
}

/**
 * Synthesizes subtle non-intrusive visual framing or ambient light accents
 * when a spatial zone has no external image/video bound.
 */
export function synthesizeZoneVisual(params: {
  zone: SpatialCompositionZone;
  pixelWidth: number;
  pixelHeight: number;
  scene: CreativeScenePlan;
  palette: CreativeColorPaletteSpec;
  matchingAssets: SceneRequiredAsset[];
}): SynthesizedZoneVisual {
  const { zone, pixelWidth, pixelHeight, scene, palette } = params;
  const w = Math.max(120, Math.round(pixelWidth));
  const h = Math.max(80, Math.round(pixelHeight));

  if (zone.layerDepth === 'background' || /backdrop|ambient|atmosphere|horizon|void/i.test(zone.role)) {
    return {
      kind: 'svg_image',
      svgDataUri: svgToDataUri(buildMinimalAtmosphereSvg(w, h, palette, scene.sceneNumber)),
      opacity: 0.35,
    };
  }

  return {
    kind: 'backdrop_shape',
    background: `linear-gradient(145deg, ${hexToRgba(palette.surface, 0.32)} 0%, ${hexToRgba(palette.background, 0.14)} 100%)`,
    borderColor: hexToRgba(palette.primary, 0.18),
    borderWidth: 1,
    borderRadius: 16,
    opacity: 0.45,
  };
}
