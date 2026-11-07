/**
 * Muejam Studio — Reference-Guided AI Video Generation
 * Types & Schema Definitions for Reference Video Visual Style Profiles
 */

export type ReferenceStyleStrength = 'subtle' | 'balanced' | 'strong';

export interface ReferenceVideoPalette {
  primary: string; // e.g. #1645FF (Electric / Brand Blue)
  secondary: string; // e.g. #07152D (Deep Navy)
  background: string; // e.g. #F5F5F5 (Clean Light Gray) or #0B132B
  accent: string; // e.g. #3C78FF (Vivid Highlight Blue)
}

export interface ReferenceVideoTypography {
  weight: string; // e.g. 'bold-headlines' | 'ultra-bold' | 'clean-sans'
  alignment: 'centered' | 'left' | 'right' | 'purposefully-aligned';
  highlightTreatment: string; // e.g. 'selected-words-in-blue' | 'gradient-text-fill' | 'pill-badge'
}

export interface ReferenceVideoComposition {
  productPresentation: string; // e.g. 'centered-floating-object' | 'floating-card-isometric' | 'screen-mockup'
  cardStyle: string; // e.g. 'rounded-clean-ui-cards' | 'glassmorphic-glow' | 'minimal-solid'
  graphicAccents: string; // e.g. 'curved-blue-lines' | 'circular-glow-halo' | 'minimal-grid'
}

export interface ReferenceVideoMotionLanguage {
  character: string; // e.g. 'smooth-fluid-polished' | 'snappy-kinetic' | 'gentle-floating'
  supportedPrimitives: string[]; // e.g. ['fade', 'scale', 'slide', 'staggered-reveal', 'floating-object', 'curved-accent-motion']
}

export interface ReferenceVideoTransitions {
  character: string; // e.g. 'smooth-and-minimal' | 'seamless-zoom' | 'kinetic-cut'
  preferredPatterns: string[]; // e.g. ['cross_dissolve', 'scale-transition', 'continuous-graphic-motion']
}

export interface ReferenceVideoEnding {
  character: string; // e.g. 'minimal-brand-card' | 'centered-logo-reveal'
  whitespace: 'generous' | 'balanced' | 'compact';
}

export interface ReferenceSceneRhythmItem {
  normalizedStart: number; // 0.0 - 1.0
  normalizedEnd: number; // 0.0 - 1.0
  role: string; // e.g. 'product-hook' | 'feature-cards' | 'metric-counter' | 'cta'
  visualDensity?: 'low' | 'medium' | 'high';
  motionIntensity?: 'low' | 'medium' | 'high';
}

export interface ReferenceVideoStyleProfile {
  schemaVersion: '1.0';
  referenceMetadata: {
    durationSeconds?: number;
    aspectRatio?: string;
    sampledFramesCount?: number;
    filename?: string;
  };
  visualStyle: {
    styleFamily: string; // e.g. 'minimalist-product-ad' | 'fintech-showcase' | 'saas-explainer'
    palette: ReferenceVideoPalette;
    backgroundTreatment: string; // e.g. 'clean-white-and-blue-gradients' | 'deep-navy-studio' | 'soft-gradient'
    visualDensity: 'low' | 'medium' | 'high';
    whitespace: 'generous' | 'balanced' | 'compact';
    lighting?: string; // e.g. 'soft-product-lighting' | 'high-contrast-neon'
    typography: ReferenceVideoTypography;
    composition: ReferenceVideoComposition;
    motionLanguage: ReferenceVideoMotionLanguage;
    transitions: ReferenceVideoTransitions;
    ending: ReferenceVideoEnding;
  };
  sceneRhythm?: ReferenceSceneRhythmItem[];
  confidence: number; // 0.0 - 1.0
  analyzedAt?: string;
}

export interface ExtractedVideoFrame {
  timestamp: number;
  dataUri: string;
}

export interface ContactSheetResult {
  contactSheetDataUri: string;
  frames: ExtractedVideoFrame[];
  duration: number;
  width: number;
  height: number;
  aspectRatio: string;
}

/**
 * Validates and sanitizes a raw JSON object into a bounded ReferenceVideoStyleProfile
 */
