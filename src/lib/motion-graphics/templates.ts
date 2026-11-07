/**
 * Muejam Studio — Curated Motion Design Templates Library (Phase 7C)
 *
 * Implements 32 meaningfully distinct, production-grade visual compositions across 4 primary categories:
 * - Category A: Kinetic Typography & Editorial (8 templates)
 * - Category B: Split-Screen & Media Choreography (10 templates)
 * - Category C: Product Presentation & UI Explanations (7 templates)
 * - Category D: Explainer, Infographics & Data (7 templates)
 *
 * Fully deterministic, scrubbable at any timestamp, editable in Timeline, and 100% canvas/GPU export compliant.
 */

import { MotionGraphicsDocument, MotionElement, CompositionLayoutId } from './types';
import { CompositionLayoutBuilders, LayoutBuilderContext } from './composition-builders';

export type MotionTemplateCategory =
  | 'titles'
  | 'split_screen'
  | 'product'
  | 'infographics'
  | 'data'
  | 'outros'
  | 'saas'
  | 'branding';

export interface BuiltinMotionTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: MotionTemplateCategory;
  readonly duration: number;
  readonly defaultDoc: MotionGraphicsDocument;
}

function makeTemplate(
  id: string,
  layoutId: CompositionLayoutId,
  name: string,
  description: string,
  category: MotionTemplateCategory,
  duration: number = 5.0,
  overrides?: Partial<LayoutBuilderContext>
): BuiltinMotionTemplate {
  const elements: MotionElement[] = [];
  const ctx: LayoutBuilderContext = {
    elements,
    width: 1920,
    height: 1080,
    isPortrait: false,
    isSquare: false,
    isLight: false,
    headline: overrides?.headline || name,
    subtitle: overrides?.subtitle || 'Muejam Studio Next-Generation AI Motion Graphics Engine',
    badge: overrides?.badge || '⚡ NEXT-GEN AI ENGINE',
    primaryColor: overrides?.primaryColor || '#00B4D8',
    secondaryColor: overrides?.secondaryColor || '#07152D',
    accentColor: overrides?.accentColor || '#38BDF8',
    headlineTextColor: overrides?.headlineTextColor || '#FFFFFF',
    subHeadlineTextColor: overrides?.subHeadlineTextColor || '#94A3B8',
    badgeBg: overrides?.badgeBg || 'rgba(0, 180, 216, 0.12)',
    badgeBorder: overrides?.badgeBorder || 'rgba(0, 180, 216, 0.4)',
    isArabic: overrides?.isArabic ?? false,
    duration,
    screenshotUrl: overrides?.screenshotUrl,
    logoUrl: overrides?.logoUrl,
    brandName: overrides?.brandName || 'Muejam Studio',
    motionData: overrides?.motionData,
  };

  CompositionLayoutBuilders.build(layoutId, ctx);

  return {
    id,
    name,
    description,
    category,
    duration,
    defaultDoc: {
      version: '1.0',
      id: `doc-${id}`,
      name,
      duration,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      fps: 30,
      layoutId,
      backgroundColor: '#070D18',
      backgroundGradient: 'radial-gradient(ellipse at 50% 20%, #0F2744 0%, #070D18 80%)',
      styleTokens: {
        primaryColor: '#00B4D8',
        accentColor: '#38BDF8',
        backgroundColor: '#070D18',
        textColor: '#FFFFFF',
        fontFamily: 'Inter',
        borderRadius: 16,
      },
      elements,
    },
  };
}

