/**
 * Centralized Design System Tokens & Constraints for Muejam AI Planners
 * Ensures all AI-generated layouts, typography, colors, and animations
 * strictly comply with Muejam Studio design specifications.
 */

export interface DesignSafeZone {
  topMarginPercent: number;     // e.g. 10% from top
  bottomMarginPercent: number;  // e.g. 20% reserved for subtitles / controls
  leftMarginPercent: number;    // e.g. 8% from left (RTL/LTR safe)
  rightMarginPercent: number;   // e.g. 8% from right
  subtitleClearancePercent: number; // minimum distance from bottom subtitle area
}

export const DESIGN_SAFE_ZONES: Record<'landscape' | 'portrait' | 'square', DesignSafeZone> = {
  landscape: {
    topMarginPercent: 10,
    bottomMarginPercent: 22,
    leftMarginPercent: 8,
    rightMarginPercent: 8,
    subtitleClearancePercent: 25,
  },
  portrait: {
    topMarginPercent: 14,
    bottomMarginPercent: 28,
    leftMarginPercent: 10,
    rightMarginPercent: 10,
    subtitleClearancePercent: 30,
  },
  square: {
    topMarginPercent: 12,
    bottomMarginPercent: 24,
    leftMarginPercent: 8,
    rightMarginPercent: 8,
    subtitleClearancePercent: 26,
  }
};

export const ALLOWED_TYPOGRAPHY_SCALES = {
  title: { minPx: 28, maxPx: 64, defaultWeight: 'bold' },
  heading: { minPx: 20, maxPx: 36, defaultWeight: '600' },
  body: { minPx: 14, maxPx: 20, defaultWeight: 'normal' },
  caption: { minPx: 12, maxPx: 16, defaultWeight: '500' },
  subtitle: { minPx: 18, maxPx: 28, defaultWeight: 'bold' }
};

export const ALLOWED_COLOR_PALETTES = {
  vibrant: { primary: '#6366F1', secondary: '#EC4899', background: '#0F172A', text: '#FFFFFF' },
  corporate: { primary: '#2563EB', secondary: '#0EA5E9', background: '#1E293B', text: '#F8FAFC' },
  minimal: { primary: '#FFFFFF', secondary: '#94A3B8', background: '#000000', text: '#FFFFFF' },
  warm: { primary: '#F59E0B', secondary: '#EF4444', background: '#18181B', text: '#FAFAFA' },
  emerald: { primary: '#10B981', secondary: '#06B6D4', background: '#064E3B', text: '#ECFDF5' }
};

export const ALLOWED_MOTION_PRESETS = [
  'fade_in', 'fade_out',
  'slide_in_up', 'slide_in_down', 'slide_in_left', 'slide_in_right',
  'zoom_in', 'zoom_out',
  'pop', 'pulse', 'kinetic_text', 'none'
] as const;

export type MotionPreset = typeof ALLOWED_MOTION_PRESETS[number];

export function validatePlacementSafety(
  x: number,
  y: number,
  aspectRatio: 'landscape' | 'portrait' | 'square' = 'landscape'
): { safe: boolean; reason?: string } {
  const safeZone = DESIGN_SAFE_ZONES[aspectRatio] || DESIGN_SAFE_ZONES.landscape;
  
  if (x < safeZone.leftMarginPercent || x > (100 - safeZone.rightMarginPercent)) {
    return { safe: false, reason: `Horizontal placement (${x}%) exceeds safe margin (${safeZone.leftMarginPercent}% - ${100 - safeZone.rightMarginPercent}%)` };
  }
  
  if (y < safeZone.topMarginPercent || y > (100 - safeZone.bottomMarginPercent)) {
    return { safe: false, reason: `Vertical placement (${y}%) collides with title safe area or subtitle reservation (${safeZone.topMarginPercent}% - ${100 - safeZone.bottomMarginPercent}%)` };
  }

  return { safe: true };
}
