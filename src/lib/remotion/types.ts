/**
 * Muejam Studio - Remotion Integration Proof of Concept (Phase 7A)
 * Versioned, JSON-serializable Scene Document & Parameter Contracts
 */

export type RemotionSchemaVersion = '1.0.0';

export type RemotionCompositionId =
  | 'saas_promotion'
  | 'kinetic_quote'
  | 'product_showcase';

export interface RemotionStyleTokens {
  primaryColor: string;       // e.g. '#00B4D8'
  secondaryColor: string;     // e.g. '#0077B6'
  accentColor: string;        // e.g. '#00F5D4'
  backgroundColor: string;    // e.g. '#070F1E'
  cardBackgroundColor: string;// e.g. 'rgba(255, 255, 255, 0.05)'
  textColor: string;          // e.g. '#FFFFFF'
  subtextColor: string;       // e.g. '#94A3B8'
  fontFamily: string;         // e.g. 'Cairo, sans-serif'
  borderRadius: number;       // e.g. 16
}

export interface RemotionFeatureCard {
  id: string;
  icon: 'sparkles' | 'zap' | 'shield' | 'rocket' | 'chart' | 'video';
  title: string;
  description: string;
  tag?: string;
}

export interface RemotionStatsCounter {
  id: string;
  label: string;
  startValue: number;
  endValue: number;
  suffix: string; // e.g. '%', 'x', 'K', '+'
  decimals?: number;
}

export interface RemotionProgressBar {
  id: string;
  label: string;
  startPercent: number; // 0 - 100
  endPercent: number;   // 0 - 100
}

export interface RemotionCallout {
  id: string;
  badgeText: string;
  headline: string;
  subheadline?: string;
  ctaButtonText?: string;
}

export interface RemotionAssetSlots {
  logoUrl?: string;
  productImageUrl?: string;
  backgroundMediaUrl?: string;
}

export interface RemotionAnimationParams {
  springStiffness?: number; // default: 120
  springDamping?: number;   // default: 14
  cardStaggerFrames?: number; // default: 15
}

/**
 * Validated, JSON-serializable props passed to the Remotion composition.
 * Driven strictly by structured scene data, never arbitrary untrusted code.
 */
export interface RemotionCompositionProps {
  headline: string;
  subheadline: string;
  badgeText: string;
  cards: RemotionFeatureCard[];
  counter: RemotionStatsCounter;
  progress: RemotionProgressBar;
  callout: RemotionCallout;
  styleTokens: RemotionStyleTokens;
  assetSlots: RemotionAssetSlots;
  animationParams?: RemotionAnimationParams;
}

/**
 * Durable Remotion Scene Document attached to a TimelineItem.
 * Serialized in the native project file and project state.
 */
export interface RemotionSceneDocument {
  schemaVersion: RemotionSchemaVersion;
  id: string;
  title: string;
  compositionId: RemotionCompositionId;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  props: RemotionCompositionProps;
  // Rendering Prototype state
  renderedAssetUrl?: string;
  lastRenderedAt?: string;
  renderStatus?: 'idle' | 'rendering' | 'completed' | 'failed';
  renderError?: string;
}
