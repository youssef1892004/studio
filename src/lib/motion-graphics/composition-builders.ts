/**
 * Muejam Studio — Composition Layout Library (Phase 7C)
 *
 * Implements 32 meaningfully distinct, production-grade visual compositions across 4 categories:
 * - Category A: Kinetic Typography & Editorial (8 layouts)
 * - Category B: Split-Screen & Media Choreography (10 layouts)
 * - Category C: Product Presentation & UI Explanations (7 layouts)
 * - Category D: Explainer, Infographics & Data (7 layouts)
 *
 * Deterministic, scrubbable, fully editable, and 100% canvas/GPU export compliant.
 */

import { MotionElement, CompositionLayoutId } from './types';
import { ReferenceVideoStyleProfile } from '../director/reference-style-types';

export interface LayoutBuilderContext {
  elements: MotionElement[];
  width: number;
  height: number;
  isPortrait: boolean;
  isSquare: boolean;
  isLight: boolean;
  headline: string;
  subtitle: string;
  badge: string;
  primaryColor: string;
  secondaryColor?: string;
  accentColor?: string;
  headlineTextColor: string;
  subHeadlineTextColor: string;
  badgeBg: string;
  badgeBorder: string;
  isArabic: boolean;
  duration: number;
  screenshotUrl?: string;
  logoUrl?: string;
  brandName?: string;
  isGhaymah?: boolean;
  isMuejam?: boolean;
  websiteUrl?: string;
  ctaButtonText?: string;
  referenceStyleProfile?: ReferenceVideoStyleProfile;
  motionData?: any;
  [key: string]: any;
}

