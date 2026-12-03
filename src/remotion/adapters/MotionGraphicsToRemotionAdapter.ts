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
   * Routes remote HTTP/HTTPS URLs through /api/asset-proxy for CORS/Range-safe WebCodecs decoding
   * while leaving local relative URLs, /api/asset-proxy links, data: URIs, and blob: URIs untouched.
   */
  public static resolveBrowserMediaUrl(rawUrl: string): string {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (
      !trimmed ||
      trimmed.startsWith('/') ||
      trimmed.startsWith('data:') ||
      trimmed.startsWith('blob:') ||
      trimmed.includes('/api/asset-proxy')
    ) {
      return trimmed;
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
    }
    return trimmed;
  }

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
      if (el.hidden) {
        continue;
      }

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

      const isRtlElement =
        el.direction === 'rtl' ||
        (el.direction !== 'ltr' && typeof (el.content || el.text) === 'string' && /[\u0600-\u06FF]/.test(el.content || el.text || ''));

      let resolvedJustify: React.CSSProperties['justifyContent'] = 'flex-start';
      if (el.textAlign === 'center') {
        resolvedJustify = 'center';
      } else if (isRtlElement) {
        resolvedJustify = el.textAlign === 'left' ? 'flex-end' : 'flex-start';
      } else {
        resolvedJustify = el.textAlign === 'right' ? 'flex-end' : 'flex-start';
      }

      const bgColor = el.backgroundColor || el.fillColor || undefined;
      const bgStyle = (el as any).background || undefined;
      const borderColor = el.borderColor || el.strokeColor || undefined;
      const borderWidth = el.borderWidth !== undefined ? el.borderWidth : el.strokeWidth;

      const alignVertical =
        (el as any).verticalAlign === 'center' || el.type === 'badge' || el.type === 'counter'
          ? 'center'
          : 'flex-start';

      // Base CSS styles
      const style: React.CSSProperties = {
        position: 'absolute',
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${h}px`,
        zIndex: el.zIndex || 1,
        borderRadius: el.borderRadius ? `${el.borderRadius}px` : undefined,
        backgroundColor: bgStyle ? undefined : bgColor,
        background: bgStyle,
        borderColor,
        borderWidth: borderWidth ? `${borderWidth}px` : undefined,
        borderStyle: borderWidth ? 'solid' : undefined,
        boxShadow: el.boxShadow || undefined,
        filter: el.filter || undefined,
        clipPath: el.clipPath || undefined,
        mixBlendMode: ((el.mixBlendMode || (el as any).mixBlendMode) as any) || undefined,
        pointerEvents: el.type === 'procedural_fx' ? 'none' : undefined,
        color: el.textColor || el.color || undefined,
        fontSize: el.fontSize ? `${el.fontSize}px` : undefined,
        fontWeight: el.fontWeight || undefined,
        fontFamily: el.fontFamily || 'Cairo, Inter, sans-serif',
        textAlign: (el.textAlign as any) || (isRtlElement ? 'right' : 'left'),
        lineHeight: el.lineHeight ? `${el.lineHeight}` : undefined,
        letterSpacing: el.letterSpacing !== undefined ? `${el.letterSpacing}px` : undefined,
        textShadow: el.textShadow || undefined,
        padding: (el as any).padding || undefined,
        display: 'flex',
        alignItems: alignVertical,
        justifyContent: resolvedJustify,
        overflow: 'hidden',
        boxSizing: 'border-box',
        direction: isRtlElement ? 'rtl' : 'ltr',
        transformOrigin: 'center center',
        whiteSpace: 'pre-line',
      };

      let normalizedRawElement = el;
      if (el.type === 'image' || el.type === 'video') {
        const candidateSrc = el.src || el.mediaUrl || el.url || '';
        const proxiedSrc = MotionGraphicsToRemotionAdapter.resolveBrowserMediaUrl(candidateSrc);
        if (proxiedSrc && proxiedSrc !== el.src) {
          normalizedRawElement = { ...el, src: proxiedSrc, mediaUrl: proxiedSrc };
        }
      }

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
        rawElement: normalizedRawElement,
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

