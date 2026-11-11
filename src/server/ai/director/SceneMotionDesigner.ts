/**
 * Muejam Studio — Scene Motion Designer
 *
 * Generates bespoke, brief-specific MotionGraphicsDocuments for any scene.
 * Replaces fixed hardcoded template relabeling with dynamic composition layouts:
 * - hero_showcase: Centered hero layout with glowing platform, badge pill, kinetic headline
 * - split_comparison: Side-by-side or stacked problem vs. solution cards with status badges
 * - product_walkthrough: High-fidelity desktop app / browser container framing the actual user screenshot
 * - feature_grid: 2 to 4 responsive cards with staggered pop entrances and micro-accents
 * - metric_highlight: High-impact animated counter scaled to 70–80% of scene duration + proof tags
 * - workflow_steps: 3 step cards connected by process line accents
 * - kinetic_quote: Bold stylized quote with quotation mark, highlighted words, and creator badge
 * - brand_outro: Closing brand card with user logo, concluding headline, glowing CTA button, and website badge
 *
 * Incorporates multi-layered backgrounds (radial gradients, ambient glowing orbs, subtle grid lines, corner brackets),
 * light/dark mode adaptation, and deterministic motion choreography.
 */

import crypto from 'crypto';
import {
  MotionGraphicsDocument,
  MotionElement,
  CompositionLayoutId,
  TransitionPatternId,
} from '../../../lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '../../../lib/motion-graphics/compiler';
import {
  ReferenceVideoStyleProfile,
  ReferenceStyleStrength,
} from '../../../lib/director/reference-style-types';
import { CaptionDesignPreset, SemanticCaptionRole } from '../editing/captions/caption-design.types';
import {
  CompositionLayoutBuilders,
  LayoutBuilderContext,
} from './motion-library/CompositionLayoutBuilders';

export type CompositionLayoutType = CompositionLayoutId | 'custom';

export type BackgroundStyleType =
  | 'gradient'
  | 'geometric_layers'
  | 'ambient_glow'
  | 'abstract_grid'
  | 'product_studio';

export interface SceneVisualDesignSpec {
  readonly compositionLayout: CompositionLayoutType;
  readonly backgroundStyle: BackgroundStyleType;
  readonly primaryColor?: string;
  readonly secondaryColor?: string;
  readonly accentColor?: string;
  readonly backgroundColor?: string;
  readonly isLightMode?: boolean;
  readonly decorativeAccents?: Array<{
    type: 'orb' | 'grid_lines' | 'corner_brackets' | 'glow_line' | 'geometric_shapes';
    color?: string;
    opacity?: number;
  }>;
  readonly captionSpec?: {
    readonly preset: CaptionDesignPreset;
    readonly semanticRole: SemanticCaptionRole;
    readonly emphasisWords?: string[];
    readonly position?: 'bottom' | 'lower_third' | 'center';
  };
  readonly motionChoreography?: {
    readonly entranceStaggerSec?: number;
    readonly counterDurationFactor?: number;
    readonly continuousAnimation?: boolean;
    readonly entranceTransition?: TransitionPatternId;
    readonly exitTransition?: TransitionPatternId | 'cross_dissolve' | 'fade_black' | 'slide_left' | 'zoom_in';
  };
}

export interface DesignMotionDocumentParams {
  scene: any;
  duration: number;
  aspectRatio: string;
  isArabic: boolean;
  brandName?: string;
  primaryColor?: string;
  logoUrl?: string;
  screenshotUrl?: string;
  websiteUrl?: string;
  ctaButtonText?: string;
  referenceStyleProfile?: ReferenceVideoStyleProfile;
  referenceStyleStrength?: ReferenceStyleStrength;
  visualDesignSpec?: SceneVisualDesignSpec;
  previousLayout?: CompositionLayoutId;
  isGhaymah?: boolean;
  isMuejam?: boolean;
  [key: string]: any;
}

