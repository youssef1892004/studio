/**
 * Pre-Export Validator (Phase 6)
 *
 * Strict fail-fast validator that verifies:
 * 1. Canonical Composition geometry and frame boundaries
 * 2. Transform numbers (zero NaN / Infinity, positive scale, [0, 1] opacity)
 * 3. Audio stream boundaries and fade durations
 * 4. Export settings consistency (dimensions, fps, format)
 *
 * Throws ExportEngineError with code EXPORT_VALIDATION_FAILED on any invalid state.
 */

import { CanonicalComposition, CanonicalLayer } from './types';
import { CanonicalExportSettings, ExportEngineError } from './export-types';
import { CompositionValidator } from './validator';

export class ExportValidator {
  /**
   * Validates both CanonicalComposition and CanonicalExportSettings before rendering begins.
   */
  public static validate(
    composition: CanonicalComposition,
    settings?: CanonicalExportSettings
  ): void {
    // 1. Run core composition validation
    const compValidation = CompositionValidator.validate(composition);
    if (!compValidation.isValid) {
      const firstErr = compValidation.errors[0];
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Composition validation failed: [${firstErr.code}] ${firstErr.message}`,
        layerId: firstErr.path,
      });
    }

    // 2. Strict dimension checks
    if (!Number.isInteger(composition.width) || composition.width <= 0) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Composition width must be a positive integer, got ${composition.width}`,
      });
    }

    if (!Number.isInteger(composition.height) || composition.height <= 0) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Composition height must be a positive integer, got ${composition.height}`,
      });
    }

    if (!Number.isFinite(composition.fps) || composition.fps <= 0) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Composition FPS must be a positive finite number, got ${composition.fps}`,
      });
    }

    // 3. Strict layer checks
    for (const layer of composition.layers) {
      this.validateLayer(layer, composition.fps);
    }

    // 4. Validate export settings if provided
    if (settings) {
      if (!Number.isInteger(settings.width) || settings.width <= 0) {
        throw new ExportEngineError({
          code: 'EXPORT_VALIDATION_FAILED',
          stage: 'VALIDATING',
          message: `Export settings width must be a positive integer, got ${settings.width}`,
        });
      }

      if (!Number.isInteger(settings.height) || settings.height <= 0) {
        throw new ExportEngineError({
          code: 'EXPORT_VALIDATION_FAILED',
          stage: 'VALIDATING',
          message: `Export settings height must be a positive integer, got ${settings.height}`,
        });
      }

      if (!Number.isFinite(settings.fps) || settings.fps <= 0) {
        throw new ExportEngineError({
          code: 'EXPORT_VALIDATION_FAILED',
          stage: 'VALIDATING',
          message: `Export settings FPS must be a positive finite number, got ${settings.fps}`,
        });
      }

      if (settings.format !== 'mp4' && settings.format !== 'webm') {
        throw new ExportEngineError({
          code: 'EXPORT_VALIDATION_FAILED',
          stage: 'VALIDATING',
          message: `Unsupported export format: ${settings.format}`,
        });
      }
    }
  }

  private static validateLayer(layer: CanonicalLayer, fps: number): void {
    if (layer.startFrame < 0) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer startFrame cannot be negative: ${layer.startFrame}`,
        layerId: layer.id,
      });
    }

    if (layer.endFrame < layer.startFrame) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer endFrame (${layer.endFrame}) cannot be before startFrame (${layer.startFrame})`,
        layerId: layer.id,
      });
    }

    const tf = layer.transform;
    if (!Number.isFinite(tf.x) || !Number.isFinite(tf.y)) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer transform coordinates must be finite numbers, got (${tf.x}, ${tf.y})`,
        layerId: layer.id,
      });
    }

    if (tf.scaleX <= 0 || tf.scaleY <= 0 || !Number.isFinite(tf.scaleX) || !Number.isFinite(tf.scaleY)) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer scale must be positive finite numbers, got (${tf.scaleX}, ${tf.scaleY})`,
        layerId: layer.id,
      });
    }

    if (tf.opacity < 0 || tf.opacity > 1 || !Number.isFinite(tf.opacity)) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer opacity must be between 0 and 1, got ${tf.opacity}`,
        layerId: layer.id,
      });
    }

    if (!Number.isFinite(tf.rotation)) {
      throw new ExportEngineError({
        code: 'EXPORT_VALIDATION_FAILED',
        stage: 'VALIDATING',
        message: `Layer rotation must be a finite number, got ${tf.rotation}`,
        layerId: layer.id,
      });
    }

    // Audio stream validation
    if (layer.type === 'audio' || layer.type === 'voice' || layer.type === 'music') {
      if (layer.audioData) {
        if (layer.audioData.fadeInFrames < 0 || layer.audioData.fadeOutFrames < 0) {
          throw new ExportEngineError({
            code: 'EXPORT_VALIDATION_FAILED',
            stage: 'VALIDATING',
            message: `Audio fade frames cannot be negative`,
            layerId: layer.id,
          });
        }
      }
    }
  }
}
