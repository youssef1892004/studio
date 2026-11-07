/**
 * GPU Export Preflight Capability Guardrail
 *
 * Authoritative pure function that inspects a CanonicalComposition to determine
 * whether it can be safely and accurately rendered by the WebCodecs + WebGPU accelerated pipeline.
 *
 * Invariant:
 * - Pure function (zero side-effects)
 * - Returns clear, actionable reasons if a composition is unsupported
 * - Triggers graceful fallback to FFmpeg WASM if any feature is unsupported or unverified
 */

import { CanonicalComposition, CanonicalLayer } from './types';

export interface GpuExportAuditResult {
  readonly isSupported: boolean;
  readonly reasons: readonly string[];
  readonly unsupportedLayerIds: readonly string[];
}

export function auditCompositionForGpuExport(
  composition: CanonicalComposition
): GpuExportAuditResult {
  const reasons: string[] = [];
  const unsupportedLayerIds: string[] = [];

  if (!composition) {
    return {
      isSupported: false,
      reasons: ['Composition snapshot is null or undefined'],
      unsupportedLayerIds: [],
    };
  }

  // 1. Composition Dimensions & Timing Invariants
  if (composition.width <= 0 || composition.height <= 0) {
    reasons.push(`Invalid composition dimensions: ${composition.width}x${composition.height}`);
  }

  if (composition.width % 2 !== 0 || composition.height % 2 !== 0) {
    reasons.push(
      `Hardware H.264 encoders require even dimensions: got ${composition.width}x${composition.height}`
    );
  }

  if (!Number.isFinite(composition.fps) || composition.fps <= 0) {
    reasons.push(`Invalid composition FPS: ${composition.fps}`);
  }

  if (composition.durationFrames <= 0) {
    reasons.push(`Composition has no active frames (durationFrames: ${composition.durationFrames})`);
  }

  // Supported layer types on the WebCodecs GPU Compositor path
  const SUPPORTED_VISUAL_TYPES = new Set(['video', 'scene', 'image', 'text', 'subtitle']);

  // 2. Visual Layers Audit
  for (const layer of composition.layers) {
    if (!SUPPORTED_VISUAL_TYPES.has(layer.type)) {
      reasons.push(`Layer [${layer.id}] has unsupported media type: '${layer.type}'`);
      unsupportedLayerIds.push(layer.id);
      continue;
    }

    // Video / Scene Layer requirements
    if (layer.type === 'scene') {
      if (layer.motionGraphics) {
        if (!layer.motionGraphics.elements || !Array.isArray(layer.motionGraphics.elements)) {
          reasons.push(`Motion Graphics scene [${layer.id}] is missing valid elements array`);
          unsupportedLayerIds.push(layer.id);
        }
      } else if ((layer as any).remotionScene) {
        // Remotion PoC scene capability handling
        const rDoc = (layer as any).remotionScene;
        if (!rDoc || !rDoc.compositionId) {
          reasons.push(`Remotion scene [${layer.id}] is missing valid compositionId`);
          unsupportedLayerIds.push(layer.id);
        }
      } else if (!layer.source?.url) {
        reasons.push(`Scene layer [${layer.id}] has no valid motionGraphics document or source URL`);
        unsupportedLayerIds.push(layer.id);
      }
    } else if (layer.type === 'video') {
      if (!layer.source?.url) {
        reasons.push(`Video layer [${layer.id}] has no valid source URL`);
        unsupportedLayerIds.push(layer.id);
      }
    }

    // Image Layer requirements
    if (layer.type === 'image') {
      const url = layer.source?.url || '';
      if (!url) {
        reasons.push(`Image layer [${layer.id}] has no source URL`);
        unsupportedLayerIds.push(layer.id);
      } else {
        const lowerUrl = url.toLowerCase();
        // Check for animated or unsupported image formats that Canvas2D/createImageBitmap cannot animate frame-accurately
        if (lowerUrl.endsWith('.gif') || lowerUrl.includes('.gif?')) {
          reasons.push(
            `Image layer [${layer.id}] uses animated GIF format, which requires FFmpeg demuxing`
          );
          unsupportedLayerIds.push(layer.id);
        }
      }
    }

    // Text / Subtitle Layer requirements
    if (layer.type === 'text' || layer.type === 'subtitle') {
      if (!layer.textData || typeof layer.textData.content !== 'string') {
        reasons.push(`Text layer [${layer.id}] is missing textData payload`);
        unsupportedLayerIds.push(layer.id);
      }
    }

    // Transform sanity checks
    const tf = layer.transform;
    if (tf) {
      if (!Number.isFinite(tf.x) || !Number.isFinite(tf.y)) {
        reasons.push(`Layer [${layer.id}] has invalid transform position (${tf.x}, ${tf.y})`);
        unsupportedLayerIds.push(layer.id);
      }
      if (tf.scaleX <= 0 || tf.scaleY <= 0) {
        reasons.push(`Layer [${layer.id}] has non-positive scale (${tf.scaleX}, ${tf.scaleY})`);
        unsupportedLayerIds.push(layer.id);
      }
    }
  }

  return {
    isSupported: reasons.length === 0,
    reasons: Object.freeze(reasons),
    unsupportedLayerIds: Object.freeze(unsupportedLayerIds),
  };
}
