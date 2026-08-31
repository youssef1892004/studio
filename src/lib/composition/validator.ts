/**
 * Strict Runtime Composition Validator
 *
 * Validates Canonical Composition and Layer snapshots against domain invariants.
 * Returns structured validation reports without throwing or silently corrupting state.
 */

import { CanonicalComposition, CanonicalLayer, CanonicalTransform } from './types';

export interface ValidationError {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ValidationWarning {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly ValidationError[];
  readonly warnings: readonly ValidationWarning[];
}

export class CompositionValidator {
  /**
   * Validates a complete Canonical Composition snapshot.
   */
  public static validate(composition: CanonicalComposition): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationWarning[] = [];

    // 1. Composition Header Invariants
    if (!composition.id || typeof composition.id !== 'string') {
      errors.push({ path: 'id', code: 'INVALID_ID', message: 'Composition ID must be a non-empty string.' });
    }

    if (!Number.isInteger(composition.width) || composition.width <= 0) {
      errors.push({
        path: 'width',
        code: 'INVALID_WIDTH',
        message: `Width must be a positive integer. Received: ${composition.width}`,
      });
    }

    if (!Number.isInteger(composition.height) || composition.height <= 0) {
      errors.push({
        path: 'height',
        code: 'INVALID_HEIGHT',
        message: `Height must be a positive integer. Received: ${composition.height}`,
      });
    }

    if (!Number.isFinite(composition.fps) || composition.fps <= 0) {
      errors.push({
        path: 'fps',
        code: 'INVALID_FPS',
        message: `FPS must be a positive number. Received: ${composition.fps}`,
      });
    }

    if (!Number.isInteger(composition.durationFrames) || composition.durationFrames < 0) {
      errors.push({
        path: 'durationFrames',
        code: 'INVALID_DURATION',
        message: `durationFrames must be a non-negative integer. Received: ${composition.durationFrames}`,
      });
    }

    if (!Number.isFinite(composition.pixelAspectRatio) || composition.pixelAspectRatio <= 0) {
      errors.push({
        path: 'pixelAspectRatio',
        code: 'INVALID_PAR',
        message: `pixelAspectRatio must be a positive number. Received: ${composition.pixelAspectRatio}`,
      });
    }

    // 2. Validate Layers
    if (!Array.isArray(composition.layers)) {
      errors.push({ path: 'layers', code: 'INVALID_LAYERS_ARRAY', message: 'Layers must be an array.' });
    } else {
      const seenIds = new Set<string>();

      composition.layers.forEach((layer, idx) => {
        const layerPath = `layers[${idx}]`;
        this.validateLayer(layer, layerPath, errors, warnings, composition.durationFrames);

        if (seenIds.has(layer.id)) {
          warnings.push({
            path: `${layerPath}.id`,
            code: 'DUPLICATE_LAYER_ID',
            message: `Duplicate layer ID detected: "${layer.id}".`,
          });
        }
        seenIds.add(layer.id);
      });
    }

