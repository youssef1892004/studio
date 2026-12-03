/**
 * Muejam Studio — Dynamic Scene Generation Engine v1 (Public Facade)
 *
 * Orchestrates deterministic procedural scene generation across 6 architectural
 * composition strategies while keeping Scene Generation strictly decoupled from
 * Remotion rendering and Native Timeline state.
 */

import { SceneCompositionBuilder } from './SceneCompositionBuilder';
import { SceneValidation } from './SceneValidation';
import { SceneVariationEngine } from './SceneVariationEngine';
import {
  SCENE_STRATEGIES,
  SceneGenerationRequest,
  SceneGenerationResult,
} from './types';

export class SceneGenerator {
  /**
   * Generates a deterministic, validated MotionGraphicsDocument with genuine
   * layout, visual hierarchy, and motion variation based on seed & inputs.
   */
  public static generate(request: SceneGenerationRequest): SceneGenerationResult {
    const width = Math.max(320, Math.round(request.width || 1920));
    const height = Math.max(320, Math.round(request.height || 1080));
    const fps = Math.max(15, Math.min(60, Math.round(request.fps || 30)));
    const duration = Math.max(3, Math.min(30, Number(request.duration || 10.0)));

    // 1. Resolve deterministic strategy, sub-variant, palette & bilingual content
    const plan = SceneVariationEngine.createVariationPlan({
      ...request,
      width,
      height,
      fps,
      duration,
    });

    // 2. Build dynamic procedural composition document
    const document = SceneCompositionBuilder.buildDocument({
      width,
      height,
      fps,
      duration,
      plan,
    });

    // 3. Validate bounds, timing, overlap collisions, and JSON serializability
    const validation = SceneValidation.validate(document);

    if (!validation.valid) {
      throw new Error(
        `Scene validation failed [${plan.strategyMeta.id}/${plan.variantName}]: ${validation.errors.join(' | ')}`
      );
    }

    return {
      document,
      strategy: plan.strategyMeta.id,
      strategyLabelEn: plan.strategyMeta.labelEn,
      strategyLabelAr: plan.strategyMeta.labelAr,
      variantName: plan.variantName,
      seed: plan.seed,
      seedHash: plan.seedHash,
      validation,
    };
  }

  /**
   * Returns metadata for all available procedural composition strategies.
   */
  public static getAvailableStrategies() {
    return SCENE_STRATEGIES;
  }
}