export function validateAndSanitizeStyleProfile(raw: any): ReferenceVideoStyleProfile {
  if (!raw || typeof raw !== 'object') {
    throw new Error('بيانات أسلوب الفيديو المرجعي غير صالحة.');
  }

  const hexColorRegex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
  const sanitizeHex = (val: any, fallback: string): string => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (hexColorRegex.test(trimmed)) {
        return trimmed.length === 4
          ? `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase()
          : trimmed.toUpperCase();
      }
    }
    return fallback;
  };

  const rawStyle = raw.visualStyle || {};
  const rawPalette = rawStyle.palette || {};

  const palette: ReferenceVideoPalette = {
    primary: sanitizeHex(rawPalette.primary, '#1645FF'),
    secondary: sanitizeHex(rawPalette.secondary, '#07152D'),
    background: sanitizeHex(rawPalette.background, '#F8FAFC'),
    accent: sanitizeHex(rawPalette.accent, '#3C78FF'),
  };

  const rawDensity = String(rawStyle.visualDensity || '').toLowerCase();
  const visualDensity: 'low' | 'medium' | 'high' =
    rawDensity === 'high' ? 'high' : rawDensity === 'medium' ? 'medium' : 'low';

  const rawWhitespace = String(rawStyle.whitespace || '').toLowerCase();
  const whitespace: 'generous' | 'balanced' | 'compact' =
    rawWhitespace === 'compact' ? 'compact' : rawWhitespace === 'balanced' ? 'balanced' : 'generous';

  const rawTypo = rawStyle.typography || {};
  const rawAlign = String(rawTypo.alignment || '').toLowerCase();
  const alignment: 'centered' | 'left' | 'right' | 'purposefully-aligned' =
    rawAlign === 'left' ? 'left' : rawAlign === 'right' ? 'right' : rawAlign === 'purposefully-aligned' ? 'purposefully-aligned' : 'centered';

  const typography: ReferenceVideoTypography = {
    weight: typeof rawTypo.weight === 'string' && rawTypo.weight.trim() ? rawTypo.weight.trim().slice(0, 50) : 'bold-headlines',
    alignment,
    highlightTreatment: typeof rawTypo.highlightTreatment === 'string' && rawTypo.highlightTreatment.trim()
      ? rawTypo.highlightTreatment.trim().slice(0, 80)
      : 'selected-words-in-blue',
  };

  const rawComp = rawStyle.composition || {};
  const composition: ReferenceVideoComposition = {
    productPresentation: typeof rawComp.productPresentation === 'string' && rawComp.productPresentation.trim()
      ? rawComp.productPresentation.trim().slice(0, 80)
      : 'centered-floating-object',
    cardStyle: typeof rawComp.cardStyle === 'string' && rawComp.cardStyle.trim()
      ? rawComp.cardStyle.trim().slice(0, 80)
      : 'rounded-clean-ui-cards',
    graphicAccents: typeof rawComp.graphicAccents === 'string' && rawComp.graphicAccents.trim()
      ? rawComp.graphicAccents.trim().slice(0, 80)
      : 'curved-blue-lines',
  };

  const rawMotion = rawStyle.motionLanguage || {};
  const supportedPrimitives = Array.isArray(rawMotion.supportedPrimitives)
    ? rawMotion.supportedPrimitives.map((p: any) => String(p).trim()).filter(Boolean).slice(0, 10)
    : ['fade', 'scale', 'slide', 'staggered-reveal', 'floating-object', 'curved-accent-motion'];

  const motionLanguage: ReferenceVideoMotionLanguage = {
    character: typeof rawMotion.character === 'string' && rawMotion.character.trim()
      ? rawMotion.character.trim().slice(0, 80)
      : 'smooth-fluid-polished',
    supportedPrimitives,
  };

  const rawTrans = rawStyle.transitions || {};
  const preferredPatterns = Array.isArray(rawTrans.preferredPatterns)
    ? rawTrans.preferredPatterns.map((p: any) => String(p).trim()).filter(Boolean).slice(0, 8)
    : ['cross_dissolve', 'fade', 'scale-transition'];

  const transitions: ReferenceVideoTransitions = {
    character: typeof rawTrans.character === 'string' && rawTrans.character.trim()
      ? rawTrans.character.trim().slice(0, 80)
      : 'smooth-and-minimal',
    preferredPatterns,
  };

  const rawEnding = rawStyle.ending || {};
  const ending: ReferenceVideoEnding = {
    character: typeof rawEnding.character === 'string' && rawEnding.character.trim()
      ? rawEnding.character.trim().slice(0, 80)
      : 'minimal-brand-card',
    whitespace: String(rawEnding.whitespace || '').toLowerCase() === 'compact' ? 'compact' : 'generous',
  };

  let sceneRhythm: ReferenceSceneRhythmItem[] | undefined = undefined;
  if (Array.isArray(raw.sceneRhythm) && raw.sceneRhythm.length > 0) {
    sceneRhythm = raw.sceneRhythm.slice(0, 10).map((sr: any) => ({
      normalizedStart: Math.max(0, Math.min(1, Number(sr.normalizedStart) || 0)),
      normalizedEnd: Math.max(0, Math.min(1, Number(sr.normalizedEnd) || 1)),
      role: typeof sr.role === 'string' ? sr.role.trim().slice(0, 50) : 'scene-segment',
      visualDensity: sr.visualDensity === 'high' ? 'high' : sr.visualDensity === 'medium' ? 'medium' : 'low',
      motionIntensity: sr.motionIntensity === 'high' ? 'high' : sr.motionIntensity === 'low' ? 'low' : 'medium',
    }));
  }

  const rawMeta = raw.referenceMetadata || {};
  const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
    ? Math.max(0.1, Math.min(1.0, raw.confidence))
    : 0.90;

  return {
    schemaVersion: '1.0',
    referenceMetadata: {
      durationSeconds: typeof rawMeta.durationSeconds === 'number' ? Math.max(1, rawMeta.durationSeconds) : undefined,
      aspectRatio: typeof rawMeta.aspectRatio === 'string' ? rawMeta.aspectRatio.trim() : '16:9',
      sampledFramesCount: typeof rawMeta.sampledFramesCount === 'number' ? rawMeta.sampledFramesCount : undefined,
      filename: typeof rawMeta.filename === 'string' ? rawMeta.filename.trim() : undefined,
    },
    visualStyle: {
      styleFamily: typeof rawStyle.styleFamily === 'string' && rawStyle.styleFamily.trim()
        ? rawStyle.styleFamily.trim().slice(0, 80)
        : 'minimalist-product-ad',
      palette,
      backgroundTreatment: typeof rawStyle.backgroundTreatment === 'string' && rawStyle.backgroundTreatment.trim()
        ? rawStyle.backgroundTreatment.trim().slice(0, 80)
        : 'clean-white-and-blue-gradients',
      visualDensity,
      whitespace,
      lighting: typeof rawStyle.lighting === 'string' ? rawStyle.lighting.trim().slice(0, 80) : 'soft-product-lighting',
      typography,
      composition,
      motionLanguage,
      transitions,
      ending,
    },
    sceneRhythm,
    confidence,
    analyzedAt: new Date().toISOString(),
  };
}
