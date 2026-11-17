/**
 * Muejam Studio — Remotion Integration (Phase 1 POC)
 *
 * Deterministic Adapter: MotionGraphicsDocument -> Remotion Composition Props
 *
 * Preserves canonical MotionGraphicsDocument as single source of truth.
 * Translates time (seconds) to discrete frames, precomputes bounding boxes,
 * layer order, and animation keyframe bounds.
 */

import { MotionGraphicsDocument, MotionElement } from '../../lib/motion-graphics/types';
import {
  RemotionAdapterResult,
  RemotionCompositionConfig,
  AdaptedRemotionElement,
  RemotionMotionGraphicsProps,
} from '../types';

export class MotionGraphicsToRemotionAdapter {
  private static readonly DEFAULT_FPS = 30;
  private static readonly DEFAULT_WIDTH = 1920;
  private static readonly DEFAULT_HEIGHT = 1080;

  /**
   * Pure deterministic conversion from MotionGraphicsDocument to Remotion Props.
   */
  public static adapt(
    doc: MotionGraphicsDocument,
    overrideFps?: number
  ): RemotionAdapterResult {
    const fps = overrideFps || doc.fps || this.DEFAULT_FPS;
    const width = doc.width || this.DEFAULT_WIDTH;
    const height = doc.height || this.DEFAULT_HEIGHT;
    const durationSeconds = Math.max(0.5, doc.duration || 5.0);
    const durationInFrames = Math.max(1, Math.round(durationSeconds * fps));

    const config: RemotionCompositionConfig = {
      id: doc.id || `remotion_comp_${Date.now()}`,
      width,
      height,
      fps,
      durationInFrames,
      durationInSeconds: durationSeconds,
    };

    const unsupportedFeatures: string[] = [];
    const adaptedElements: AdaptedRemotionElement[] = [];

    // Sort elements by zIndex ascending for deterministic layer composition
    const sorted = [...(doc.elements || [])].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

    for (const el of sorted) {
      // Validate supported element types
      if (el.type === 'waveform') {
        unsupportedFeatures.push(`Element '${el.id}' (${el.type}): Audio waveform visualizer mapped to static proxy in POC.`);
      }

      // Time conversion to frame numbers
      const startSec = el.startTime !== undefined ? el.startTime : 0;
      const elDurationSec = el.duration !== undefined ? el.duration : durationSeconds - startSec;

      const startFrame = Math.max(0, Math.round(startSec * fps));
      const elDurationFrames = Math.max(1, Math.round(elDurationSec * fps));
      const endFrame = Math.min(durationInFrames, startFrame + elDurationFrames);

      // Coordinate scaling if percent-based
      let x = el.x;
      let y = el.y;
      let w = el.width;
      let h = el.height;

      if (el.coordinateSpace === 'percent') {
        x = (el.x / 100) * width;
        y = (el.y / 100) * height;
        w = (el.width / 100) * width;
        h = (el.height / 100) * height;
      }

      // Base CSS styles
      const style: React.CSSProperties = {
        position: 'absolute',
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
        zIndex: el.zIndex || 1,
        borderRadius: el.borderRadius ? `${el.borderRadius}px` : undefined,
        backgroundColor: el.backgroundColor || undefined,
        borderColor: el.borderColor || undefined,
        borderWidth: el.borderWidth ? `${el.borderWidth}px` : undefined,
        borderStyle: el.borderWidth ? 'solid' : undefined,
        boxShadow: el.boxShadow || undefined,
        color: el.textColor || undefined,
        fontSize: el.fontSize ? `${el.fontSize}px` : undefined,
        fontWeight: el.fontWeight || undefined,
        fontFamily: el.fontFamily || 'Cairo, Inter, sans-serif',
        textAlign: (el.textAlign as any) || undefined,
        lineHeight: el.lineHeight ? `${el.lineHeight}` : undefined,
        display: 'flex',
        alignItems: el.type === 'badge' ? 'center' : (el.textAlign === 'center' ? 'center' : 'flex-start'),
        justifyContent: el.textAlign === 'center' ? 'center' : 'flex-start',
        overflow: 'hidden',
        boxSizing: 'border-box',
        direction: 'ltr',
        transformOrigin: 'center center',
        whiteSpace: 'pre-line',
      };

      adaptedElements.push({
        id: el.id,
        type: el.type,
        startFrame,
        endFrame,
        durationInFrames: elDurationFrames,
        x,
        y,
        width: w,
        height: h,
        zIndex: el.zIndex || 1,
        opacity: el.opacity !== undefined ? el.opacity : 1.0,
        rawElement: el,
        style,
      });
    }

    const background =
      (doc as any).background ||
      (doc.backgroundType === 'gradient' ? doc.backgroundGradient : doc.backgroundColor) ||
      doc.backgroundGradient ||
      doc.backgroundColor ||
      '#0B0F19';

    const props: RemotionMotionGraphicsProps = {
      document: doc,
      config,
      elements: adaptedElements,
      background,
      layoutId: doc.layoutId,
      metadata: doc.metadata,
    };

    return {
      success: true,
      props,
      config,
      unsupportedFeatures,
      elementCount: adaptedElements.length,
    };
  }
}