function isColorLight(hex?: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const clean = hex.replace('#', '');
  if (clean.length !== 6 && clean.length !== 3) return false;
  const r = parseInt(clean.length === 3 ? clean[0] + clean[0] : clean.substring(0, 2), 16);
  const g = parseInt(clean.length === 3 ? clean[1] + clean[1] : clean.substring(2, 4), 16);
  const b = parseInt(clean.length === 3 ? clean[2] + clean[2] : clean.substring(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.55;
}

function hexToRgba(hex?: string, alpha: number = 1.0): string {
  if (!hex || typeof hex !== 'string') return `rgba(0, 180, 216, ${alpha})`;
  const clean = hex.replace('#', '');
  if (clean.length !== 6 && clean.length !== 3) return `rgba(0, 180, 216, ${alpha})`;
  const r = parseInt(clean.length === 3 ? clean[0] + clean[0] : clean.substring(0, 2), 16);
  const g = parseInt(clean.length === 3 ? clean[1] + clean[1] : clean.substring(2, 4), 16);
  const b = parseInt(clean.length === 3 ? clean[2] + clean[2] : clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class SceneMotionDesigner {
  /**
   * Main entry point: Designs a complete, bespoke MotionGraphicsDocument for a scene.
   */
  public static designMotionDocumentForScene(
    params: DesignMotionDocumentParams
  ): MotionGraphicsDocument {
    const {
      scene,
      duration,
      aspectRatio,
      isArabic,
      brandName,
      logoUrl,
      screenshotUrl,
      referenceStyleProfile,
      referenceStyleStrength,
      visualDesignSpec,
    } = params;

    const width = aspectRatio === '9:16' ? 1080 : (aspectRatio === '1:1' ? 1080 : 1920);
    const height = aspectRatio === '9:16' ? 1920 : (aspectRatio === '1:1' ? 1080 : 1080);
    const isPortrait = aspectRatio === '9:16';
    const isSquare = aspectRatio === '1:1';

    // 1. Resolve Color Palette & Light/Dark Mode (Generic, Brand-Driven)
    const defaultPrimary = params.primaryColor || '#2563EB';
    const defaultSecondary = '#0F172A';
    const defaultAccent = '#38BDF8';
    const defaultBg = '#0B0F19';

    const refPalette = referenceStyleProfile?.visualStyle?.palette;
    const primaryColor = visualDesignSpec?.primaryColor || refPalette?.primary || defaultPrimary;
    const secondaryColor = visualDesignSpec?.secondaryColor || refPalette?.secondary || defaultSecondary;
    const accentColor = visualDesignSpec?.accentColor || refPalette?.accent || defaultAccent;
    const rawBg = visualDesignSpec?.backgroundColor || refPalette?.background || defaultBg;
    const isLight = visualDesignSpec?.isLightMode ?? isColorLight(rawBg);
    const bgColor = isLight ? rawBg : (refPalette ? rawBg : defaultBg);

    const headlineTextColor = isLight ? (refPalette?.secondary || defaultSecondary) : '#FFFFFF';
    const subHeadlineTextColor = isLight ? '#1E293B' : '#E2E8F0';
    const badgeBg = isLight ? hexToRgba(primaryColor, 0.08) : hexToRgba(primaryColor, 0.12);
    const badgeBorder = isLight ? hexToRgba(primaryColor, 0.25) : hexToRgba(primaryColor, 0.4);

    // 2. Resolve Composition Layout from 32 distinct layouts
    const layout = this.resolveCompositionLayout({
      scene,
      visualDesignSpec,
      hasScreenshot: Boolean(screenshotUrl || scene.assetSlot?.userAssetRole === 'ui_screenshot' || scene.assetSlot?.userAssetRole === 'product_image'),
      hasLogo: Boolean(logoUrl),
      previousLayout: params.previousLayout,
    });

    const docId = `mg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const defaultTitle = brandName
      ? (isArabic ? `${brandName}` : `${brandName} — Next-Gen Innovation`)
      : (isArabic ? 'حلول رقمية متقدمة' : 'Next-Gen Digital Solutions');
    const defaultSubtitle = isArabic ? 'سرعة وموثوقية في الأداء والنتائج' : 'Speed, Reliability and Modern Performance';

    const headline = scene.headlineText || defaultTitle;
    const subtitle = scene.captionText || scene.scriptSegment || defaultSubtitle;
    const badge = scene.motionData?.badgeText || (
      brandName ? (isArabic ? `⚡ ${brandName}` : `🚀 ${brandName}`) : (isArabic ? '⚡ ابتكار رقمي' : '🚀 NEXT-GEN')
    );

    const elements: MotionElement[] = [];

    // 3. Add Ambient Background Elements (Z-Index 0-1)
    this.addAmbientBackgroundElements({
      elements,
      layout,
      width,
      height,
      isPortrait,
      isSquare,
      isLight,
      primaryColor,
      secondaryColor,
      accentColor,
      bgColor,
      backgroundStyle: visualDesignSpec?.backgroundStyle || 'ambient_glow',
      referenceStyleProfile,
    });

    // 4. Construct Bespoke Layout Composition across 32 Layouts
    const layoutContext: LayoutBuilderContext = {
      elements,
      width,
      height,
      isPortrait,
      isSquare,
      isLight,
      headline,
      subtitle,
      badge,
      primaryColor,
      secondaryColor,
      accentColor,
      headlineTextColor,
      subHeadlineTextColor,
      badgeBg,
      badgeBorder,
      isArabic,
      duration,
      screenshotUrl: screenshotUrl || scene.assetSlot?.defaultAssetUrl,
      logoUrl,
      brandName,
      websiteUrl: params.websiteUrl || 'example.com',
      ctaButtonText: params.ctaButtonText || (isArabic ? 'ابدأ الآن' : 'Get Started'),
      referenceStyleProfile,
      motionData: scene.motionData,
    };

    CompositionLayoutBuilders.build(layout as CompositionLayoutId, layoutContext);

    // 5. Construct Document with layoutId and transitions
    const backgroundGradient = isLight
      ? `radial-gradient(ellipse at 50% 20%, #FFFFFF 0%, ${bgColor} 85%)`
      : (refPalette
          ? `radial-gradient(ellipse at 50% 30%, ${secondaryColor} 0%, ${bgColor} 80%)`
          : 'radial-gradient(ellipse at 50% 30%, #0F2744 0%, #070D18 80%)');

    const doc: MotionGraphicsDocument = {
      version: '1.0',
      id: docId,
      name: scene.name || headline,
      duration: Math.max(1.0, duration),
      width,
      height,
      aspectRatio,
      fps: 30,
      layoutId: layout as CompositionLayoutId,
      transitionIn: (visualDesignSpec?.motionChoreography?.entranceTransition as TransitionPatternId) || (scene.transitionPresetId as TransitionPatternId) || 'cross_dissolve',
      transitionOut: (visualDesignSpec?.motionChoreography?.exitTransition as TransitionPatternId) || 'cross_dissolve',
      backgroundColor: bgColor,
      backgroundGradient,
      styleTokens: {
        primaryColor,
        accentColor,
        backgroundColor: bgColor,
        textColor: headlineTextColor,
        fontFamily: isArabic ? 'Cairo' : 'Inter',
        borderRadius: referenceStyleProfile?.visualStyle?.composition?.cardStyle === 'rounded-clean-ui-cards' ? 24 : 16,
      },
      elements,
    };

    const compiled = compileMotionGraphicsDocument(doc);
    doc.compiledHtml = compiled.fullHtml;
    doc.compiledCss = compiled.css;
    doc.compiledJs = compiled.js;

    return doc;
  }

  /**
   * Intelligently selects the composition layout from scene context if not explicitly provided.
   * Maps across all 32 distinct layouts and enforces storyboard diversity.
   */
  public static resolveCompositionLayout(params: {
    scene: any;
    visualDesignSpec?: SceneVisualDesignSpec;
    hasScreenshot: boolean;
    hasLogo: boolean;
    previousLayout?: CompositionLayoutId;
  }): CompositionLayoutId {
    const { scene, hasScreenshot, hasLogo, previousLayout } = params;
    const stage = scene.narrativeStage || '';
    const headline = scene.headlineText || '';

    // 1. CTA / Outro always takes priority for closing scene
    if (stage === 'cta' || stage === 'outro') {
      return 'brand_outro_cta';
    }

    const SCREENSHOT_COMPATIBLE_LAYOUTS: CompositionLayoutId[] = [
      'product_browser_frame',
      'product_walkthrough',
      'product_callout_annotations',
      'product_feature_zoom',
      'product_layered_depth',
      'product_side_diagram',
      'product_expanding_card',
      'split_vertical_left_panel',
      'split_vertical_right_panel',
      'split_full_to_bottom_two_thirds',
      'split_full_to_top_two_thirds',
      'pip_corner_callout',
      'pip_relocating_badge',
      'three_panel_editorial',
      'four_panel_grid',
    ];

    const requested = (params.visualDesignSpec?.compositionLayout || params.scene.visualDesign?.compositionLayout) as CompositionLayoutId | 'custom' | undefined;

    // 2. When a scene has a matched screenshot/asset, honor AI's requested layout if compatible and non-consecutive
    if (hasScreenshot) {
      if (requested && requested !== 'custom' && SCREENSHOT_COMPATIBLE_LAYOUTS.includes(requested) && requested !== previousLayout) {
        return requested;
      }
      const orderIdx = typeof scene.order === 'number' ? scene.order : 0;
      const rotationPool = SCREENSHOT_COMPATIBLE_LAYOUTS.filter((l) => l !== previousLayout);
      return rotationPool[orderIdx % rotationPool.length] || 'product_browser_frame';
    }

    // 3. Honor AI's requested layout for non-screenshot scenes if non-consecutive
    if (requested && requested !== 'custom' && requested !== previousLayout) {
      return requested as CompositionLayoutId;
    }

    // 3. Product Demonstration without screenshot: auto-route to software_workflow_pipeline
    if (stage === 'core_explanation' || stage === 'solution') {
      return 'software_workflow_pipeline';
    }

    // 3. Metrics / Numerical Proof
    if (headline.includes('%') || /\d+/.test(headline) || scene.motionData?.statValue || stage === 'proof') {
      return previousLayout === 'metric_counter_progress' ? 'oversized_numeric_statement' : 'metric_counter_progress';
    }

    // 4. Workflow / Process
    if (scene.motionData?.steps || headline.includes('خطوات') || headline.includes('كيف يعمل') || stage === 'payoff') {
      return previousLayout === 'workflow_sequential_steps' ? 'horizontal_process_timeline' : 'workflow_sequential_steps';
    }

    // 5. Comparison / Problem Setup
    if (scene.motionData?.comparison || headline.includes('المشكلة') || headline.includes('مقارنة') || stage === 'setup') {
      return previousLayout === 'split_vertical_50_50_comparison' ? 'split_vertical_left_panel' : 'split_vertical_50_50_comparison';
    }

    // 6. Hook / Opening
    if (stage === 'hook' || scene.order === 0) {
      return scene.visualAssetType === 'video' ? 'split_full_to_bottom_two_thirds' : 'kinetic_centered_headline';
    }

    // 7. Core Content / Feature Grid
    if (scene.motionData?.featureCards || stage === 'core_content' || stage === 'benefits') {
      return previousLayout === 'four_panel_grid' ? 'three_panel_editorial' : 'four_panel_grid';
    }

    // 8. Climax / High-Impact
    if (stage === 'climax') {
      return 'highlight_keyword_sweep';
    }

    return 'kinetic_centered_headline';
  }

  /**
   * Injects layered ambient background graphics to eliminate plain empty black/blue scenes.
   */
  private static addAmbientBackgroundElements(ctx: {
    elements: MotionElement[];
    layout: CompositionLayoutType;
    width: number;
    height: number;
    isPortrait: boolean;
    isSquare: boolean;
    isLight: boolean;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    bgColor: string;
    backgroundStyle: BackgroundStyleType;
    referenceStyleProfile?: ReferenceVideoStyleProfile;
  }): void {
    const { elements, width, height, isPortrait, isLight, primaryColor, accentColor } = ctx;

    // Clean architectural framing: decorative circular orbs removed to prevent repetitive circle templates

    // 2. Corner Framing Brackets / Tech Accents
    const bracketSize = isPortrait ? 36 : 48;
    const bracketMargin = isPortrait ? 40 : 50;

    // Top-left bracket
    elements.push({
      id: 'bg-bracket-tl',
      type: 'shape',
      shapeType: 'rectangle',
      x: bracketMargin,
      y: bracketMargin,
      width: bracketSize,
      height: 2,
      backgroundColor: isLight ? 'rgba(22, 69, 255, 0.2)' : 'rgba(255, 255, 255, 0.15)',
      zIndex: 1,
      animation: { entrance: { type: 'scaleX', startTime: 0.1, duration: 0.4, easing: 'easeOutQuad' } },
    });

    // Top-right bracket
    elements.push({
      id: 'bg-bracket-tr',
      type: 'shape',
      shapeType: 'rectangle',
      x: width - bracketMargin - bracketSize,
      y: bracketMargin,
      width: bracketSize,
      height: 2,
      backgroundColor: isLight ? 'rgba(22, 69, 255, 0.2)' : 'rgba(255, 255, 255, 0.15)',
      zIndex: 1,
      animation: { entrance: { type: 'scaleX', startTime: 0.1, duration: 0.4, easing: 'easeOutQuad' } },
    });
  }

  /**
   * Layout 1: Hero Showcase
   */
  private static buildHeroShowcase(ctx: any): void {
    const { elements, isPortrait, isSquare, isLight, headline, subtitle, badge, primaryColor, headlineTextColor, subHeadlineTextColor, badgeBg, badgeBorder, referenceStyleProfile } = ctx;

    const badgeY = isPortrait ? 600 : (isSquare ? 320 : 270);
    const headlineY = isPortrait ? 720 : (isSquare ? 420 : 360);
    const subY = isPortrait ? 970 : (isSquare ? 650 : 570);
    const glowY = isPortrait ? 1100 : (isSquare ? 760 : 670);

    elements.push(
      {
        id: 'badge-pill',
        type: 'card',
        x: isPortrait ? 340 : (isSquare ? 340 : 760),
        y: badgeY,
        width: 400,
        height: 52,
        borderRadius: 26,
        backgroundColor: badgeBg,
        borderColor: badgeBorder,
        borderWidth: 1.5,
        zIndex: 2,
        animation: {
          entrance: { type: 'pop', startTime: 0.0, duration: 0.45, easing: 'easeOutBack' },
          continuous: { type: 'pulse', duration: 2.5, intensity: 1.05 },
        },
      },
      {
        id: 'badge-text',
        type: 'text',
        content: badge,
        fontFamily: 'Inter',
        fontSize: isPortrait ? 18 : 20,
        fontWeight: '800',
        textColor: primaryColor,
        letterSpacing: 2,
        textAlign: 'center',
        x: isPortrait ? 340 : (isSquare ? 340 : 760),
        y: badgeY + 14,
        width: 400,
        height: 30,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.0, duration: 0.35, easing: 'easeOutQuad' } },
      },
      {
        id: 'main-headline',
        type: 'text',
        content: headline,
        fontFamily: 'Cairo',
        fontSize: isPortrait ? 56 : (isSquare ? 52 : 68),
        fontWeight: '900',
        textColor: headlineTextColor,
        lineHeight: 1.25,
        textAlign: 'center',
        x: isPortrait ? 60 : (isSquare ? 80 : 260),
        y: headlineY,
        width: isPortrait ? 960 : (isSquare ? 920 : 1400),
        height: 190,
        zIndex: 4,
        animation: {
          entrance: { type: 'slideUp', startTime: 0.0, duration: 0.5, easing: 'easeOutQuad' },
          continuous: { type: 'float', duration: 4.0, intensity: 4 },
        },
      },
      {
        id: 'accent-glow',
        type: 'shape',
        shapeType: 'rectangle',
        x: isPortrait ? 390 : (isSquare ? 390 : 810),
        y: glowY,
        width: 300,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: primaryColor,
        zIndex: 4,
        animation: { entrance: { type: 'scaleX', startTime: 0.4, duration: 0.5, easing: 'easeOutQuad' } },
      },
      {
        id: 'sub-headline',
        type: 'text',
        content: subtitle,
        fontFamily: 'Cairo',
        fontSize: isPortrait ? 28 : (isSquare ? 26 : 32),
        fontWeight: '600',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        lineHeight: 1.45,
        x: isPortrait ? 80 : (isSquare ? 100 : 360),
        y: subY,
        width: isPortrait ? 920 : (isSquare ? 880 : 1200),
        height: 85,
        zIndex: 4,
        animation: { entrance: { type: 'slideUp', startTime: 0.65, duration: 0.5, easing: 'easeOutQuad' } },
      }
    );
  }

  /**
   * Layout 2: Split Comparison (Problem vs Solution)
   */
  private static buildSplitComparison(ctx: any): void {
    const { elements, width, isPortrait, isLight, headline, primaryColor, headlineTextColor, subHeadlineTextColor, isArabic, brandName } = ctx;

    const headerY = isPortrait ? 300 : 150;
    elements.push({
      id: 'comparison-header',
      type: 'text',
      content: headline,
      fontFamily: 'Cairo',
      fontSize: isPortrait ? 48 : 56,
      fontWeight: '900',
      textColor: headlineTextColor,
      textAlign: 'center',
      x: isPortrait ? 60 : 260,
      y: headerY,
      width: isPortrait ? 960 : 1400,
      height: 85,
      zIndex: 3,
      animation: { entrance: { type: 'slideDown', startTime: 0.0, duration: 0.45, easing: 'easeOutQuad' } },
    });

    if (isPortrait) {
      // Stacked cards on mobile (9:16)
      const cardW = 920;
      const cardH = 460;
      const startX = (width - cardW) / 2;

      // Card 1: Problem / The Old Way (Enters at 0.25s)
      elements.push(
        {
          id: 'card-problem',
          type: 'card',
          x: startX,
          y: 460,
          width: cardW,
          height: cardH,
          borderRadius: 20,
          backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
          borderColor: 'rgba(239, 68, 68, 0.4)',
          borderWidth: 1.5,
          boxShadow: isLight ? '0 18px 45px rgba(15, 23, 42, 0.08)' : '0 20px 45px rgba(0, 0, 0, 0.5)',
          zIndex: 2,
          animation: { entrance: { type: 'slideUp', startTime: 0.25, duration: 0.5, easing: 'easeOutQuad' } },
        },
        {
          id: 'badge-problem',
          type: 'text',
          content: isArabic ? '❌ المونتاج التقليدي المعقد' : '❌ Traditional Editing',
          fontSize: 26,
          fontWeight: '800',
          textColor: '#EF4444',
          x: startX + 40,
          y: 500,
          width: cardW - 80,
          height: 38,
          zIndex: 3,
        },
        {
          id: 'desc-problem',
          type: 'text',
          content: isArabic
            ? 'ساعات طويلة في تقطيع المشاهد، البحث عن الموسيقى، وضبط النصوص يدويًا بإجهاد مستمر.'
            : 'Hours lost cutting clips, hunting stock media, and manually keyframing subtitles.',
          fontSize: 24,
          fontWeight: '500',
          textColor: subHeadlineTextColor,
          lineHeight: 1.5,
          x: startX + 40,
          y: 560,
          width: cardW - 80,
          height: 140,
          zIndex: 3,
        }
      );

      // VS Clash Pill in Portrait (Enters at 0.85s)
      elements.push(
        {
          id: 'badge-vs-pill',
          type: 'card',
          x: (width - 120) / 2,
          y: 940,
          width: 120,
          height: 48,
          borderRadius: 24,
          backgroundColor: primaryColor,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          zIndex: 4,
          animation: {
            entrance: { type: 'pop', startTime: 0.85, duration: 0.4, easing: 'easeOutBack' },
            continuous: { type: 'pulse', duration: 2.2, intensity: 1.06 },
          },
        },
        {
          id: 'badge-vs-pill-text',
          type: 'text',
          content: isArabic ? 'ضد' : 'VS',
          fontFamily: 'Cairo',
          fontSize: 20,
          fontWeight: '900',
          textColor: '#FFFFFF',
          textAlign: 'center',
          x: (width - 120) / 2,
          y: 952,
          width: 120,
          height: 26,
          zIndex: 5,
        }
      );

      // Card 2: Solution / Muejam Studio (Enters at 1.4s)
      elements.push(
        {
          id: 'card-solution',
          type: 'card',
          x: startX,
          y: 1010,
          width: cardW,
          height: cardH,
          borderRadius: 20,
          backgroundColor: isLight ? '#FFFFFF' : '#0B1528',
          borderColor: primaryColor,
          borderWidth: 2.5,
          boxShadow: isLight ? '0 25px 65px rgba(22, 69, 255, 0.18)' : '0 30px 70px rgba(0, 180, 216, 0.35)',
          zIndex: 2,
          animation: {
            entrance: { type: 'slideUp', startTime: 1.4, duration: 0.6, easing: 'easeOutBack' },
            continuous: { type: 'float', duration: 4.0, intensity: 4 },
          },
        },
        {
          id: 'badge-solution',
          type: 'text',
          content: isArabic
            ? (brandName ? `✨ الحل الذكي مع ${brandName}` : '✨ الحل الذكي المبتكر')
            : (brandName ? `✨ The ${brandName} Way` : '✨ The Smart Solution'),
          fontSize: 28,
          fontWeight: '800',
          textColor: primaryColor,
          x: startX + 40,
          y: 1050,
          width: cardW - 80,
          height: 38,
          zIndex: 3,
        },
        {
          id: 'desc-solution',
          type: 'text',
          content: isArabic
            ? 'توليد فوري ومونتاج كامل بالذكاء الاصطناعي مع تحكم مطلق في كل إطار ومشهد ومؤثر صوتي.'
            : 'Instant full-video AI planning with deterministic multi-track timeline and full creative control.',
          fontSize: 24,
          fontWeight: '600',
          textColor: headlineTextColor,
          lineHeight: 1.5,
          x: startX + 40,
          y: 1110,
          width: cardW - 80,
          height: 140,
          zIndex: 3,
        }
      );
    } else {
      // Side-by-side cards on 16:9 / 1:1
      const cardW = 680;
      const cardH = 530;
      const gap = 80;
      const startX = (width - (cardW * 2 + gap)) / 2;
      const cardY = 280;

      // Card 1: Problem (Enters from left at 0.25s)
      elements.push(
        {
          id: 'card-problem',
          type: 'card',
          x: startX,
          y: cardY,
          width: cardW,
          height: cardH,
          borderRadius: 22,
          backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
          borderColor: 'rgba(239, 68, 68, 0.35)',
          borderWidth: 1.5,
          boxShadow: isLight ? '0 18px 45px rgba(15, 23, 42, 0.08)' : '0 20px 45px rgba(0, 0, 0, 0.5)',
          zIndex: 2,
          animation: { entrance: { type: 'slide_in_left', startTime: 0.25, duration: 0.55, easing: 'easeOutQuad' } },
        },
        {
          id: 'badge-problem',
          type: 'text',
          content: isArabic ? '❌ المونتاج التقليدي' : '❌ Traditional Editing',
          fontSize: 30,
          fontWeight: '800',
          textColor: '#EF4444',
          x: startX + 50,
          y: cardY + 50,
          width: cardW - 100,
          height: 42,
          zIndex: 3,
        },
        {
          id: 'desc-problem',
          type: 'text',
          content: isArabic
            ? 'ساعات طويلة في تقطيع المشاهد، البحث المضني عن اللقطات، ومحاولة ضبط تزامن الصوت والنصوص دون نتيجة مرضية.'
            : 'Hours lost cutting clips, hunting stock media, and trying to align audio without consistent results.',
          fontSize: 24,
          fontWeight: '500',
          textColor: subHeadlineTextColor,
          lineHeight: 1.55,
          x: startX + 50,
          y: cardY + 125,
          width: cardW - 100,
          height: 200,
          zIndex: 3,
        }
      );

      // Central "VS" clash circle (Pops in at 0.9s)
      const vsSize = 64;
      const vsX = startX + cardW + (gap - vsSize) / 2;
      const vsY = cardY + (cardH - vsSize) / 2;
      elements.push(
        {
          id: 'badge-vs-circle',
          type: 'card',
          shapeType: 'ellipse',
          shapeKind: 'circle',
          x: vsX,
          y: vsY,
          width: vsSize,
          height: vsSize,
          borderRadius: vsSize / 2,
          backgroundColor: primaryColor,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          boxShadow: '0 8px 24px rgba(0, 180, 216, 0.4)',
          zIndex: 4,
          animation: {
            entrance: { type: 'pop', startTime: 0.9, duration: 0.4, easing: 'easeOutBack' },
            continuous: { type: 'pulse', duration: 2.5, intensity: 1.08 },
          },
        },
        {
          id: 'badge-vs-text',
          type: 'text',
          content: isArabic ? 'ضد' : 'VS',
          fontFamily: 'Cairo',
          fontSize: 20,
          fontWeight: '900',
          textColor: '#FFFFFF',
          textAlign: 'center',
          x: vsX,
          y: vsY + 18,
          width: vsSize,
          height: 28,
          zIndex: 5,
        }
      );

      // Card 2: Solution (Reveals with elevation at 1.4s)
      const solX = startX + cardW + gap;
      elements.push(
        {
          id: 'card-solution',
          type: 'card',
          x: solX,
          y: cardY,
          width: cardW,
          height: cardH,
          borderRadius: 22,
          backgroundColor: isLight ? '#FFFFFF' : '#0B1528',
          borderColor: primaryColor,
          borderWidth: 2.5,
          boxShadow: isLight ? '0 25px 65px rgba(22, 69, 255, 0.18)' : '0 30px 70px rgba(0, 180, 216, 0.35)',
          zIndex: 2,
          animation: {
            entrance: { type: 'slideUp', startTime: 1.4, duration: 0.6, easing: 'easeOutBack' },
            continuous: { type: 'float', duration: 4.0, intensity: 4 },
          },
        },
        {
          id: 'badge-solution',
          type: 'text',
          content: isArabic
            ? (brandName ? `✨ ${brandName}` : '✨ منصة رقمية متطورة')
            : (brandName ? `✨ ${brandName}` : '✨ Modern Platform'),
          fontSize: 32,
          fontWeight: '800',
          textColor: primaryColor,
          x: solX + 50,
          y: cardY + 50,
          width: cardW - 100,
          height: 42,
          zIndex: 3,
        },
        {
          id: 'desc-solution',
          type: 'text',
          content: isArabic
            ? 'توليد فيديو متكامل من النص، موشن جرافيك احترافي، ترجمات ديناميكية متزامنة، وتصدير فوري بجودة 1080p.'
            : 'Full AI video storyboard, professional motion graphics, synced captions, and instant GPU export at 1080p.',
          fontSize: 24,
          fontWeight: '600',
          textColor: headlineTextColor,
          lineHeight: 1.55,
          x: solX + 50,
          y: cardY + 125,
          width: cardW - 100,
          height: 200,
          zIndex: 3,
        }
      );
    }
  }

  /**
   * Layout 3: Product Walkthrough (Framed App / Browser Container with User Screenshot)
   */
  private static buildProductWalkthrough(ctx: any): void {
    const { elements, width, isPortrait, isLight, headline, primaryColor, headlineTextColor, isArabic, screenshotUrl, websiteUrl } = ctx;

    const headerY = isPortrait ? 220 : 100;
    elements.push({
      id: 'product-header',
      type: 'text',
      content: headline,
      fontFamily: 'Cairo',
      fontSize: isPortrait ? 40 : 46,
      fontWeight: '800',
      textColor: headlineTextColor,
      textAlign: 'center',
      x: isPortrait ? 50 : 260,
      y: headerY,
      width: isPortrait ? 980 : 1400,
      height: 70,
      zIndex: 3,
      animation: { entrance: { type: 'slideDown', startTime: 0.0, duration: 0.45, easing: 'easeOutQuad' } },
    });

    const frameW = isPortrait ? 960 : 1640;
    const frameH = isPortrait ? 940 : 820;
    const frameX = (width - frameW) / 2;
    const frameY = isPortrait ? 360 : 120;

    // Window Frame Container
    elements.push(
      {
        id: 'window-container',
        type: 'card',
        x: frameX,
        y: frameY,
        width: frameW,
        height: frameH,
        borderRadius: 16,
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? 'rgba(226, 232, 240, 0.9)' : 'rgba(255, 255, 255, 0.12)',
        borderWidth: 1.5,
        boxShadow: isLight ? '0 25px 60px rgba(7, 21, 45, 0.12)' : '0 30px 70px rgba(0, 0, 0, 0.7)',
        zIndex: 2,
        animation: {
          entrance: { type: 'slideUp', startTime: 0.1, duration: 0.5, easing: 'easeOutQuad' },
          continuous: { type: 'float', duration: 4.5, intensity: 3 },
        },
      },
      // Window Header Bar
      {
        id: 'window-bar',
        type: 'shape',
        shapeType: 'rectangle',
        x: frameX,
        y: frameY,
        width: frameW,
        height: 38,
        borderRadius: 16,
        backgroundColor: isLight ? '#F1F5F9' : '#1E293B',
        zIndex: 3,
      },
      // Traffic Lights (Window Controls)
      {
        id: 'dot-red',
        type: 'shape',
        shapeType: 'ellipse',
        shapeKind: 'circle',
        x: frameX + 16,
        y: frameY + 14,
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#FF5F56',
        zIndex: 4,
      },
      {
        id: 'dot-yellow',
        type: 'shape',
        shapeType: 'ellipse',
        shapeKind: 'circle',
        x: frameX + 32,
        y: frameY + 14,
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#FFBD2E',
        zIndex: 4,
      },
      {
        id: 'dot-green',
        type: 'shape',
        shapeType: 'ellipse',
        shapeKind: 'circle',
        x: frameX + 48,
        y: frameY + 14,
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#27C93F',
        zIndex: 4,
      },
      // Address / Title Bar Pill
      {
        id: 'window-address',
        type: 'card',
        x: frameX + (frameW - 320) / 2,
        y: frameY + 6,
        width: 320,
        height: 26,
        borderRadius: 13,
        backgroundColor: isLight ? '#FFFFFF' : '#0F172A',
        borderColor: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        zIndex: 4,
      },
      {
        id: 'window-title',
        type: 'text',
        content: `🔒 ${websiteUrl || 'example.com'}`,
        fontFamily: 'Inter',
        fontSize: 12,
        fontWeight: '600',
        textColor: isLight ? '#64748B' : '#94A3B8',
        textAlign: 'center',
        x: frameX + (frameW - 320) / 2,
        y: frameY + 11,
        width: 320,
        height: 18,
        zIndex: 5,
      }
    );

    // Render User Screenshot inside frame if provided
    if (screenshotUrl) {
      elements.push({
        id: 'screenshot-media',
        type: 'image',
        src: screenshotUrl,
        mediaUrl: screenshotUrl,
        content: screenshotUrl,
        url: screenshotUrl,
        mediaFit: 'contain',
        objectFit: 'contain',
        x: frameX + 8,
        y: frameY + 42,
        width: frameW - 16,
        height: frameH - 50,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.2, duration: 0.45, easing: 'easeOutQuad' } },
      });
    } else {
      // Explicit actionable placeholder: NEVER show a blank white container!
      elements.push(
        {
          id: 'missing-screenshot-box',
          type: 'card',
          x: frameX + 24,
          y: frameY + 54,
          width: frameW - 48,
          height: frameH - 78,
          borderRadius: 12,
          backgroundColor: isLight ? 'rgba(245, 158, 11, 0.05)' : 'rgba(245, 158, 11, 0.1)',
          borderColor: 'rgba(245, 158, 11, 0.4)',
          borderWidth: 1.5,
          zIndex: 3,
          animation: { entrance: { type: 'fade', startTime: 0.2, duration: 0.4, easing: 'easeOutQuad' } },
        },
        {
          id: 'missing-screenshot-title',
          type: 'text',
          content: isArabic ? '⚠️ لقطة شاشة واجهة التطبيق غير مرفقة' : '⚠️ Product UI Screenshot Missing',
          fontFamily: 'Cairo',
          fontSize: isPortrait ? 24 : 28,
          fontWeight: '800',
          textColor: '#D97706',
          textAlign: 'center',
          x: frameX + 40,
          y: frameY + (frameH / 2) - 40,
          width: frameW - 80,
          height: 40,
          zIndex: 4,
        },
        {
          id: 'missing-screenshot-sub',
          type: 'text',
          content: isArabic
            ? 'يرجى رفع لقطة شاشة صالحة لواجهة ستوديو في أصول المشروع لعرضها كمعاينة تفاعلية'
            : 'Please upload a valid Studio screenshot in your assets to showcase it here',
          fontFamily: 'Cairo',
          fontSize: isPortrait ? 16 : 18,
          fontWeight: '500',
          textColor: isLight ? '#64748B' : '#94A3B8',
          textAlign: 'center',
          x: frameX + 40,
          y: frameY + (frameH / 2) + 12,
          width: frameW - 80,
          height: 40,
          zIndex: 4,
        }
      );
    }

    // Header-Integrated Feature Badges (Safely positioned to NEVER overlap product controls)
    if (isPortrait) {
      const callout1W = 460;
      const callout1X = frameX + (frameW - callout1W) / 2;
      const callout1Y = frameY + frameH + 16;

      elements.push(
        {
          id: 'callout-badge-card',
          type: 'card',
          x: callout1X,
          y: callout1Y,
          width: callout1W,
          height: 52,
          borderRadius: 26,
          backgroundColor: primaryColor,
          borderColor: '#FFFFFF',
          borderWidth: 1.5,
          boxShadow: `0 12px 30px ${hexToRgba(primaryColor, 0.35)}`,
          zIndex: 6,
          animation: {
            entrance: { type: 'pop', startTime: 1.0, duration: 0.45, easing: 'easeOutBack' },
            continuous: { type: 'pulse', duration: 3.0, intensity: 1.04 },
          },
        },
        {
          id: 'callout-badge-text',
          type: 'text',
          content: isArabic ? '⚡ محرّر ستوديو الذكي المباشر' : '⚡ Live AI Studio Editor',
          fontFamily: 'Cairo',
          fontSize: 16,
          fontWeight: '800',
          textColor: '#FFFFFF',
          textAlign: 'center',
          x: callout1X,
          y: callout1Y + 14,
          width: callout1W,
          height: 24,
          zIndex: 7,
        }
      );
    } else {
      // In landscape: Position sleek indicator pills in the frame's header bar and top perimeter
      const callout1W = 280;
      const callout1X = frameX + frameW - callout1W - 16;
      const callout1Y = frameY + 5;

      elements.push(
        {
          id: 'callout-badge-card',
          type: 'card',
          x: callout1X,
          y: callout1Y,
          width: callout1W,
          height: 28,
          borderRadius: 14,
          backgroundColor: primaryColor,
          borderColor: '#FFFFFF',
          borderWidth: 1,
          boxShadow: `0 6px 18px ${hexToRgba(primaryColor, 0.35)}`,
          zIndex: 6,
          animation: {
            entrance: { type: 'pop', startTime: 0.8, duration: 0.4, easing: 'easeOutBack' },
            continuous: { type: 'pulse', duration: 3.0, intensity: 1.03 },
          },
        },
        {
          id: 'callout-badge-text',
          type: 'text',
          content: isArabic ? '⚡ محرّر ستوديو الذكي' : '⚡ Live Studio Editor',
          fontFamily: 'Cairo',
          fontSize: 13,
          fontWeight: '800',
          textColor: '#FFFFFF',
          textAlign: 'center',
          x: callout1X,
          y: callout1Y + 6,
          width: callout1W,
          height: 18,
          zIndex: 7,
        }
      );

      const callout2W = 240;
      const callout2X = frameX + 70;
      const callout2Y = frameY + 5;

      elements.push(
        {
          id: 'callout-badge-2-card',
          type: 'card',
          x: callout2X,
          y: callout2Y,
          width: callout2W,
          height: 28,
          borderRadius: 14,
          backgroundColor: isLight ? '#FFFFFF' : '#0B1528',
          borderColor: primaryColor,
          borderWidth: 1,
          boxShadow: isLight ? '0 6px 18px rgba(22, 69, 255, 0.12)' : '0 8px 20px rgba(0, 0, 0, 0.5)',
          zIndex: 6,
          animation: {
            entrance: { type: 'pop', startTime: 1.8, duration: 0.4, easing: 'easeOutBack' },
          },
        },
        {
          id: 'callout-badge-2-text',
          type: 'text',
          content: isArabic ? '✨ تصدير 1080p GPU' : '✨ GPU 1080p Engine',
          fontFamily: 'Cairo',
          fontSize: 12,
          fontWeight: '800',
          textColor: primaryColor,
          textAlign: 'center',
          x: callout2X,
          y: callout2Y + 6,
          width: callout2W,
          height: 18,
          zIndex: 7,
        }
      );
    }
  }

  /**
   * Layout 4: Feature Grid (2 to 4 responsive cards)
   */
  private static buildFeatureGrid(ctx: any): void {
    const { elements, width, isPortrait, isSquare, isLight, headline, primaryColor, headlineTextColor, subHeadlineTextColor, isArabic, motionData } = ctx;

    const featureCards = Array.isArray(motionData?.featureCards) && motionData.featureCards.length > 0
      ? motionData.featureCards
      : [
          {
            icon: '⚡',
            title: isArabic ? 'سرعة فائقة' : 'Subpixel Speed',
            description: isArabic ? 'توليد ومونتاج احترافي في ثوانٍ بالذكاء الاصطناعي' : 'Real-time composition rendered on WebGPU'
          },
          {
            icon: '🎯',
            title: isArabic ? 'دقة متناهية' : 'Frame-Accurate',
            description: isArabic ? 'مزامنة دقيقة لكل إطار وصوت وتأثير حركي' : 'Deterministic timeline and audio synchronization'
          },
          {
            icon: '🛡️',
            title: isArabic ? 'تحكم كامل' : 'Full Control',
            description: isArabic ? 'كل مشهد ونص وحركة قابل للتعديل المباشر' : 'Editable clips, layers and custom parameters'
          },
        ];

    const cardsCount = Math.min(3, featureCards.length);
    const headerY = isPortrait ? 280 : 150;

    elements.push({
      id: 'feature-header-title',
      type: 'text',
      content: headline,
      fontFamily: 'Cairo',
      fontSize: isPortrait ? 48 : 56,
      fontWeight: '900',
      textColor: headlineTextColor,
      textAlign: 'center',
      x: isPortrait ? 60 : 460,
      y: headerY,
      width: isPortrait ? 960 : 1000,
      height: 85,
      zIndex: 2,
      animation: { entrance: { type: 'slideDown', startTime: 0.0, duration: 0.45, easing: 'easeOutQuad' } },
    });

    if (isPortrait) {
      const cardHeight = 360;
      const startY = 460;
      featureCards.slice(0, 3).forEach((fc: any, cIdx: number) => {
        const cardY = startY + cIdx * (cardHeight + 40);
        const cardStart = cIdx === 0
          ? 0.25
          : (cIdx === 1 ? Math.max(1.8, Math.min(3.2, (ctx.duration || 8) * 0.32)) : Math.max(3.6, Math.min(6.0, (ctx.duration || 8) * 0.62)));
        elements.push(
          {
            id: `card-${cIdx + 1}`,
            type: 'card',
            x: 100,
            y: cardY,
            width: 880,
            height: cardHeight,
            borderRadius: 20,
            backgroundColor: isLight
              ? '#FFFFFF'
              : (cIdx === 1 ? hexToRgba(primaryColor, 0.08) : 'rgba(255, 255, 255, 0.04)'),
            borderColor: isLight
              ? (cIdx === 1 ? primaryColor : 'rgba(226, 232, 240, 0.9)')
              : (cIdx === 1 ? hexToRgba(primaryColor, 0.35) : 'rgba(255, 255, 255, 0.1)'),
            borderWidth: cIdx === 1 ? 2 : 1.5,
            boxShadow: isLight
              ? (cIdx === 1 ? '0 25px 60px rgba(22, 69, 255, 0.16)' : '0 18px 45px rgba(7, 21, 45, 0.08)')
              : (cIdx === 1 ? `0 20px 45px ${hexToRgba(primaryColor, 0.3)}` : '0 20px 40px rgba(0, 0, 0, 0.4)'),
            zIndex: 2,
            animation: {
              entrance: { type: 'pop', startTime: cardStart, duration: 0.5, easing: 'easeOutBack' },
              continuous: { type: 'float', duration: 3.5 + cIdx * 0.4, intensity: 4 },
            },
          },
          {
            id: `card-${cIdx + 1}-icon`,
            type: 'text',
            content: fc.icon || '✨',
            fontSize: 48,
            x: 160,
            y: cardY + 40,
            width: 70,
            height: 70,
            zIndex: 3,
          },
          {
            id: `card-${cIdx + 1}-title`,
            type: 'text',
            content: fc.title,
            fontSize: 32,
            fontWeight: '800',
            textColor: cIdx === 1 ? primaryColor : headlineTextColor,
            x: 260,
            y: cardY + 45,
            width: 660,
            height: 50,
            textAlign: 'left',
            zIndex: 3,
          },
          {
            id: `card-${cIdx + 1}-desc`,
            type: 'text',
            content: fc.description,
            fontSize: 24,
            fontWeight: '500',
            textColor: subHeadlineTextColor,
            lineHeight: 1.5,
            x: 160,
            y: cardY + 130,
            width: 760,
            height: 180,
            textAlign: 'left',
            zIndex: 3,
          }
        );
      });
    } else {
      const cardWidth = isSquare ? 290 : 440;
      const cardHeight = isSquare ? 400 : 460;
      const cardY = isSquare ? 300 : 310;
      const totalCardsWidth = cardsCount * cardWidth + (cardsCount - 1) * (isSquare ? 40 : 60);
      const startX = (width - totalCardsWidth) / 2;

      featureCards.slice(0, 3).forEach((fc: any, cIdx: number) => {
        const cardX = startX + cIdx * (cardWidth + (isSquare ? 40 : 60));
        const cardStart = cIdx === 0
          ? 0.25
          : (cIdx === 1 ? Math.max(1.8, Math.min(3.2, (ctx.duration || 8) * 0.32)) : Math.max(3.6, Math.min(6.0, (ctx.duration || 8) * 0.62)));
        elements.push(
          {
            id: `card-${cIdx + 1}`,
            type: 'card',
            x: cardX,
            y: cardY,
            width: cardWidth,
            height: cardHeight,
            borderRadius: 20,
            backgroundColor: isLight
              ? '#FFFFFF'
              : (cIdx === 1 ? hexToRgba(primaryColor, 0.08) : 'rgba(255, 255, 255, 0.04)'),
            borderColor: isLight
              ? (cIdx === 1 ? primaryColor : 'rgba(226, 232, 240, 0.95)')
              : (cIdx === 1 ? hexToRgba(primaryColor, 0.35) : 'rgba(255, 255, 255, 0.1)'),
            borderWidth: cIdx === 1 ? 2.5 : 1.5,
            boxShadow: isLight
              ? (cIdx === 1 ? '0 25px 60px rgba(22, 69, 255, 0.16)' : '0 18px 45px rgba(7, 21, 45, 0.08)')
              : (cIdx === 1 ? `0 20px 45px ${hexToRgba(primaryColor, 0.35)}` : '0 20px 40px rgba(0, 0, 0, 0.4)'),
            zIndex: 2,
            animation: {
              entrance: { type: 'pop', startTime: cardStart, duration: 0.5, easing: 'easeOutBack' },
              continuous: { type: 'float', duration: 3.5 + cIdx * 0.4, intensity: 4 },
            },
          },
          {
            id: `card-${cIdx + 1}-icon`,
            type: 'text',
            content: fc.icon || '✨',
            fontSize: 48,
            x: cardX + 35,
            y: cardY + 40,
            width: 60,
            height: 60,
            zIndex: 3,
          },
          {
            id: `card-${cIdx + 1}-title`,
            type: 'text',
            content: fc.title,
            fontSize: isSquare ? 26 : 30,
            fontWeight: '800',
            textColor: cIdx === 1 ? primaryColor : headlineTextColor,
            x: cardX + 35,
            y: cardY + 120,
            width: cardWidth - 70,
            height: 45,
            zIndex: 3,
          },
          {
            id: `card-${cIdx + 1}-desc`,
            type: 'text',
            content: fc.description,
            fontSize: isSquare ? 18 : 22,
            fontWeight: '500',
            textColor: subHeadlineTextColor,
            lineHeight: 1.5,
            x: cardX + 35,
            y: cardY + 185,
            width: cardWidth - 70,
            height: 200,
            zIndex: 3,
          }
        );
      });
    }
  }

  /**
   * Layout 5: Metric Highlight (Stat Counter scaled to 70–80% of scene duration)
   */
  private static buildMetricHighlight(ctx: any): void {
    const { elements, width, isPortrait, isLight, headline, subtitle, badge, primaryColor, headlineTextColor, subHeadlineTextColor, duration, motionData } = ctx;

    const statVal = Number(motionData?.statValue) || 99.8;
    const statSuffix = motionData?.statSuffix || '%';
    const cardW = isPortrait ? 960 : 1000;
    const cardH = isPortrait ? 880 : 680;
    const cardX = (width - cardW) / 2;
    const cardY = isPortrait ? 520 : 200;

    // Counter Duration calibrated to 70-80% of scene duration
    const counterAnimDuration = Math.max(3.0, duration * 0.75);

    elements.push(
      {
        id: 'metric-card-container',
        type: 'card',
        x: cardX,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: isLight ? 'rgba(22, 69, 255, 0.2)' : 'rgba(0, 180, 216, 0.25)',
        borderWidth: 1.5,
        boxShadow: isLight ? '0 25px 50px rgba(7, 21, 45, 0.08)' : '0 30px 60px rgba(0, 0, 0, 0.6)',
        zIndex: 2,
        animation: {
          entrance: { type: 'fade', startTime: 0.0, duration: 0.4, easing: 'easeOutQuad' },
          continuous: { type: 'float', duration: 4.5, intensity: 4 },
        },
      },
      {
        id: 'metric-info-title',
        type: 'text',
        content: (badge || 'REAL-TIME PERFORMANCE GAIN').toUpperCase(),
        fontSize: isPortrait ? 20 : 18,
        fontWeight: '700',
        textColor: primaryColor,
        letterSpacing: 2,
        textAlign: 'center',
        x: cardX + 50,
        y: cardY + 50,
        width: cardW - 100,
        height: 30,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.1, duration: 0.4, easing: 'easeOutQuad' } },
      },
      {
        id: 'metric-counter-number',
        type: 'counter',
        startValue: 0,
        endValue: statVal,
        decimals: statVal % 1 !== 0 ? 1 : 0,
        suffix: statSuffix,
        fontSize: isPortrait ? 100 : 110,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        x: cardX + 50,
        y: cardY + 120,
        width: cardW - 100,
        height: 140,
        zIndex: 3,
        animation: {
          entrance: { type: 'pop', startTime: 0.2, duration: counterAnimDuration, easing: 'easeOutQuad' },
          continuous: { type: 'pulse', duration: 2.8, intensity: 1.03 },
        },
      },
      {
        id: 'counter-caption',
        type: 'text',
        content: headline,
        fontSize: isPortrait ? 26 : 24,
        fontWeight: '600',
        textColor: isLight ? '#334155' : '#FFFFFF',
        textAlign: 'center',
        x: cardX + 50,
        y: cardY + 280,
        width: cardW - 100,
        height: 50,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.35, duration: 0.4, easing: 'easeOutQuad' } },
      },
      {
        id: 'metric-progress-bg',
        type: 'shape',
        shapeType: 'rectangle',
        x: cardX + (cardW - (isPortrait ? 760 : 700)) / 2,
        y: cardY + 370,
        width: isPortrait ? 760 : 700,
        height: 16,
        borderRadius: 8,
        backgroundColor: isLight ? 'rgba(7, 21, 45, 0.08)' : 'rgba(255, 255, 255, 0.1)',
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.25, duration: 0.3, easing: 'easeOutQuad' } },
      },
      {
        id: 'metric-progress-fill',
        type: 'progressBar',
        progressValue: 100,
        borderRadius: 8,
        backgroundColor: primaryColor,
        x: cardX + (cardW - (isPortrait ? 760 : 700)) / 2,
        y: cardY + 370,
        width: isPortrait ? 760 : 700,
        height: 16,
        zIndex: 4,
        animation: {
          entrance: { type: 'scaleX', startTime: 0.35, duration: counterAnimDuration, easing: 'easeOutQuad' },
        },
      },
      {
        id: 'metric-footer-note',
        type: 'text',
        content: subtitle,
        fontSize: 18,
        fontWeight: '400',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        x: cardX + 50,
        y: cardY + 430,
        width: cardW - 100,
        height: 60,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.55, duration: 0.4, easing: 'easeOutQuad' } },
      }
    );
  }

  /**
   * Layout 6: Workflow Steps (Step 1 -> Step 2 -> Step 3)
   */
  private static buildWorkflowSteps(ctx: any): void {
    const { elements, width, isPortrait, isLight, headline, primaryColor, headlineTextColor, subHeadlineTextColor, isArabic } = ctx;

    const steps = [
      { num: '01', title: isArabic ? 'اكتب فكرتك' : 'Write Idea', desc: isArabic ? 'أدخل النص أو الفكرة أو الرابط' : 'Input prompt or creative brief' },
      { num: '02', title: isArabic ? 'صمم بالذكاء' : 'AI Directs', desc: isArabic ? 'تخطيط المشاهد والموشن والتعليق' : 'Automatic scenes, motion & audio' },
      { num: '03', title: isArabic ? 'صدّر بجودة' : 'Export GPU', desc: isArabic ? 'تصدير فوري وتحكم كامل في التايم لاين' : 'Full native project & fast render' },
    ];

    const headerY = isPortrait ? 280 : 160;
    elements.push({
      id: 'workflow-header',
      type: 'text',
      content: headline,
      fontFamily: 'Cairo',
      fontSize: isPortrait ? 44 : 52,
      fontWeight: '800',
      textColor: headlineTextColor,
      textAlign: 'center',
      x: isPortrait ? 60 : 260,
      y: headerY,
      width: isPortrait ? 960 : 1400,
      height: 80,
      zIndex: 2,
      animation: { entrance: { type: 'slideDown', startTime: 0.0, duration: 0.45, easing: 'easeOutQuad' } },
    });

    if (isPortrait) {
      const stepH = 280;
      const startY = 440;
      steps.forEach((s, idx) => {
        const stepY = startY + idx * (stepH + 40);
        const stepStart = idx === 0
          ? 0.2
          : (idx === 1 ? Math.max(1.8, Math.min(3.2, (ctx.duration || 8) * 0.32)) : Math.max(3.6, Math.min(6.2, (ctx.duration || 8) * 0.62)));
        elements.push(
          {
            id: `step-card-${idx + 1}`,
            type: 'card',
            x: 100,
            y: stepY,
            width: 880,
            height: stepH,
            borderRadius: 18,
            backgroundColor: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.75)',
            borderColor: idx === 1 ? primaryColor : (isLight ? 'rgba(226, 232, 240, 0.9)' : hexToRgba(primaryColor, 0.2)),
            borderWidth: 1.5,
            zIndex: 2,
            animation: { entrance: { type: 'slideUp', startTime: stepStart, duration: 0.5, easing: 'easeOutBack' } },
          },
          {
            id: `step-num-${idx + 1}`,
            type: 'text',
            content: s.num,
            fontFamily: 'Inter',
            fontSize: 48,
            fontWeight: '900',
            textColor: primaryColor,
            x: 150,
            y: stepY + 40,
            width: 90,
            height: 60,
            zIndex: 3,
          },
          {
            id: `step-title-${idx + 1}`,
            type: 'text',
            content: s.title,
            fontSize: 28,
            fontWeight: '700',
            textColor: headlineTextColor,
            x: 260,
            y: stepY + 45,
            width: 660,
            height: 45,
            zIndex: 3,
          },
          {
            id: `step-desc-${idx + 1}`,
            type: 'text',
            content: s.desc,
            fontSize: 20,
            fontWeight: '400',
            textColor: subHeadlineTextColor,
            x: 260,
            y: stepY + 110,
            width: 660,
            height: 80,
            zIndex: 3,
          }
        );
      });
    } else {
      const stepW = 440;
      const stepH = 460;
      const gap = 50;
      const startX = (width - (stepW * 3 + gap * 2)) / 2;
      const stepY = 320;

      steps.forEach((s, idx) => {
        const stepX = startX + idx * (stepW + gap);
        const stepStart = idx === 0
          ? 0.2
          : (idx === 1 ? Math.max(1.8, Math.min(3.2, (ctx.duration || 8) * 0.32)) : Math.max(3.6, Math.min(6.2, (ctx.duration || 8) * 0.62)));
        elements.push(
          {
            id: `step-card-${idx + 1}`,
            type: 'card',
            x: stepX,
            y: stepY,
            width: stepW,
            height: stepH,
            borderRadius: 20,
            backgroundColor: isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.75)',
            borderColor: idx === 1 ? primaryColor : (isLight ? 'rgba(226, 232, 240, 0.9)' : hexToRgba(primaryColor, 0.2)),
            borderWidth: idx === 1 ? 2.5 : 1.5,
            boxShadow: isLight
              ? (idx === 1 ? '0 25px 60px rgba(22, 69, 255, 0.16)' : '0 20px 45px rgba(7, 21, 45, 0.08)')
              : (idx === 1 ? `0 25px 50px ${hexToRgba(primaryColor, 0.35)}` : '0 20px 40px rgba(0, 0, 0, 0.4)'),
            zIndex: 2,
            animation: {
              entrance: { type: 'pop', startTime: stepStart, duration: 0.5, easing: 'easeOutBack' },
              continuous: { type: 'float', duration: 4.0 + idx * 0.4, intensity: 3 },
            },
          },
          {
            id: `step-num-${idx + 1}`,
            type: 'text',
            content: s.num,
            fontFamily: 'Inter',
            fontSize: 54,
            fontWeight: '900',
            textColor: primaryColor,
            x: stepX + 40,
            y: stepY + 40,
            width: 100,
            height: 60,
            zIndex: 3,
          },
          {
            id: `step-title-${idx + 1}`,
            type: 'text',
            content: s.title,
            fontSize: 28,
            fontWeight: '800',
            textColor: headlineTextColor,
            x: stepX + 40,
            y: stepY + 120,
            width: stepW - 80,
            height: 45,
            zIndex: 3,
          },
          {
            id: `step-desc-${idx + 1}`,
            type: 'text',
            content: s.desc,
            fontSize: 20,
            fontWeight: '400',
            textColor: subHeadlineTextColor,
            lineHeight: 1.45,
            x: stepX + 40,
            y: stepY + 190,
            width: stepW - 80,
            height: 180,
            zIndex: 3,
          }
        );
      });
    }
  }

  /**
   * Layout 7: Kinetic Quote / Impact Statement
   */
  private static buildKineticQuote(ctx: any): void {
    const { elements, width, isPortrait, headline, subtitle, badge, primaryColor, headlineTextColor, subHeadlineTextColor } = ctx;

    const quoteY = isPortrait ? 600 : 320;
    elements.push(
      {
        id: 'quote-mark',
        type: 'text',
        content: '“',
        fontFamily: 'Georgia, serif',
        fontSize: isPortrait ? 120 : 140,
        fontWeight: '900',
        textColor: primaryColor,
        textAlign: 'center',
        x: (width - 200) / 2,
        y: quoteY - 120,
        width: 200,
        height: 100,
        zIndex: 2,
        animation: { entrance: { type: 'pop', startTime: 0.05, duration: 0.5, easing: 'easeOutBack' } },
      },
      {
        id: 'quote-text',
        type: 'text',
        content: headline,
        fontFamily: 'Cairo',
        fontSize: isPortrait ? 44 : 52,
        fontWeight: '800',
        textColor: headlineTextColor,
        textAlign: 'center',
        lineHeight: 1.3,
        x: isPortrait ? 80 : 260,
        y: quoteY,
        width: isPortrait ? 920 : 1400,
        height: 220,
        zIndex: 3,
        animation: {
          entrance: { type: 'slideUp', startTime: 0.15, duration: 0.55, easing: 'easeOutQuad' },
          continuous: { type: 'float', duration: 4.0, intensity: 3 },
        },
      },
      {
        id: 'author-badge',
        type: 'text',
        content: `— ${subtitle || badge || 'Muejam Studio'}`,
        fontSize: isPortrait ? 22 : 24,
        fontWeight: '600',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        x: isPortrait ? 80 : 360,
        y: quoteY + 240,
        width: isPortrait ? 920 : 1200,
        height: 50,
        zIndex: 3,
        animation: { entrance: { type: 'fade', startTime: 0.35, duration: 0.4, easing: 'easeOutQuad' } },
      }
    );
  }

  /**
   * Layout 8: Dedicated Brand Outro Card
   * Implements strict visual hierarchy:
   * 1. Official Logo (centered, crisp)
   * 2. Main title (e.g. "GHAYMAH CLOUD" in bold geometric English)
   * 3. Tagline (e.g. "Build. Deploy. Scale.")
   * 4. One single Arabic CTA button (e.g. "ابدأ مشروعك مع غيمة") - zero duplicate headlines
   * 5. High-contrast official URL badge (e.g. "ghaymah.systems")
   */
  private static buildBrandOutro(ctx: any): void {
    const { elements, isPortrait, isSquare, isLight, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isArabic, logoUrl, websiteUrl, brandName, ctaButtonText } = ctx;

    const resolvedLogoUrl = logoUrl;
    const hasLogo = Boolean(resolvedLogoUrl);

    // Exact content resolution - 100% dynamic & AI-driven
    const mainTitleText = (headline && !headline.includes('http') && headline.length <= 40)
      ? headline
      : (brandName ? brandName.toUpperCase() : (isArabic ? 'العلامة التجارية' : 'BRAND IDENTITY'));
    const taglineText = subtitle || (isArabic ? 'حلول مبتكرة لتنمية أعمالك' : 'Innovative Solutions for Modern Growth');
    const ctaButtonLabel = ctaButtonText || (isArabic ? `ابدأ الآن مع ${brandName || ''}`.trim() : `Get Started with ${brandName || ''}`.trim());
    const displayUrl = websiteUrl || 'example.com';

    // Responsive Coordinates (Centered, Premium, High Legibility)
    const logoX = isPortrait ? 420 : (isSquare ? 440 : 860);
    const logoY = isPortrait ? 480 : (isSquare ? 180 : 160);
    const logoW = isPortrait ? 240 : 200;
    const logoH = isPortrait ? 130 : 110;

    const titleY = isPortrait ? 640 : (isSquare ? 310 : 290);
    const titleSize = isPortrait ? 56 : (isSquare ? 48 : 52);

    const taglineY = isPortrait ? 730 : (isSquare ? 385 : 365);
    const tagSize = isPortrait ? 26 : (isSquare ? 22 : 24);

    const btnX = isPortrait ? 290 : (isSquare ? 300 : 720);
    const btnY = isPortrait ? 840 : (isSquare ? 480 : 450);
    const btnW = isPortrait ? 500 : 480;
    const btnH = isPortrait ? 80 : 74;

    const webY = isPortrait ? 970 : (isSquare ? 590 : 560);
    const webSize = isPortrait ? 28 : (isSquare ? 24 : 26);

    // Staged Step 1 (0.2s): Official Brand Logo reveal (Centered, no corner duplicates)
    if (hasLogo) {
      elements.push({
        id: 'cta-logo',
        type: 'image',
        src: resolvedLogoUrl!,
        mediaUrl: resolvedLogoUrl!,
        content: resolvedLogoUrl!,
        url: resolvedLogoUrl!,
        mediaFit: 'contain',
        objectFit: 'contain',
        x: logoX,
        y: logoY,
        width: logoW,
        height: logoH,
        zIndex: 4,
        animation: {
          entrance: { type: 'pop', startTime: 0.2, duration: 0.55, easing: 'easeOutBack' },
        },
      });
    }

    elements.push(
      // Staged Step 2 (0.6s): Main Title (e.g. "GHAYMAH CLOUD")
      {
        id: 'cta-main-title',
        type: 'text',
        content: mainTitleText,
        fontFamily: 'Cairo',
        fontSize: titleSize,
        fontWeight: '900',
        textColor: '#FFFFFF',
        letterSpacing: 1.5,
        textAlign: 'center',
        x: isPortrait ? 90 : (isSquare ? 80 : 360),
        y: titleY,
        width: isPortrait ? 900 : (isSquare ? 920 : 1200),
        height: 75,
        zIndex: 4,
        animation: { entrance: { type: 'fade', startTime: 0.6, duration: 0.5, easing: 'easeOutQuad' } },
      },
      // Staged Step 3 (0.9s): Tagline ("Build. Deploy. Scale.")
      {
        id: 'cta-tagline',
        type: 'text',
        content: taglineText,
        fontFamily: 'Inter',
        fontSize: tagSize,
        fontWeight: '600',
        textColor: '#94A3B8',
        letterSpacing: 2.5,
        textAlign: 'center',
        x: isPortrait ? 90 : (isSquare ? 80 : 360),
        y: taglineY,
        width: isPortrait ? 900 : (isSquare ? 920 : 1200),
        height: 45,
        zIndex: 4,
        animation: { entrance: { type: 'fade', startTime: 0.9, duration: 0.5, easing: 'easeOutQuad' } },
      },
      // Staged Step 4 (1.4s): Glowing Single Arabic CTA Button
      {
        id: 'cta-button',
        type: 'card',
        x: btnX,
        y: btnY,
        width: btnW,
        height: btnH,
        borderRadius: Math.round(btnH / 2),
        backgroundColor: primaryColor,
        borderColor: isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.5)',
        borderWidth: 2,
        boxShadow: `0 20px 45px ${hexToRgba(primaryColor, 0.45)}`,
        zIndex: 4,
        animation: {
          entrance: { type: 'pop', startTime: 1.4, duration: 0.55, easing: 'easeOutBack' },
          continuous: { type: 'pulse', duration: 2.2, intensity: 1.05 },
        },
      },
      {
        id: 'cta-button-text',
        type: 'text',
        content: ctaButtonLabel,
        fontFamily: 'Cairo',
        fontSize: isPortrait ? 28 : 25,
        fontWeight: '800',
        textColor: '#FFFFFF',
        textAlign: 'center',
        x: btnX,
        y: btnY + (isPortrait ? 22 : 18),
        width: btnW,
        height: 40,
        zIndex: 5,
        animation: { entrance: { type: 'fade', startTime: 1.6, duration: 0.3, easing: 'easeOutQuad' } },
      },
      // Staged Step 5 (2.0s): High-Contrast Official URL Badge
      {
        id: 'website-badge',
        type: 'text',
        content: displayUrl,
        fontFamily: 'Inter',
        fontSize: webSize,
        fontWeight: '700',
        textColor: '#38BDF8', // Radiant cyan highlight for maximum readability on obsidian background
        letterSpacing: 1.5,
        textAlign: 'center',
        x: isPortrait ? 140 : (isSquare ? 140 : 460),
        y: webY,
        width: isPortrait ? 800 : (isSquare ? 800 : 1000),
        height: 45,
        zIndex: 4,
        animation: { entrance: { type: 'slideUp', startTime: 2.0, duration: 0.5, easing: 'easeOutQuad' } },
      }
    );
  }
}