export function hexToRgba(hex?: string, alpha: number = 1.0): string {
  if (!hex || typeof hex !== 'string') return `rgba(2, 132, 199, ${alpha})`;
  const clean = hex.replace('#', '');
  if (clean.length !== 6 && clean.length !== 3) return `rgba(2, 132, 199, ${alpha})`;
  const r = parseInt(clean.length === 3 ? clean[0] + clean[0] : clean.substring(0, 2), 16);
  const g = parseInt(clean.length === 3 ? clean[1] + clean[1] : clean.substring(2, 4), 16);
  const b = parseInt(clean.length === 3 ? clean[2] + clean[2] : clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class CompositionLayoutBuilders {
  /**
   * Main dispatch method mapping any of the 32 composition layouts.
   */
  public static build(layout: CompositionLayoutId, ctx: LayoutBuilderContext): void {
    switch (layout) {
      // Category A: Kinetic Typography & Editorial
      case 'kinetic_centered_headline':
      case 'hero_showcase':
        this.buildKineticCenteredHeadline(ctx);
        break;
      case 'word_progressive_reveal':
        this.buildWordProgressiveReveal(ctx);
        break;
      case 'highlight_keyword_sweep':
        this.buildHighlightKeywordSweep(ctx);
        break;
      case 'split_typography_statement':
        this.buildSplitTypographyStatement(ctx);
        break;
      case 'stacked_editorial_headline':
        this.buildStackedEditorialHeadline(ctx);
        break;
      case 'side_accent_statement':
        this.buildSideAccentStatement(ctx);
        break;
      case 'oversized_numeric_statement':
        this.buildOversizedNumericStatement(ctx);
        break;
      case 'kinetic_quote_trust':
      case 'kinetic_quote':
        this.buildKineticQuoteTrust(ctx);
        break;

      // Category B: Split-Screen & Media Choreography
      case 'split_full_to_bottom_two_thirds':
        this.buildSplitFullToBottomTwoThirds(ctx);
        break;
      case 'split_full_to_top_two_thirds':
        this.buildSplitFullToTopTwoThirds(ctx);
        break;
      case 'split_vertical_left_panel':
        this.buildSplitVerticalLeftPanel(ctx);
        break;
      case 'split_vertical_right_panel':
        this.buildSplitVerticalRightPanel(ctx);
        break;
      case 'split_horizontal_50_50':
        this.buildSplitHorizontal5050(ctx);
        break;
      case 'split_vertical_50_50_comparison':
      case 'split_comparison':
        this.buildSplitVerticalComparison(ctx);
        break;
      case 'pip_corner_callout':
        this.buildPipCornerCallout(ctx);
        break;
      case 'pip_relocating_badge':
        this.buildPipRelocatingBadge(ctx);
        break;
      case 'three_panel_editorial':
        this.buildThreePanelEditorial(ctx);
        break;
      case 'four_panel_grid':
        this.buildFourPanelGrid(ctx);
        break;

      // Category C: Product Presentation & UI Explanations
      case 'product_browser_frame':
      case 'product_walkthrough':
        this.buildProductBrowserFrame(ctx);
        break;
      case 'product_callout_annotations':
        this.buildProductCalloutAnnotations(ctx);
        break;
      case 'product_feature_zoom':
        this.buildProductFeatureZoom(ctx);
        break;
      case 'product_expanding_card':
        this.buildProductExpandingCard(ctx);
        break;
      case 'product_layered_depth':
        this.buildProductLayeredDepth(ctx);
        break;
      case 'product_side_diagram':
        this.buildProductSideDiagram(ctx);
        break;
      case 'software_workflow_pipeline':
        this.buildSoftwareWorkflowPipeline(ctx);
        break;

      // Category D: Explainer, Infographics & Data
      case 'workflow_sequential_steps':
      case 'workflow_steps':
        this.buildWorkflowSequentialSteps(ctx);
        break;
      case 'horizontal_process_timeline':
        this.buildHorizontalProcessTimeline(ctx);
        break;
      case 'vertical_journey_timeline':
        this.buildVerticalJourneyTimeline(ctx);
        break;
      case 'metric_counter_progress':
      case 'metric_highlight':
        this.buildMetricCounterProgress(ctx);
        break;
      case 'comparison_matrix':
        this.buildComparisonMatrix(ctx);
        break;
      case 'waveform_audio_narration':
        this.buildWaveformAudioNarration(ctx);
        break;
      case 'brand_outro_cta':
      case 'brand_outro':
        this.buildBrandOutroCta(ctx);
        break;

      // Feature Grid alias
      case 'feature_grid':
        this.buildFourPanelGrid(ctx);
        break;

      default:
        this.buildKineticCenteredHeadline(ctx);
        break;
    }
  }

  // =========================================================================
  // CATEGORY A: KINETIC TYPOGRAPHY & EDITORIAL (8 Layouts)
  // =========================================================================

  /** Layout 1: Centered Kinetic Headline with Ambient Platform */
  private static buildKineticCenteredHeadline(ctx: LayoutBuilderContext): void {
    const { elements, isPortrait, isSquare, headline, subtitle, badge, primaryColor, headlineTextColor, subHeadlineTextColor, badgeBg, badgeBorder } = ctx;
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
        id: 'sub-headline',
        type: 'text',
        content: subtitle,
        fontFamily: 'Cairo',
        fontSize: isPortrait ? 26 : (isSquare ? 24 : 28),
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        lineHeight: 1.4,
        textAlign: 'center',
        x: isPortrait ? 100 : (isSquare ? 120 : 360),
        y: subY,
        width: isPortrait ? 880 : (isSquare ? 840 : 1200),
        height: 80,
        zIndex: 4,
        animation: { entrance: { type: 'fade', startTime: 0.25, duration: 0.6, easing: 'easeOutQuad' } },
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
        boxShadow: `0 0 35px 8px ${hexToRgba(primaryColor, 0.8)}`,
        zIndex: 3,
        animation: { entrance: { type: 'scaleX', startTime: 0.3, duration: 0.6, easing: 'easeOutQuad' } },
      }
    );
  }

  /** Layout 2: Word-by-Word Progressive Reveal */
  private static buildWordProgressiveReveal(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isLight } = ctx;
    const words = (headline || '').split(' ').slice(0, 8);
    const startY = isPortrait ? 650 : 380;

    elements.push({
      id: 'progressive-badge',
      type: 'badge',
      content: '⚡ KINETIC PROGRESSION',
      x: isPortrait ? 340 : 760,
      y: startY - 80,
      width: 400,
      height: 44,
      borderRadius: 22,
      backgroundColor: hexToRgba(primaryColor, 0.15),
      textColor: primaryColor,
      fontSize: 16,
      fontWeight: '700',
      zIndex: 3,
      animation: { entrance: { type: 'pop', startTime: 0.0, duration: 0.4 } },
    });

    const cardWidth = isPortrait ? 900 : 1300;
    const cardX = isPortrait ? 90 : 310;
    const wordCount = Math.max(1, words.length);

    words.forEach((word, idx) => {
      const stepDelay = 0.1 + idx * 0.15;
      elements.push({
        id: `word-pill-${idx}`,
        type: 'card',
        content: word,
        x: cardX + (idx % 3) * (cardWidth / 3.1),
        y: startY + Math.floor(idx / 3) * 90,
        width: cardWidth / 3.4,
        height: 72,
        borderRadius: 16,
        backgroundColor: idx === wordCount - 1 ? hexToRgba(primaryColor, 0.25) : (isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)'),
        borderColor: idx === wordCount - 1 ? primaryColor : 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: idx === wordCount - 1 ? primaryColor : headlineTextColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 4,
        animation: {
          entrance: { type: 'pop_in', startTime: stepDelay, duration: 0.45, easing: 'easeOutBack' },
        },
      });
    });

    elements.push({
      id: 'progressive-subtitle',
      type: 'text',
      content: subtitle,
      x: isPortrait ? 90 : 360,
      y: startY + Math.ceil(wordCount / 3) * 90 + 30,
      width: isPortrait ? 900 : 1200,
      height: 60,
      fontSize: 24,
      fontWeight: '500',
      textColor: subHeadlineTextColor,
      textAlign: 'center',
      zIndex: 3,
      animation: { entrance: { type: 'fade', startTime: 0.1 + wordCount * 0.15, duration: 0.5 } },
    });
  }

  /** Layout 3: Highlighted Keyword Sweep */
  private static buildHighlightKeywordSweep(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isLight } = ctx;
    const centerY = isPortrait ? 750 : 420;

    elements.push(
      {
        id: 'highlight-bg-plate',
        type: 'card',
        x: isPortrait ? 80 : 260,
        y: centerY - 100,
        width: isPortrait ? 920 : 1400,
        height: 280,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(15, 23, 42, 0.65)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        boxShadow: `0 20px 45px ${hexToRgba(primaryColor, 0.15)}`,
        zIndex: 2,
        animation: { entrance: { type: 'pop', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'highlight-headline',
        type: 'text',
        content: headline,
        x: isPortrait ? 120 : 320,
        y: centerY - 50,
        width: isPortrait ? 840 : 1280,
        height: 120,
        fontSize: isPortrait ? 52 : 64,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        highlightWords: [headline.split(' ')[0], headline.split(' ')[1] || ''],
        highlightColor: hexToRgba(primaryColor, 0.4),
        zIndex: 4,
        animation: {
          entrance: { type: 'text_highlight_sweep', startTime: 0.2, duration: 0.8 },
        },
      },
      {
        id: 'highlight-sub',
        type: 'text',
        content: subtitle,
        x: isPortrait ? 120 : 320,
        y: centerY + 80,
        width: isPortrait ? 840 : 1280,
        height: 60,
        fontSize: 26,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade', startTime: 0.45, duration: 0.5 } },
      }
    );
  }

  /** Layout 4: Large Split Typography Contrast Statement */
  private static buildSplitTypographyStatement(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, isPortrait, isLight } = ctx;
    const centerY = isPortrait ? 700 : 380;
    const parts = headline.split(/[:|•-]/);
    const topText = (parts[0] || headline).trim();
    const defaultBottom = ctx.brandName
      ? (ctx.isArabic ? `${ctx.brandName}` : `${ctx.brandName} Cloud`)
      : (ctx.isArabic ? 'تقنية سحابية متقدمة' : 'Advanced Platform');
    const bottomText = (parts[1] || subtitle || defaultBottom).trim();

    elements.push(
      {
        id: 'split-top-accent',
        type: 'text',
        content: topText,
        x: isPortrait ? 80 : 240,
        y: centerY - 70,
        width: isPortrait ? 920 : 1440,
        height: 90,
        fontSize: isPortrait ? 44 : 54,
        fontWeight: '700',
        textColor: primaryColor,
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'split-divider-line',
        type: 'divider',
        x: isPortrait ? 240 : 660,
        y: centerY + 30,
        width: isPortrait ? 600 : 600,
        height: 3,
        backgroundColor: primaryColor,
        boxShadow: `0 0 20px ${hexToRgba(primaryColor, 0.6)}`,
        zIndex: 3,
        animation: { entrance: { type: 'scalex', startTime: 0.2, duration: 0.5 } },
      },
      {
        id: 'split-bottom-payoff',
        type: 'text',
        content: bottomText,
        x: isPortrait ? 80 : 240,
        y: centerY + 55,
        width: isPortrait ? 920 : 1440,
        height: 110,
        fontSize: isPortrait ? 58 : 72,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.25, duration: 0.5 } },
      }
    );
  }

  /** Layout 5: Stacked 3-Tier Editorial Headlines */
  private static buildStackedEditorialHeadline(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isArabic } = ctx;
    const startX = isPortrait ? 100 : (isArabic ? 1000 : 300);
    const startY = isPortrait ? 600 : 320;

    elements.push(
      {
        id: 'editorial-bar',
        type: 'shape',
        shapeType: 'rectangle',
        x: isArabic ? startX + 620 : startX - 24,
        y: startY,
        width: 6,
        height: 260,
        borderRadius: 3,
        backgroundColor: primaryColor,
        boxShadow: `0 0 25px ${hexToRgba(primaryColor, 0.7)}`,
        zIndex: 3,
        animation: { entrance: { type: 'scaley', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'editorial-tier-1',
        type: 'text',
        content: 'EDITORIAL DISPATCH',
        x: startX,
        y: startY,
        width: 600,
        height: 32,
        fontSize: 16,
        fontWeight: '800',
        textColor: primaryColor,
        letterSpacing: 3,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.1, duration: 0.4 } },
      },
      {
        id: 'editorial-tier-2',
        type: 'text',
        content: headline,
        x: startX,
        y: startY + 45,
        width: 600,
        height: 130,
        fontSize: isPortrait ? 48 : 58,
        fontWeight: '900',
        textColor: headlineTextColor,
        lineHeight: 1.2,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.15, duration: 0.5 } },
      },
      {
        id: 'editorial-tier-3',
        type: 'text',
        content: subtitle,
        x: startX,
        y: startY + 190,
        width: 600,
        height: 60,
        fontSize: 22,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.35, duration: 0.5 } },
      }
    );
  }

  /** Layout 6: Side-Aligned Statement with Moving Indicator */
  private static buildSideAccentStatement(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isArabic } = ctx;
    const startX = isPortrait ? 80 : 360;
    const startY = isPortrait ? 650 : 360;

    elements.push(
      {
        id: 'side-accent-pill',
        type: 'badge',
        content: '✦ KEY INSIGHT',
        x: startX,
        y: startY,
        width: 220,
        height: 40,
        borderRadius: 20,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        textColor: primaryColor,
        fontSize: 14,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.0, duration: 0.4 } },
      },
      {
        id: 'side-headline',
        type: 'text',
        content: headline,
        x: startX,
        y: startY + 60,
        width: isPortrait ? 920 : 1200,
        height: 140,
        fontSize: isPortrait ? 52 : 62,
        fontWeight: '900',
        textColor: headlineTextColor,
        lineHeight: 1.25,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.1, duration: 0.5 } },
      },
      {
        id: 'side-subtitle',
        type: 'text',
        content: subtitle,
        x: startX,
        y: startY + 215,
        width: isPortrait ? 920 : 1200,
        height: 60,
        fontSize: 24,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.3, duration: 0.5 } },
      }
    );
  }

  /** Layout 7: Oversized Numeric Background Typography */
  private static buildOversizedNumericStatement(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait } = ctx;
    const numMatch = headline.match(/\d+[\%xXkKmM]?/) || ['10X'];
    const stat = numMatch[0];
    const centerY = isPortrait ? 750 : 450;

    elements.push(
      {
        id: 'oversized-num-bg',
        type: 'text',
        content: stat,
        x: isPortrait ? 40 : 160,
        y: centerY - 160,
        width: isPortrait ? 1000 : 1600,
        height: 320,
        fontSize: isPortrait ? 240 : 340,
        fontWeight: '900',
        textColor: hexToRgba(primaryColor, 0.12),
        textAlign: 'center',
        zIndex: 1,
        animation: { entrance: { type: 'scale_up', startTime: 0.0, duration: 0.8 } },
      },
      {
        id: 'oversized-headline',
        type: 'text',
        content: headline,
        x: isPortrait ? 80 : 260,
        y: centerY - 40,
        width: isPortrait ? 920 : 1400,
        height: 140,
        fontSize: isPortrait ? 54 : 68,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'pop_in', startTime: 0.2, duration: 0.5 } },
      },
      {
        id: 'oversized-sub',
        type: 'text',
        content: subtitle,
        x: isPortrait ? 100 : 360,
        y: centerY + 110,
        width: isPortrait ? 880 : 1200,
        height: 60,
        fontSize: 26,
        fontWeight: '600',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.4, duration: 0.5 } },
      }
    );
  }

  /** Layout 8: Kinetic Quote with Trust Badges */
  private static buildKineticQuoteTrust(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isLight } = ctx;
    const centerY = isPortrait ? 700 : 420;

    elements.push(
      {
        id: 'quote-box',
        type: 'card',
        x: isPortrait ? 80 : 260,
        y: centerY - 140,
        width: isPortrait ? 920 : 1400,
        height: 320,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(255, 255, 255, 0.9)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.35),
        borderWidth: 1.5,
        boxShadow: `0 20px 40px ${hexToRgba(primaryColor, 0.12)}`,
        zIndex: 2,
        animation: { entrance: { type: 'pop', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'quote-glyph',
        type: 'text',
        content: '“',
        x: isPortrait ? 120 : 320,
        y: centerY - 160,
        width: 100,
        height: 100,
        fontSize: 110,
        fontWeight: '900',
        textColor: primaryColor,
        zIndex: 3,
        animation: { entrance: { type: 'bounce_in', startTime: 0.1, duration: 0.5 } },
      },
      {
        id: 'quote-text',
        type: 'text',
        content: headline,
        x: isPortrait ? 140 : 340,
        y: centerY - 60,
        width: isPortrait ? 800 : 1240,
        height: 140,
        fontSize: isPortrait ? 42 : 52,
        fontWeight: '800',
        textColor: headlineTextColor,
        lineHeight: 1.3,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.2, duration: 0.5 } },
      },
      {
        id: 'quote-author-pill',
        type: 'badge',
        content: subtitle || 'Verified Creator',
        x: isPortrait ? 390 : 760,
        y: centerY + 95,
        width: 400,
        height: 44,
        borderRadius: 22,
        backgroundColor: hexToRgba(primaryColor, 0.18),
        textColor: primaryColor,
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.4, duration: 0.5 } },
      }
    );
  }

  // =========================================================================
  // CATEGORY B: SPLIT-SCREEN & MEDIA CHOREOGRAPHY (10 Layouts)
  // =========================================================================

  /**
   * Layout 9: CANONICAL SPLIT SCREEN (Requirement 4)
   * Starts full-screen, smoothly transforms into bottom two-thirds at t=1.2s,
   * revealing an upper third diagram, headline, badges, and animated divider line!
   */
  private static buildSplitFullToBottomTwoThirds(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, screenshotUrl, isLight } = ctx;

    // 1. Animated Video / Media Slot Element
    // Smoothly shrinks from 100% full screen to bottom 62% region between t=1.2s and t=2.0s
    elements.push({
      id: 'split-media-region',
      type: 'image',
      role: 'main_footage',
      src: screenshotUrl,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      borderRadius: 0,
      mediaFit: 'cover',
      zIndex: 2,
      transformAnimation: {
        startTime: 1.2,
        duration: 0.8,
        easing: 'easeInOutQuad',
        from: { x: 0, y: 0, width: 100, height: 100, borderRadius: 0 },
        to: { x: 4, y: 36, width: 92, height: 60, borderRadius: 18 },
      },
    });

    // 2. Animated Divider Line (appears at t=1.6s)
    elements.push({
      id: 'split-divider',
      type: 'divider',
      x: 80,
      y: 360,
      width: 1760,
      height: 3,
      backgroundColor: primaryColor,
      boxShadow: `0 0 20px ${hexToRgba(primaryColor, 0.8)}`,
      zIndex: 5,
      animation: { entrance: { type: 'scalex', startTime: 1.6, duration: 0.6, easing: 'easeOutQuad' } },
    });

    // 3. Top Reveal Panel: Badge Pill
    elements.push({
      id: 'split-top-badge',
      type: 'badge',
      content: '⚡ SYNCHRONIZED ARCHITECTURE',
      x: isPortrait ? 340 : 760,
      y: 50,
      width: 400,
      height: 46,
      borderRadius: 23,
      backgroundColor: hexToRgba(primaryColor, 0.2),
      borderColor: hexToRgba(primaryColor, 0.4),
      borderWidth: 1.5,
      textColor: primaryColor,
      fontSize: 16,
      fontWeight: '800',
      textAlign: 'center',
      zIndex: 6,
      animation: { entrance: { type: 'pop_in', startTime: 1.5, duration: 0.5, easing: 'easeOutBack' } },
    });

    // 4. Top Reveal Panel: Main Headline
    elements.push({
      id: 'split-top-headline',
      type: 'text',
      content: headline,
      x: isPortrait ? 80 : 200,
      y: 110,
      width: isPortrait ? 920 : 1520,
      height: 90,
      fontSize: isPortrait ? 44 : 54,
      fontWeight: '900',
      textColor: headlineTextColor,
      textAlign: 'center',
      zIndex: 6,
      animation: { entrance: { type: 'slide_in_down', startTime: 1.6, duration: 0.55 } },
    });

    // 5. Top Reveal Panel: Supporting Summary Cards (Left & Right)
    elements.push(
      {
        id: 'split-info-pill-1',
        type: 'card',
        content: '✓ Real-Time GPU Compositor',
        x: isPortrait ? 100 : 380,
        y: 220,
        width: isPortrait ? 400 : 540,
        height: 52,
        borderRadius: 14,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.85)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1,
        textColor: subHeadlineTextColor,
        fontSize: 20,
        fontWeight: '700',
        textAlign: 'center',
        zIndex: 6,
        animation: { entrance: { type: 'slide_in_left', startTime: 1.8, duration: 0.5 } },
      },
      {
        id: 'split-info-pill-2',
        type: 'card',
        content: '✓ 100% Deterministic Timeline',
        x: isPortrait ? 580 : 1000,
        y: 220,
        width: isPortrait ? 400 : 540,
        height: 52,
        borderRadius: 14,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.85)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1,
        textColor: subHeadlineTextColor,
        fontSize: 20,
        fontWeight: '700',
        textAlign: 'center',
        zIndex: 6,
        animation: { entrance: { type: 'slide_in_right', startTime: 1.8, duration: 0.5 } },
      }
    );
  }

  /** Layout 10: Split Full to Top Two-Thirds (Detail Card Below) */
  private static buildSplitFullToTopTwoThirds(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, screenshotUrl, isLight } = ctx;

    elements.push({
      id: 'split-media-top',
      type: 'image',
      role: 'main_footage',
      src: screenshotUrl,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      borderRadius: 0,
      mediaFit: 'cover',
      zIndex: 2,
      transformAnimation: {
        startTime: 1.2,
        duration: 0.8,
        easing: 'easeInOutQuad',
        from: { x: 0, y: 0, width: 100, height: 100, borderRadius: 0 },
        to: { x: 4, y: 4, width: 92, height: 60, borderRadius: 18 },
      },
    });

    elements.push(
      {
        id: 'split-bottom-panel',
        type: 'card',
        x: 80,
        y: 730,
        width: 1760,
        height: 300,
        borderRadius: 22,
        backgroundColor: isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15, 23, 42, 0.88)',
        borderColor: hexToRgba(primaryColor, 0.35),
        borderWidth: 1.5,
        boxShadow: `0 -10px 40px ${hexToRgba(primaryColor, 0.15)}`,
        zIndex: 5,
        animation: { entrance: { type: 'slide_in_up', startTime: 1.5, duration: 0.6 } },
      },
      {
        id: 'split-bottom-headline',
        type: 'text',
        content: headline,
        x: 120,
        y: 770,
        width: 1680,
        height: 80,
        fontSize: 50,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 6,
        animation: { entrance: { type: 'fade_in', startTime: 1.7, duration: 0.5 } },
      },
      {
        id: 'split-bottom-sub',
        type: 'text',
        content: subtitle,
        x: 160,
        y: 870,
        width: 1600,
        height: 60,
        fontSize: 26,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        zIndex: 6,
        animation: { entrance: { type: 'fade_in', startTime: 1.9, duration: 0.5 } },
      }
    );
  }

  /** Layout 11: Vertical Left Panel + Right Media (62% / 38% split) */
  private static buildSplitVerticalLeftPanel(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, screenshotUrl, isLight, isArabic } = ctx;
    const panelX = 80;
    const panelW = 620;
    const mediaX = 740;
    const mediaW = 1100;

    elements.push(
      {
        id: 'vert-left-panel',
        type: 'card',
        x: panelX,
        y: 80,
        width: panelW,
        height: 920,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15, 23, 42, 0.85)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        boxShadow: `0 20px 45px rgba(0,0,0,0.4)`,
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_left', startTime: 0.1, duration: 0.6 } },
      },
      {
        id: 'vert-left-badge',
        type: 'badge',
        content: 'FEATURE SPOTLIGHT',
        x: panelX + 40,
        y: 130,
        width: 260,
        height: 44,
        borderRadius: 22,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        textColor: primaryColor,
        fontSize: 16,
        fontWeight: '800',
        zIndex: 5,
        animation: { entrance: { type: 'pop_in', startTime: 0.25, duration: 0.4 } },
      },
      {
        id: 'vert-left-title',
        type: 'text',
        content: headline,
        x: panelX + 40,
        y: 200,
        width: panelW - 80,
        height: 180,
        fontSize: 48,
        fontWeight: '900',
        textColor: headlineTextColor,
        lineHeight: 1.25,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 5,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.35, duration: 0.5 } },
      },
      {
        id: 'vert-left-sub',
        type: 'text',
        content: subtitle,
        x: panelX + 40,
        y: 400,
        width: panelW - 80,
        height: 160,
        fontSize: 24,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        lineHeight: 1.4,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 5,
        animation: { entrance: { type: 'fade_in', startTime: 0.5, duration: 0.5 } },
      },
      {
        id: 'vert-right-media',
        type: 'image',
        role: 'main_footage',
        src: screenshotUrl,
        x: mediaX,
        y: 80,
        width: mediaW,
        height: 920,
        borderRadius: 24,
        mediaFit: 'cover',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.0, duration: 0.7 } },
      }
    );
  }

  /** Layout 12: Vertical Right Panel + Left Media (Symmetrical Reverse) */
  private static buildSplitVerticalRightPanel(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, screenshotUrl, isLight, isArabic } = ctx;
    const mediaX = 80;
    const mediaW = 1100;
    const panelX = 1220;
    const panelW = 620;

    elements.push(
      {
        id: 'vert-left-media-slot',
        type: 'image',
        role: 'main_footage',
        src: screenshotUrl,
        x: mediaX,
        y: 80,
        width: mediaW,
        height: 920,
        borderRadius: 24,
        mediaFit: 'cover',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_left', startTime: 0.0, duration: 0.7 } },
      },
      {
        id: 'vert-right-panel-card',
        type: 'card',
        x: panelX,
        y: 80,
        width: panelW,
        height: 920,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15, 23, 42, 0.85)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        boxShadow: `0 20px 45px rgba(0,0,0,0.4)`,
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.1, duration: 0.6 } },
      },
      {
        id: 'vert-right-badge-pill',
        type: 'badge',
        content: 'CORE CAPABILITY',
        x: panelX + 40,
        y: 130,
        width: 260,
        height: 44,
        borderRadius: 22,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        textColor: primaryColor,
        fontSize: 16,
        fontWeight: '800',
        zIndex: 5,
        animation: { entrance: { type: 'pop_in', startTime: 0.25, duration: 0.4 } },
      },
      {
        id: 'vert-right-title-text',
        type: 'text',
        content: headline,
        x: panelX + 40,
        y: 200,
        width: panelW - 80,
        height: 180,
        fontSize: 48,
        fontWeight: '900',
        textColor: headlineTextColor,
        lineHeight: 1.25,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 5,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.35, duration: 0.5 } },
      },
      {
        id: 'vert-right-sub-text',
        type: 'text',
        content: subtitle,
        x: panelX + 40,
        y: 400,
        width: panelW - 80,
        height: 160,
        fontSize: 24,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        lineHeight: 1.4,
        textAlign: isArabic ? 'right' : 'left',
        zIndex: 5,
        animation: { entrance: { type: 'fade_in', startTime: 0.5, duration: 0.5 } },
      }
    );
  }

  /** Layout 13: Symmetrical Horizontal 50/50 Split */
  private static buildSplitHorizontal5050(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isLight } = ctx;

    elements.push(
      {
        id: 'hsplit-top-card',
        type: 'card',
        x: 80,
        y: 60,
        width: 1760,
        height: 460,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'hsplit-top-headline',
        type: 'text',
        content: headline,
        x: 120,
        y: 210,
        width: 1680,
        height: 120,
        fontSize: 56,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.2, duration: 0.5 } },
      },
      {
        id: 'hsplit-divider-beam',
        type: 'divider',
        x: 80,
        y: 538,
        width: 1760,
        height: 4,
        backgroundColor: primaryColor,
        boxShadow: `0 0 25px ${hexToRgba(primaryColor, 0.9)}`,
        zIndex: 5,
        animation: { entrance: { type: 'scalex', startTime: 0.2, duration: 0.6 } },
      },
      {
        id: 'hsplit-bottom-card',
        type: 'card',
        x: 80,
        y: 560,
        width: 1760,
        height: 460,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.1, duration: 0.5 } },
      },
      {
        id: 'hsplit-bottom-text',
        type: 'text',
        content: subtitle,
        x: 120,
        y: 720,
        width: 1680,
        height: 100,
        fontSize: 32,
        fontWeight: '600',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.35, duration: 0.5 } },
      }
    );
  }

  /** Layout 14: Side-by-Side Symmetrical Comparison (Before vs. After / Problem vs. Solution) */
  private static buildSplitVerticalComparison(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, subHeadlineTextColor, isLight, isArabic, brandName } = ctx;
    const cardW = 820;
    const cardH = 760;
    const cardY = 240;

    elements.push(
      {
        id: 'comp-header-title',
        type: 'text',
        content: headline,
        x: 100,
        y: 80,
        width: 1720,
        height: 90,
        fontSize: 58,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'comp-card-left',
        type: 'card',
        x: 100,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(254, 242, 242, 0.9)' : 'rgba(30, 20, 25, 0.75)',
        borderColor: 'rgba(239, 68, 68, 0.4)',
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_left', startTime: 0.1, duration: 0.55 } },
      },
      {
        id: 'comp-tag-left',
        type: 'badge',
        content: isArabic ? '❌ الطريقة التقليدية البطيئة' : '❌ TRADITIONAL MANUAL EDITING',
        x: 140,
        y: cardY + 40,
        width: 480,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(239, 68, 68, 0.2)',
        textColor: '#EF4444',
        fontSize: 18,
        fontWeight: '800',
        zIndex: 4,
        animation: { entrance: { type: 'pop_in', startTime: 0.25, duration: 0.4 } },
      },
      {
        id: 'comp-card-right',
        type: 'card',
        x: 1000,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(240, 253, 244, 0.9)' : 'rgba(15, 35, 30, 0.75)',
        borderColor: 'rgba(16, 185, 129, 0.4)',
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.2, duration: 0.55 } },
      },
      {
        id: 'comp-tag-right',
        type: 'badge',
        content: isArabic
          ? (brandName ? `⚡ أداء فائق مع ${brandName}` : '⚡ بنية تحتية متطورة')
          : (brandName ? `⚡ HIGH PERFORMANCE WITH ${brandName.toUpperCase()}` : '⚡ HIGH PERFORMANCE CLOUD AUTOMATION'),
        x: 1040,
        y: cardY + 40,
        width: 480,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(16, 185, 129, 0.2)',
        textColor: '#10B981',
        fontSize: 18,
        fontWeight: '800',
        zIndex: 4,
        animation: { entrance: { type: 'pop_in', startTime: 0.35, duration: 0.4 } },
      }
    );
  }

  /** Layout 15: Picture-in-Picture Corner Callout */
  private static buildPipCornerCallout(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, screenshotUrl, isLight } = ctx;

    // Main Stage Media
    elements.push({
      id: 'pip-main-stage',
      type: 'image',
      role: 'main_footage',
      src: screenshotUrl,
      x: 80,
      y: 80,
      width: 1760,
      height: 920,
      borderRadius: 24,
      mediaFit: 'cover',
      zIndex: 2,
      animation: { entrance: { type: 'fade_in', startTime: 0.0, duration: 0.6 } },
    });

    // Picture-in-Picture Inset in Top-Right
    elements.push(
      {
        id: 'pip-inset-window',
        type: 'card',
        x: 1280,
        y: 120,
        width: 500,
        height: 320,
        borderRadius: 18,
        backgroundColor: isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15, 23, 42, 0.92)',
        borderColor: primaryColor,
        borderWidth: 2,
        boxShadow: `0 20px 45px rgba(0,0,0,0.6)`,
        zIndex: 5,
        animation: { entrance: { type: 'pip_enter', startTime: 0.5, duration: 0.6, easing: 'easeOutBack' } },
      },
      {
        id: 'pip-inset-badge',
        type: 'badge',
        content: '🔴 LIVE WORKSPACE',
        x: 1320,
        y: 150,
        width: 220,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(239, 68, 68, 0.25)',
        textColor: '#EF4444',
        fontSize: 14,
        fontWeight: '800',
        zIndex: 6,
        animation: { entrance: { type: 'fade_in', startTime: 0.7, duration: 0.4 } },
      },
      {
        id: 'pip-inset-text',
        type: 'text',
        content: headline,
        x: 1320,
        y: 220,
        width: 420,
        height: 120,
        fontSize: 28,
        fontWeight: '800',
        textColor: headlineTextColor,
        lineHeight: 1.25,
        zIndex: 6,
        animation: { entrance: { type: 'fade_in', startTime: 0.8, duration: 0.4 } },
      }
    );
  }

  /** Layout 16: Picture-in-Picture Relocating Badge (Center -> Corner) */
  private static buildPipRelocatingBadge(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, isLight } = ctx;

    // Center badge that animates into corner position
    elements.push({
      id: 'pip-relocating-card',
      type: 'card',
      x: 710,
      y: 420,
      width: 500,
      height: 240,
      borderRadius: 20,
      backgroundColor: isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15, 23, 42, 0.88)',
      borderColor: primaryColor,
      borderWidth: 2,
      zIndex: 5,
      transformAnimation: {
        startTime: 1.0,
        duration: 0.8,
        easing: 'easeInOutQuad',
        from: { x: 710, y: 420, width: 500, height: 240 },
        to: { x: 1340, y: 100, width: 480, height: 200 },
      },
    });

    elements.push({
      id: 'pip-main-headline',
      type: 'text',
      content: headline,
      x: 100,
      y: 480,
      width: 1720,
      height: 120,
      fontSize: 60,
      fontWeight: '900',
      textColor: headlineTextColor,
      textAlign: 'center',
      zIndex: 4,
      animation: { entrance: { type: 'slide_in_up', startTime: 1.2, duration: 0.6 } },
    });
  }

  /** Layout 17: Three-Panel Editorial Composition */
  private static buildThreePanelEditorial(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isLight } = ctx;
    const colW = 540;
    const colY = 220;
    const colH = 780;

    elements.push(
      {
        id: 'three-col-title',
        type: 'text',
        content: headline,
        x: 100,
        y: 80,
        width: 1720,
        height: 90,
        fontSize: 58,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      // Column 1
      {
        id: 'col-1-card',
        type: 'card',
        x: 100,
        y: colY,
        width: colW,
        height: colH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_left', startTime: 0.1, duration: 0.5 } },
      },
      // Column 2 (Primary Accent)
      {
        id: 'col-2-card',
        type: 'card',
        x: 690,
        y: colY,
        width: colW,
        height: colH,
        borderRadius: 20,
        backgroundColor: hexToRgba(primaryColor, 0.15),
        borderColor: primaryColor,
        borderWidth: 2,
        boxShadow: `0 20px 45px ${hexToRgba(primaryColor, 0.2)}`,
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.25, duration: 0.5, easing: 'easeOutBack' } },
      },
      // Column 3
      {
        id: 'col-3-card',
        type: 'card',
        x: 1280,
        y: colY,
        width: colW,
        height: colH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.4, duration: 0.5 } },
      }
    );
  }

  /** Layout 18: Four-Panel Responsive Media Grid */
  private static buildFourPanelGrid(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, subHeadlineTextColor, isLight } = ctx;
    const cardW = 840;
    const cardH = 360;
    const row1Y = 220;
    const row2Y = 620;

    elements.push(
      {
        id: 'four-grid-title',
        type: 'text',
        content: headline,
        x: 100,
        y: 70,
        width: 1720,
        height: 80,
        fontSize: 54,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.45 } },
      },
      {
        id: 'grid-card-1',
        type: 'card',
        content: '⚡ Real-Time Engine\nInstant frame evaluation',
        x: 100,
        y: row1Y,
        width: cardW,
        height: cardH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.1, duration: 0.45, easing: 'easeOutBack' } },
      },
      {
        id: 'grid-card-2',
        type: 'card',
        content: '🎬 Kinetic Typography\nArabic RTL native support',
        x: 980,
        y: row1Y,
        width: cardW,
        height: cardH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.35),
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.25, duration: 0.45, easing: 'easeOutBack' } },
      },
      {
        id: 'grid-card-3',
        type: 'card',
        content: '📊 Split Screen Choreography\nDynamic media transformation',
        x: 100,
        y: row2Y,
        width: cardW,
        height: cardH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.35),
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.4, duration: 0.45, easing: 'easeOutBack' } },
      },
      {
        id: 'grid-card-4',
        type: 'card',
        content: '🚀 Hardware GPU Export\nZero-latency MP4 export',
        x: 980,
        y: row2Y,
        width: cardW,
        height: cardH,
        borderRadius: 20,
        backgroundColor: hexToRgba(primaryColor, 0.18),
        borderColor: primaryColor,
        borderWidth: 2,
        textColor: primaryColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.55, duration: 0.45, easing: 'easeOutBack' } },
      }
    );
  }

  // =========================================================================
  // CATEGORY C: PRODUCT PRESENTATION & UI EXPLANATIONS (7 Layouts)
  // =========================================================================

  /** Layout 19: High-Fidelity Desktop Browser Window Framing Product */
  private static buildProductBrowserFrame(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, screenshotUrl, isPortrait } = ctx;
    const winW = isPortrait ? 960 : 1640;
    const winH = isPortrait ? 1300 : 840;
    const winX = isPortrait ? 60 : 140;
    const winY = isPortrait ? 300 : 120;

    // Framed Browser Container with Screenshot or Illustrative Wireframe
    elements.push({
      id: 'product-browser-container',
      type: 'image',
      role: 'ui_screenshot',
      src: screenshotUrl,
      x: winX,
      y: winY,
      width: winW,
      height: winH,
      borderRadius: 18,
      mediaFit: 'contain',
      zIndex: 3,
      animation: { entrance: { type: 'scale_up', startTime: 0.0, duration: 0.6, easing: 'easeOutQuad' } },
    });

    // Top Headline Bar
    elements.push({
      id: 'browser-top-headline',
      type: 'text',
      content: headline,
      x: 100,
      y: winY - 70,
      width: 1720,
      height: 50,
      fontSize: 38,
      fontWeight: '800',
      textColor: headlineTextColor,
      textAlign: 'center',
      zIndex: 5,
      animation: { entrance: { type: 'fade_in', startTime: 0.2, duration: 0.4 } },
    });
  }

  /** Layout 20: Product Screenshot with Animated Callout Badge Pins */
  private static buildProductCalloutAnnotations(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, screenshotUrl, headlineTextColor } = ctx;

    elements.push(
      {
        id: 'annotated-screenshot',
        type: 'image',
        role: 'ui_screenshot',
        src: screenshotUrl,
        x: 180,
        y: 160,
        width: 1560,
        height: 780,
        borderRadius: 20,
        mediaFit: 'contain',
        zIndex: 2,
        animation: { entrance: { type: 'pop_in', startTime: 0.0, duration: 0.5 } },
      },
      // Callout Pin 1: Timeline track annotation
      {
        id: 'callout-pin-1',
        type: 'badge',
        content: '📍 Multi-Track Audio Engine',
        x: 260,
        y: 780,
        width: 320,
        height: 46,
        borderRadius: 23,
        backgroundColor: hexToRgba(primaryColor, 0.9),
        textColor: '#000000',
        fontSize: 16,
        fontWeight: '800',
        zIndex: 5,
        animation: { entrance: { type: 'badge_drop', startTime: 0.5, duration: 0.4, easing: 'easeOutBack' } },
      },
      // Callout Pin 2: Realtime Preview Player
      {
        id: 'callout-pin-2',
        type: 'badge',
        content: '📍 Deterministic 60 FPS Canvas',
        x: 1280,
        y: 280,
        width: 340,
        height: 46,
        borderRadius: 23,
        backgroundColor: hexToRgba('#10B981', 0.9),
        textColor: '#000000',
        fontSize: 16,
        fontWeight: '800',
        zIndex: 5,
        animation: { entrance: { type: 'badge_drop', startTime: 0.75, duration: 0.4, easing: 'easeOutBack' } },
      }
    );
  }

  /** Layout 21: Product Feature Zoom (Ken Burns punch-in) */
  private static buildProductFeatureZoom(ctx: LayoutBuilderContext): void {
    const { elements, headline, screenshotUrl, headlineTextColor } = ctx;

    elements.push({
      id: 'zoom-screenshot',
      type: 'image',
      role: 'ui_screenshot',
      src: screenshotUrl,
      x: 140,
      y: 140,
      width: 1640,
      height: 820,
      borderRadius: 20,
      mediaFit: 'cover',
      zIndex: 2,
      panZoom: { startScale: 1.0, endScale: 1.18, startX: 0, endX: -4, startY: 0, endY: -6 },
    });
  }

  /** Layout 22: Product Expanding Card (60% -> Full width) */
  private static buildProductExpandingCard(ctx: LayoutBuilderContext): void {
    const { elements, headline, screenshotUrl, headlineTextColor } = ctx;

    elements.push({
      id: 'expanding-product-card',
      type: 'image',
      role: 'ui_screenshot',
      src: screenshotUrl,
      x: 384,
      y: 216,
      width: 1152,
      height: 648,
      borderRadius: 24,
      mediaFit: 'contain',
      zIndex: 3,
      transformAnimation: {
        startTime: 1.0,
        duration: 0.8,
        easing: 'easeInOutQuad',
        from: { x: 20, y: 20, width: 60, height: 60, borderRadius: 24 },
        to: { x: 5, y: 10, width: 90, height: 82, borderRadius: 16 },
      },
    });
  }

  /** Layout 23: Product Layered 2.5D Depth */
  private static buildProductLayeredDepth(ctx: LayoutBuilderContext): void {
    const { elements, headline, screenshotUrl, primaryColor, isLight } = ctx;

    elements.push(
      // Back Shadow Card
      {
        id: 'depth-back-card',
        type: 'card',
        x: 180,
        y: 180,
        width: 1560,
        height: 760,
        borderRadius: 24,
        backgroundColor: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(0,0,0,0.6)',
        borderColor: hexToRgba(primaryColor, 0.2),
        borderWidth: 1,
        zIndex: 2,
        animation: { entrance: { type: 'fade_in', startTime: 0.0, duration: 0.5 } },
      },
      // Front Floating Media Window
      {
        id: 'depth-front-screenshot',
        type: 'image',
        role: 'ui_screenshot',
        src: screenshotUrl,
        x: 140,
        y: 140,
        width: 1560,
        height: 760,
        borderRadius: 20,
        mediaFit: 'contain',
        zIndex: 4,
        animation: {
          entrance: { type: 'pop_in', startTime: 0.15, duration: 0.6, easing: 'easeOutBack' },
          continuous: { type: 'float', duration: 4.5, intensity: 6 },
        },
      }
    );
  }

  /** Layout 24: Product Screenshot + Side Explanatory Diagram */
  private static buildProductSideDiagram(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, screenshotUrl, headlineTextColor, isLight } = ctx;

    elements.push(
      // Left 50% Screenshot
      {
        id: 'side-diag-screen',
        type: 'image',
        role: 'ui_screenshot',
        src: screenshotUrl,
        x: 80,
        y: 140,
        width: 860,
        height: 800,
        borderRadius: 20,
        mediaFit: 'contain',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_left', startTime: 0.0, duration: 0.6 } },
      },
      // Right 50% Node Diagram
      {
        id: 'side-diag-panel',
        type: 'card',
        x: 980,
        y: 140,
        width: 860,
        height: 800,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.8)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.15, duration: 0.6 } },
      },
      {
        id: 'diag-title',
        type: 'text',
        content: headline,
        x: 1020,
        y: 180,
        width: 780,
        height: 100,
        fontSize: 44,
        fontWeight: '900',
        textColor: headlineTextColor,
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.35, duration: 0.4 } },
      }
    );
  }

  /** Layout 25: Software Workflow Pipeline (Source -> AI Director -> 4K Output) */
  private static buildSoftwareWorkflowPipeline(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, isArabic, isLight } = ctx;
    const nodeY = 380;
    const nodeW = 460;
    const nodeH = 340;

    elements.push(
      {
        id: 'pipe-header',
        type: 'text',
        content: headline,
        x: 100,
        y: 100,
        width: 1720,
        height: 90,
        fontSize: 58,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      // Node 1: Input Assets
      {
        id: 'pipe-node-1',
        type: 'card',
        content: isArabic ? '📥 المدخلات\nنصوص وسكريبت وصور' : '📥 Input Brief\nScript & Assets',
        x: 120,
        y: nodeY,
        width: nodeW,
        height: nodeH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.15)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 30,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.1, duration: 0.5 } },
      },
      // Beam 1
      {
        id: 'pipe-beam-1',
        type: 'divider',
        x: 580,
        y: nodeY + 160,
        width: 140,
        height: 4,
        backgroundColor: primaryColor,
        boxShadow: `0 0 15px ${hexToRgba(primaryColor, 0.8)}`,
        zIndex: 4,
        animation: { entrance: { type: 'scalex', startTime: 0.3, duration: 0.4 } },
      },
      // Node 2: AI Director (Center Glowing)
      {
        id: 'pipe-node-2',
        type: 'card',
        content: isArabic ? '⚡ المخرج الذكي\nتخطيط موشن متكامل' : '⚡ AI Director\nMotion Architecture',
        x: 730,
        y: nodeY - 20,
        width: 480,
        height: nodeH + 40,
        borderRadius: 24,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        borderColor: primaryColor,
        borderWidth: 2,
        boxShadow: `0 0 45px ${hexToRgba(primaryColor, 0.3)}`,
        textColor: primaryColor,
        fontSize: 32,
        fontWeight: '900',
        textAlign: 'center',
        zIndex: 5,
        animation: { entrance: { type: 'pop_in', startTime: 0.35, duration: 0.55, easing: 'easeOutBack' } },
      },
      // Beam 2
      {
        id: 'pipe-beam-2',
        type: 'divider',
        x: 1210,
        y: nodeY + 160,
        width: 140,
        height: 4,
        backgroundColor: primaryColor,
        boxShadow: `0 0 15px ${hexToRgba(primaryColor, 0.8)}`,
        zIndex: 4,
        animation: { entrance: { type: 'scalex', startTime: 0.55, duration: 0.4 } },
      },
      // Node 3: 4K GPU Export
      {
        id: 'pipe-node-3',
        type: 'card',
        content: isArabic ? '🚀 رندرة فورية\nفيديو 4K نهائي' : '🚀 4K Output\nZero-Latency GPU',
        x: 1360,
        y: nodeY,
        width: nodeW,
        height: nodeH,
        borderRadius: 20,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.15)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 30,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.6, duration: 0.5 } },
      }
    );
  }

  // =========================================================================
  // CATEGORY D: EXPLAINER, INFOGRAPHICS & DATA (7 Layouts)
  // =========================================================================

  /** Layout 26: 3-Step Sequential Workflow Cards */
  private static buildWorkflowSequentialSteps(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isLight } = ctx;
    const cardW = 540;
    const cardY = 320;
    const cardH = 580;

    elements.push(
      {
        id: 'wf-title',
        type: 'text',
        content: headline,
        x: 100,
        y: 80,
        width: 1720,
        height: 90,
        fontSize: 58,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      {
        id: 'wf-step-1',
        type: 'card',
        content: '1️⃣ الفكرة والسكريبت\nPrompt to Storyboard',
        x: 100,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 22,
        backgroundColor: isLight ? 'rgba(255,255,255,0.88)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.1, duration: 0.5 } },
      },
      {
        id: 'wf-step-2',
        type: 'card',
        content: '2️⃣ الإخراج التلقائي\nVoiceover & SFX Audio',
        x: 690,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 22,
        backgroundColor: hexToRgba(primaryColor, 0.18),
        borderColor: primaryColor,
        borderWidth: 2,
        textColor: primaryColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'pop_in', startTime: 0.35, duration: 0.5, easing: 'easeOutBack' } },
      },
      {
        id: 'wf-step-3',
        type: 'card',
        content: '3️⃣ تصدير العتاد\nGPU Ultra-Fast Render',
        x: 1280,
        y: cardY,
        width: cardW,
        height: cardH,
        borderRadius: 22,
        backgroundColor: isLight ? 'rgba(255,255,255,0.88)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.6, duration: 0.5 } },
      }
    );
  }

  /** Layout 27: Horizontal Process Timeline with Pulsing Nodes */
  private static buildHorizontalProcessTimeline(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, isLight } = ctx;
    const lineY = 560;

    elements.push(
      {
        id: 'timeline-header',
        type: 'text',
        content: headline,
        x: 100,
        y: 120,
        width: 1720,
        height: 100,
        fontSize: 60,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.5 } },
      },
      // Connecting Timeline Line
      {
        id: 'timeline-track-line',
        type: 'divider',
        x: 200,
        y: lineY,
        width: 1520,
        height: 6,
        backgroundColor: hexToRgba(primaryColor, 0.4),
        zIndex: 2,
        animation: { entrance: { type: 'scalex', startTime: 0.2, duration: 0.8 } },
      }
    );

    // 4 Milestone Nodes
    const nodeCount = 4;
    const spacing = 1520 / (nodeCount - 1);
    for (let i = 0; i < nodeCount; i++) {
      const nx = 200 + i * spacing;
      elements.push(
        {
          id: `timeline-node-${i}`,
          type: 'shape',
          shapeType: 'circle',
          x: nx - 22,
          y: lineY - 19,
          width: 44,
          height: 44,
          backgroundColor: i === nodeCount - 1 ? primaryColor : (isLight ? '#FFFFFF' : '#0F172A'),
          borderColor: primaryColor,
          borderWidth: 3,
          zIndex: 4,
          animation: {
            entrance: { type: 'pop_in', startTime: 0.2 + i * 0.2, duration: 0.4 },
            continuous: { type: 'pulse', duration: 2.0, intensity: 1.1 },
          },
        },
        {
          id: `timeline-label-${i}`,
          type: 'text',
          content: `Milestone 0${i + 1}`,
          x: nx - 120,
          y: lineY + 40,
          width: 240,
          height: 40,
          fontSize: 20,
          fontWeight: '700',
          textColor: headlineTextColor,
          textAlign: 'center',
          zIndex: 4,
          animation: { entrance: { type: 'fade_in', startTime: 0.35 + i * 0.2, duration: 0.4 } },
        }
      );
    }
  }

  /** Layout 28: Vertical Journey Timeline */
  private static buildVerticalJourneyTimeline(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, isLight } = ctx;
    const startX = 260;
    const cardW = 1200;

    elements.push(
      {
        id: 'vjourney-header',
        type: 'text',
        content: headline,
        x: 100,
        y: 60,
        width: 1720,
        height: 80,
        fontSize: 54,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.45 } },
      },
      // 3 Vertical Milestone Cards
      {
        id: 'vcard-1',
        type: 'card',
        content: 'PHASE 1: Creative Concept\nNatural language script generation',
        x: startX,
        y: 180,
        width: cardW,
        height: 220,
        borderRadius: 18,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.1, duration: 0.5 } },
      },
      {
        id: 'vcard-2',
        type: 'card',
        content: 'PHASE 2: Automated Direction\nTimeline placement & voice synchronization',
        x: startX,
        y: 450,
        width: cardW,
        height: 220,
        borderRadius: 18,
        backgroundColor: hexToRgba(primaryColor, 0.16),
        borderColor: primaryColor,
        borderWidth: 2,
        textColor: primaryColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.35, duration: 0.5 } },
      },
      {
        id: 'vcard-3',
        type: 'card',
        content: 'PHASE 3: Studio Output\nUltra-fast WebGPU rasterization and export',
        x: startX,
        y: 720,
        width: cardW,
        height: 220,
        borderRadius: 18,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 28,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'slide_in_right', startTime: 0.6, duration: 0.5 } },
      }
    );
  }

  /** Layout 29: Animated Metric Counter & Progress Fill */
  private static buildMetricCounterProgress(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isPortrait, isLight } = ctx;
    const centerY = isPortrait ? 700 : 440;
    const statVal = 98;

    elements.push(
      {
        id: 'metric-badge',
        type: 'badge',
        content: '⚡ VERIFIED ACCELERATION',
        x: isPortrait ? 340 : 760,
        y: centerY - 210,
        width: 400,
        height: 48,
        borderRadius: 24,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        textColor: primaryColor,
        fontSize: 16,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.0, duration: 0.45 } },
      },
      {
        id: 'metric-num-counter',
        type: 'counter',
        startValue: 0,
        endValue: statVal,
        suffix: '%',
        x: isPortrait ? 100 : 360,
        y: centerY - 150,
        width: isPortrait ? 880 : 1200,
        height: 180,
        fontSize: isPortrait ? 120 : 150,
        fontWeight: '900',
        textColor: primaryColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'count_up', startTime: 0.1, duration: 2.2, easing: 'easeOutQuad' } },
      },
      {
        id: 'metric-progress-bar',
        type: 'progress_bar',
        progressValue: statVal,
        x: isPortrait ? 140 : 460,
        y: centerY + 60,
        width: isPortrait ? 800 : 1000,
        height: 18,
        borderRadius: 9,
        backgroundColor: primaryColor,
        zIndex: 4,
        animation: { entrance: { type: 'progress_fill', startTime: 0.1, duration: 2.2, easing: 'easeOutQuad' } },
      },
      {
        id: 'metric-headline-label',
        type: 'text',
        content: headline,
        x: isPortrait ? 100 : 360,
        y: centerY + 110,
        width: isPortrait ? 880 : 1200,
        height: 80,
        fontSize: isPortrait ? 38 : 44,
        fontWeight: '800',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.35, duration: 0.5 } },
      }
    );
  }

  /** Layout 30: Comparison Feature Matrix Table */
  private static buildComparisonMatrix(ctx: LayoutBuilderContext): void {
    const { elements, headline, primaryColor, headlineTextColor, isArabic, isLight } = ctx;
    const tableY = 240;
    const rowH = 180;

    elements.push(
      {
        id: 'matrix-title',
        type: 'text',
        content: headline,
        x: 100,
        y: 80,
        width: 1720,
        height: 80,
        fontSize: 56,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_down', startTime: 0.0, duration: 0.45 } },
      },
      // 3 Comparison Rows
      {
        id: 'matrix-row-1',
        type: 'card',
        content: isArabic ? 'سرعة التحرير: 10 أضعاف أسرع مع المحرك الذكي' : 'Production Speed: 10x Faster with AI Engine',
        x: 160,
        y: tableY,
        width: 1600,
        height: rowH,
        borderRadius: 18,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.1, duration: 0.4 } },
      },
      {
        id: 'matrix-row-2',
        type: 'card',
        content: isArabic ? 'مكتبة الموشن: أكثر من 30 قالباً حركياً قابلاً للتخصيص' : 'Motion Library: 30+ Programmable Compositions',
        x: 160,
        y: tableY + 220,
        width: 1600,
        height: rowH,
        borderRadius: 18,
        backgroundColor: hexToRgba(primaryColor, 0.15),
        borderColor: primaryColor,
        borderWidth: 2,
        textColor: primaryColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.3, duration: 0.4 } },
      },
      {
        id: 'matrix-row-3',
        type: 'card',
        content: isArabic ? 'دقة الرندرة: متطابقة 100% بين المعاينة والتصدير' : 'Render Parity: 100% Deterministic GPU Export',
        x: 160,
        y: tableY + 440,
        width: 1600,
        height: rowH,
        borderRadius: 18,
        backgroundColor: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.75)',
        borderColor: hexToRgba(primaryColor, 0.3),
        borderWidth: 1.5,
        textColor: headlineTextColor,
        fontSize: 32,
        fontWeight: '800',
        textAlign: 'center',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.5, duration: 0.4 } },
      }
    );
  }

  /** Layout 31: Animated Waveform and Voiceover Audio Presentation */
  private static buildWaveformAudioNarration(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, subHeadlineTextColor, isLight } = ctx;
    const centerY = 480;

    elements.push(
      {
        id: 'wave-badge',
        type: 'badge',
        content: '🎙️ NEURAL AUDIO SYNCHRONIZATION',
        x: 760,
        y: centerY - 200,
        width: 400,
        height: 48,
        borderRadius: 24,
        backgroundColor: hexToRgba(primaryColor, 0.2),
        textColor: primaryColor,
        fontSize: 16,
        fontWeight: '800',
        zIndex: 3,
        animation: { entrance: { type: 'pop_in', startTime: 0.0, duration: 0.4 } },
      },
      {
        id: 'wave-audio-bars',
        type: 'waveform',
        x: 360,
        y: centerY - 110,
        width: 1200,
        height: 120,
        color: primaryColor,
        zIndex: 4,
        animation: {
          entrance: { type: 'fade_in', startTime: 0.1, duration: 0.5 },
          continuous: { type: 'pulse', duration: 1.8, intensity: 1.2 },
        },
      },
      {
        id: 'wave-headline',
        type: 'text',
        content: headline,
        x: 260,
        y: centerY + 60,
        width: 1400,
        height: 100,
        fontSize: 54,
        fontWeight: '900',
        textColor: headlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'slide_in_up', startTime: 0.2, duration: 0.5 } },
      },
      {
        id: 'wave-sub',
        type: 'text',
        content: subtitle,
        x: 360,
        y: centerY + 180,
        width: 1200,
        height: 60,
        fontSize: 26,
        fontWeight: '500',
        textColor: subHeadlineTextColor,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.4, duration: 0.5 } },
      }
    );
  }

  /** Layout 32: Concluding Brand Outro with Glowing CTA Button */
  private static buildBrandOutroCta(ctx: LayoutBuilderContext): void {
    const { elements, headline, subtitle, primaryColor, headlineTextColor, logoUrl, brandName, websiteUrl, ctaButtonText, isPortrait, isArabic } = ctx;
    const logoY = isPortrait ? 520 : 250;
    const headlineY = isPortrait ? 760 : 470;
    const ctaY = isPortrait ? 1040 : 660;
    const websiteY = isPortrait ? 1160 : 770;

    const resolvedWebsite = websiteUrl || 'example.com';
    const resolvedCta = ctaButtonText || (isArabic ? `🚀 ابدأ الآن مع ${brandName || 'العلامة التجارية'}` : `🚀 Get Started with ${brandName || 'Brand'}`);

    const defaultHeadline = (headline && headline.length <= 50)
      ? headline
      : (isArabic ? (brandName ? `${brandName} — خيارك الأمثل للنمو والابتكار` : 'ابدأ مشروعك اليوم بكل سهولة') : `${brandName || 'Innovative Solutions'} — Scale with Confidence`);

    // Brand Logo
    if (logoUrl) {
      elements.push({
        id: 'outro-logo',
        type: 'image',
        src: logoUrl,
        x: isPortrait ? 420 : 840,
        y: logoY,
        width: 240,
        height: 160,
        mediaFit: 'contain',
        zIndex: 4,
        animation: { entrance: { type: 'pop_in', startTime: 0.0, duration: 0.5, easing: 'easeOutBack' } },
      });
    }

    // Main Punchline Headline
    elements.push({
      id: 'outro-headline',
      type: 'text',
      content: headline || defaultHeadline,
      x: isPortrait ? 80 : 260,
      y: headlineY,
      width: isPortrait ? 920 : 1400,
      height: 140,
      fontSize: isPortrait ? 52 : 62,
      fontWeight: '900',
      textColor: headlineTextColor,
      textAlign: 'center',
      zIndex: 4,
      animation: { entrance: { type: 'slide_in_up', startTime: 0.1, duration: 0.5 } },
    });

    // Glowing Interactive CTA Button
    elements.push(
      {
        id: 'outro-cta-button',
        type: 'card',
        content: resolvedCta,
        x: isPortrait ? 260 : 710,
        y: ctaY,
        width: 500,
        height: 76,
        borderRadius: 38,
        backgroundColor: primaryColor,
        textColor: '#FFFFFF',
        fontSize: 24,
        fontWeight: '800',
        textAlign: 'center',
        boxShadow: `0 0 45px 10px ${hexToRgba(primaryColor, 0.75)}`,
        zIndex: 5,
        animation: {
          entrance: { type: 'pop_in', startTime: 0.25, duration: 0.55, easing: 'easeOutBack' },
          continuous: { type: 'pulse', duration: 2.2, intensity: 1.06 },
        },
      },
      {
        id: 'outro-website-badge',
        type: 'text',
        content: resolvedWebsite,
        x: isPortrait ? 260 : 710,
        y: websiteY,
        width: 500,
        height: 40,
        fontSize: 22,
        fontWeight: '700',
        textColor: hexToRgba(primaryColor, 0.95),
        letterSpacing: 2,
        textAlign: 'center',
        zIndex: 4,
        animation: { entrance: { type: 'fade_in', startTime: 0.45, duration: 0.4 } },
      }
    );
  }
}