export const BUILTIN_MOTION_TEMPLATES: BuiltinMotionTemplate[] = [
  // =========================================================================
  // CATEGORY A: KINETIC TYPOGRAPHY & EDITORIAL (8 Templates)
  // =========================================================================
  makeTemplate(
    'kinetic-title',
    'kinetic_centered_headline',
    'Kinetic SaaS Title',
    'Dynamic kinetic headline sliding in with glowing pill badge and sleek subtitle',
    'titles',
    5.0,
    {
      badge: '🚀 NEXT-GEN AI VIDEO ENGINE',
      headline: 'Produce High-Impact Motion Graphics In Seconds',
      subtitle: 'Deterministic rendering powered by HTML, CSS & WebGPU Compositing.',
    }
  ),

  makeTemplate(
    'word-progressive-reveal',
    'word_progressive_reveal',
    'Word Progressive Reveal',
    'Rhythmic kinetic word-by-word staggered reveal creating captivating typography cadence',
    'titles',
    5.0,
    {
      headline: 'Craft Stunning Commercials With Pure Code Choreography',
      subtitle: 'Every word timed to voiceover cadence with zero frame drops.',
    }
  ),

  makeTemplate(
    'highlight-keyword-sweep',
    'highlight_keyword_sweep',
    'Highlight Keyword Sweep',
    'High-impact headline featuring an animated colored highlighter sweeping across core focal words',
    'titles',
    5.0,
    {
      headline: 'Transform Any Creative Brief Into A Production Masterpiece',
      subtitle: 'Dynamic color sweep illuminates pivotal selling propositions.',
    }
  ),

  makeTemplate(
    'split-typography-statement',
    'split_typography_statement',
    'Split Typography Statement',
    'Asymmetrical split typographic layout contrasting stark monochrome with electric cyan accents',
    'titles',
    5.0,
    {
      headline: 'THE NEXT EVOLUTION IN VIDEO AUTOMATION',
      subtitle: 'Where natural language prompts instantly become frame-perfect projects.',
    }
  ),

  makeTemplate(
    'stacked-editorial-headline',
    'stacked_editorial_headline',
    'Stacked Editorial Headline',
    'Multi-tier stacked editorial typography with staggered vertical entrance and section tag',
    'titles',
    5.0,
    {
      badge: 'PRO DIRECTORS SUITE',
      headline: 'SCENE-BY-SCENE INTELLIGENCE FOR MOTION CREATORS',
      subtitle: 'Autonomous choreography with granular timeline editability.',
    }
  ),

  makeTemplate(
    'side-accent-statement',
    'side_accent_statement',
    'Side Accent Statement',
    'Purposefully aligned headline flanked by an expanding neon vertical accent bar and kicker badge',
    'titles',
    5.0,
    {
      badge: 'PRECISION MOTION',
      headline: 'Bespoke layouts tailored to every narrative beat.',
      subtitle: 'No more generic slide templates. Real programmatic composition.',
    }
  ),

  makeTemplate(
    'oversized-numeric-statement',
    'oversized_numeric_statement',
    'Oversized Numeric Statement',
    'Massive numerical typographic statement emphasizing benchmark scale or speed advantage',
    'data',
    5.0,
    {
      headline: '10x Faster Video Output Than Traditional After Effects Workflows',
    }
  ),

  makeTemplate(
    'kinetic-quote-trust',
    'kinetic_quote_trust',
    'Kinetic Quote & Trust',
    'Editorial testimonial card featuring oversized quotation glyphs, highlighted praise, and verified speaker badge',
    'titles',
    5.5,
    {
      headline: 'Muejam Studio completely eliminated our motion bottlenecks and tripled our delivery speed.',
      subtitle: 'Creative Director at Global Agency Network',
    }
  ),

  // =========================================================================
  // CATEGORY B: SPLIT-SCREEN & MEDIA CHOREOGRAPHY (10 Templates)
  // =========================================================================
  makeTemplate(
    'split-full-to-bottom-two-thirds',
    'split_full_to_bottom_two_thirds',
    'Full to Bottom 2/3 Split',
    'Canonical Remotion-style transition: full-screen footage at t=0 smoothly shrinks to bottom 62% at 1.2s, revealing upper diagram and animated divider',
    'split_screen',
    6.0,
    {
      headline: 'INTELLIGENT MEDIA CHOREOGRAPHY',
      subtitle: 'Live video playback continues uninterrupted inside its transformed region.',
    }
  ),

  makeTemplate(
    'split-full-to-top-two-thirds',
    'split_full_to_top_two_thirds',
    'Full to Top 2/3 Split',
    'Smooth vertical shrink pushing primary media to the upper 62% canvas while sliding an explanatory panel below',
    'split_screen',
    6.0,
    {
      headline: 'Granular Control Over Every Pixel',
      subtitle: 'Synchronized telemetry and lower-third explanation panels.',
    }
  ),

  makeTemplate(
    'split-vertical-left-panel',
    'split_vertical_left_panel',
    'Vertical Left Panel Split',
    'Asymmetric split placing 62% footage on the right alongside a 38% glassmorphic information card on the left',
    'split_screen',
    5.5,
    {
      headline: 'Autonomous Director Engine',
      subtitle: 'Analyzes visual narrative rhythm, script timing, and brand tokens in real-time.',
    }
  ),

  makeTemplate(
    'split-vertical-right-panel',
    'split_vertical_right_panel',
    'Vertical Right Panel Split',
    'Symmetrical reverse split placing 62% footage on the left alongside a 38% feature breakdown card on the right',
    'split_screen',
    5.5,
    {
      headline: 'WebGPU Native Acceleration',
      subtitle: 'Direct hardware shader compositing with zero frame dropping or buffering.',
    }
  ),

  makeTemplate(
    'split-horizontal-50-50',
    'split_horizontal_50_50',
    'Horizontal 50/50 Split',
    'Symmetrical horizontal split dividing upper and lower screen halves with a glowing cyan divider line',
    'split_screen',
    5.0,
    {
      headline: 'Prompt Input vs Rendered Reality',
    }
  ),

  makeTemplate(
    'split-comparison',
    'split_vertical_50_50_comparison',
    'Vertical Split Comparison',
    'Side-by-side split screen with an animated center divider line comparing legacy methods with Muejam Studio',
    'branding',
    5.5,
    {
      headline: 'Legacy Editing vs Muejam Studio AI',
    }
  ),

  makeTemplate(
    'pip-corner-callout',
    'pip_corner_callout',
    'Picture-in-Picture Inset',
    'Full-bleed video background with an animated floating glassmorphic picture-in-picture card in the upper corner',
    'split_screen',
    5.0,
    {
      headline: 'Live Timeline Execution',
    }
  ),

  makeTemplate(
    'pip-relocating-badge',
    'pip_relocating_badge',
    'PIP Relocating Badge',
    'Center floating card that smoothly interpolates its spatial coordinates and scales into the upper corner',
    'split_screen',
    5.5,
    {
      headline: 'Seamless Spatial Motion Transformations',
    }
  ),

  makeTemplate(
    'three-panel-editorial',
    'three_panel_editorial',
    'Three-Panel Editorial',
    'Three synchronized vertical editorial columns entering with staggered pop motion for multi-faceted showcase',
    'split_screen',
    5.5,
    {
      headline: 'TRIPLE CHANNEL CAPABILITIES',
    }
  ),

  makeTemplate(
    'feature-grid',
    'four_panel_grid',
    'Four-Panel Media Grid',
    '2x2 responsive grid of animated feature and media cards with staggered pop entrances and neon borders',
    'saas',
    5.5,
    {
      headline: 'All-In-One AI Video Creation Platform',
    }
  ),

  // =========================================================================
  // CATEGORY C: PRODUCT PRESENTATION & UI EXPLANATIONS (7 Templates)
  // =========================================================================
  makeTemplate(
    'product-browser-frame',
    'product_browser_frame',
    'Product Browser Window',
    'High-fidelity desktop browser window with macOS control buttons and URL pill framing the product UI',
    'product',
    5.5,
    {
      headline: 'Muejam Studio Next-Generation Web NLE',
      subtitle: 'Multi-track timeline editing with real-time hardware canvas preview.',
    }
  ),

  makeTemplate(
    'product-callout-annotations',
    'product_callout_annotations',
    'Product Callout Annotations',
    'Product screenshot accompanied by pulsing animated callout pin badges highlighting core features',
    'product',
    6.0,
    {
      headline: 'Engineered For Precision Video Editing',
    }
  ),

  makeTemplate(
    'product-feature-zoom',
    'product_feature_zoom',
    'Product Feature Zoom (Ken Burns)',
    'Cinematic Ken Burns pan and zoom focusing smoothly into an interface detail with accent spotlight badge',
    'product',
    5.5,
    {
      headline: 'Deep Dive: AI Director Storyboard Engine',
    }
  ),

  makeTemplate(
    'product-expanding-card',
    'product_expanding_card',
    'Product Expanding Card',
    'Compact centered media card that smoothly expands outward into a full-bleed widescreen showcase',
    'product',
    5.5,
    {
      headline: 'From Concept To Full Screen Experience',
    }
  ),

  makeTemplate(
    'product-layered-depth',
    'product_layered_depth',
    'Product Layered 2D Depth',
    'Layered overlapping UI cards creating isometric depth with staggered entry and glowing cyan accents',
    'product',
    5.5,
    {
      headline: 'Multi-Layered Timeline & Asset Architecture',
    }
  ),

  makeTemplate(
    'product-side-diagram',
    'product_side_diagram',
    'Product Side Diagram',
    'Two-column layout pairing a framed product interface on one side with explanatory process cards on the other',
    'product',
    6.0,
    {
      headline: 'Interactive AI Generation Architecture',
    }
  ),

  makeTemplate(
    'software-workflow-pipeline',
    'software_workflow_pipeline',
    'Software Workflow Pipeline',
    'Illustrative 3-node software pipeline diagram (Brief Input -> AI Director -> Hardware GPU Render) with animated connectors',
    'product',
    6.0,
    {
      headline: 'End-to-End Autonomous Video Pipeline',
    }
  ),

  // =========================================================================
  // CATEGORY D: EXPLAINER, INFOGRAPHICS & DATA (7 Templates)
  // =========================================================================
  makeTemplate(
    'workflow-sequential-steps',
    'workflow_sequential_steps',
    'Workflow Sequential Steps',
    'Three sequential step cards with numbered neon badges and glowing process connector line',
    'infographics',
    5.5,
    {
      headline: 'Three Simple Steps To Professional Videos',
    }
  ),

  makeTemplate(
    'horizontal-process-timeline',
    'horizontal_process_timeline',
    'Horizontal Process Timeline',
    'Horizontal roadmap featuring pulsating milestone nodes, animated connector bar, and descriptive phase cards',
    'infographics',
    5.5,
    {
      headline: 'Production Lifecycle Milestones',
    }
  ),

  makeTemplate(
    'vertical-journey-timeline',
    'vertical_journey_timeline',
    'Vertical Journey Timeline',
    'Vertical milestone journey with animated track line and staggered milestone badges for roadmap storytelling',
    'infographics',
    6.0,
    {
      headline: 'The AI Production Evolution',
    }
  ),

  makeTemplate(
    'metric-counter',
    'metric_counter_progress',
    'Metric Counter & Progress',
    'High-impact animated numeric counter scaled to 70–80% of duration with glowing progress fill bar and proof tags',
    'infographics',
    5.0,
    {
      badge: 'PERFORMANCE BENCHMARK',
      headline: 'Export Render Speed',
    }
  ),

  makeTemplate(
    'comparison-matrix',
    'comparison_matrix',
    'Comparison Matrix',
    'Structured multi-row comparison grid directly evaluating traditional video production vs Muejam Studio AI',
    'data',
    6.0,
    {
      headline: 'Traditional Production vs Muejam Studio AI',
    }
  ),

  makeTemplate(
    'waveform-audio-narration',
    'waveform_audio_narration',
    'Waveform Audio Narration',
    'Dynamic multi-bar audio waveform visualization animated in sync with narration pacing and spoken cadence',
    'data',
    5.0,
    {
      headline: 'Voiceover Cadence & Sound Synchronization',
    }
  ),

  makeTemplate(
    'brand-outro',
    'brand_outro_cta',
    'Brand Outro & Call to Action',
    'Dedicated closing brand card with centered logo, concluding headline, glowing CTA button, and website pill',
    'outros',
    4.0,
    {
      headline: 'Create High-Impact Videos In Seconds',
      subtitle: 'Join thousands of professional creators delivering broadcast content with Muejam Studio.',
    }
  ),
];
