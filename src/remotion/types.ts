/**
 * Muejam Studio — Remotion Integration Architecture (Phase 1 POC)
 *
 * Types and contracts bridging canonical MotionGraphicsDocument
 * to Remotion's frame-based composition engine.
 */

import { MotionGraphicsDocument, MotionElement, MotionElementType, CompositionLayoutId } from '../lib/motion-graphics/types';

export interface RemotionCompositionConfig {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
  readonly durationInSeconds: number;
}

export interface AdaptedRemotionElement {
  readonly id: string;
  readonly type: MotionElementType;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly durationInFrames: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly zIndex: number;
  readonly opacity: number;
  readonly rawElement: MotionElement;
  readonly style: React.CSSProperties;
}

export interface RemotionMotionGraphicsProps extends Record<string, unknown> {
  readonly document: MotionGraphicsDocument;
  readonly config: RemotionCompositionConfig;
  readonly elements: AdaptedRemotionElement[];
  readonly background: string;
  readonly layoutId?: CompositionLayoutId;
  readonly metadata?: Record<string, any>;
  readonly props?: RemotionMotionGraphicsProps;
}

export interface RemotionAdapterResult {
  readonly success: boolean;
  readonly props: RemotionMotionGraphicsProps;
  readonly config: RemotionCompositionConfig;
  readonly unsupportedFeatures: string[];
  readonly elementCount: number;
}