    // 3. Validate Audio Layers
    if (Array.isArray(composition.audioLayers)) {
      composition.audioLayers.forEach((audioLayer, idx) => {
        const audioPath = `audioLayers[${idx}]`;
        this.validateLayer(audioLayer, audioPath, errors, warnings, composition.durationFrames);
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Validates a single Canonical Layer.
   */
  public static validateLayer(
    layer: CanonicalLayer,
    path: string,
    errors: ValidationError[],
    warnings: ValidationWarning[],
    compositionDurationFrames?: number
  ): void {
    if (!layer.id || typeof layer.id !== 'string') {
      errors.push({ path: `${path}.id`, code: 'INVALID_LAYER_ID', message: 'Layer ID must be a non-empty string.' });
    }

    const validTypes = ['video', 'image', 'text', 'subtitle', 'audio', 'voice', 'music', 'scene'];
    if (!validTypes.includes(layer.type)) {
      errors.push({
        path: `${path}.type`,
        code: 'UNSUPPORTED_LAYER_TYPE',
        message: `Unsupported layer type: "${layer.type}". Must be one of: ${validTypes.join(', ')}`,
      });
    }

    // Frame range checks
    if (!Number.isInteger(layer.startFrame) || layer.startFrame < 0) {
      errors.push({
        path: `${path}.startFrame`,
        code: 'INVALID_START_FRAME',
        message: `startFrame must be a non-negative integer. Received: ${layer.startFrame}`,
      });
    }

    if (!Number.isInteger(layer.endFrame) || layer.endFrame < 0) {
      errors.push({
        path: `${path}.endFrame`,
        code: 'INVALID_END_FRAME',
        message: `endFrame must be a non-negative integer. Received: ${layer.endFrame}`,
      });
    }

    if (layer.endFrame < layer.startFrame) {
      errors.push({
        path: `${path}.endFrame`,
        code: 'INVERTED_FRAME_RANGE',
        message: `endFrame (${layer.endFrame}) cannot be less than startFrame (${layer.startFrame}).`,
      });
    }

    if (layer.durationFrames !== layer.endFrame - layer.startFrame) {
      errors.push({
        path: `${path}.durationFrames`,
        code: 'DURATION_MISMATCH',
        message: `durationFrames (${layer.durationFrames}) must equal endFrame (${layer.endFrame}) - startFrame (${layer.startFrame}).`,
      });
    }

    if (compositionDurationFrames !== undefined && layer.endFrame > compositionDurationFrames) {
      warnings.push({
        path: `${path}.endFrame`,
        code: 'LAYER_EXCEEDS_COMPOSITION',
        message: `Layer endFrame (${layer.endFrame}) extends beyond composition duration (${compositionDurationFrames}).`,
      });
    }

    // Transform checks
    if (layer.transform) {
      this.validateTransform(layer.transform, `${path}.transform`, errors);
    } else {
      errors.push({ path: `${path}.transform`, code: 'MISSING_TRANSFORM', message: 'Transform is required for all layers.' });
    }

    // Text data checks
    if (layer.type === 'text' || layer.type === 'subtitle') {
      if (!layer.textData || typeof layer.textData.content !== 'string') {
        errors.push({
          path: `${path}.textData`,
          code: 'MISSING_TEXT_DATA',
          message: 'Text and subtitle layers must contain textData with a content string.',
        });
      } else if (!Number.isFinite(layer.textData.fontSize) || layer.textData.fontSize <= 0) {
        errors.push({
          path: `${path}.textData.fontSize`,
          code: 'INVALID_FONT_SIZE',
          message: `fontSize must be a positive number. Received: ${layer.textData.fontSize}`,
        });
      }
    }
  }

  /**
   * Validates a Canonical Transform structure.
   */
  public static validateTransform(
    transform: CanonicalTransform,
    path: string,
    errors: ValidationError[]
  ): void {
    const numericFields: (keyof CanonicalTransform)[] = [
      'x', 'y', 'width', 'height', 'scaleX', 'scaleY', 'rotation', 'anchorX', 'anchorY', 'opacity'
    ];

    for (const field of numericFields) {
      const val = transform[field];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        errors.push({
          path: `${path}.${field}`,
          code: 'INVALID_NUMERIC_PROPERTY',
          message: `Property "${field}" must be a finite number. Received: ${val}`,
        });
      }
    }

    if (transform.width < 0 || transform.height < 0) {
      errors.push({
        path: `${path}.dimensions`,
        code: 'NEGATIVE_DIMENSIONS',
        message: `Transform width (${transform.width}) and height (${transform.height}) cannot be negative.`,
      });
    }

    if (transform.opacity < 0 || transform.opacity > 1) {
      errors.push({
        path: `${path}.opacity`,
        code: 'OUT_OF_RANGE_OPACITY',
        message: `Opacity must be clamped between 0.0 and 1.0. Received: ${transform.opacity}`,
      });
    }

    if (transform.anchorX < 0 || transform.anchorX > 1 || transform.anchorY < 0 || transform.anchorY > 1) {
      errors.push({
        path: `${path}.anchor`,
        code: 'OUT_OF_RANGE_ANCHOR',
        message: `Anchor points must be in normalized [0.0, 1.0] range. Received: (${transform.anchorX}, ${transform.anchorY})`,
      });
    }
  }
}
