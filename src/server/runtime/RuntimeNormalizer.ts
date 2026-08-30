import { IRuntimePass, RuntimeContext, PassMode } from './RuntimePipeline';
import { MediaClassifier } from '../../lib/media/MediaClassifier';

export class RuntimeNormalizer implements IRuntimePass<any> {
  public readonly name = 'RuntimeNormalizer';
  public readonly mode: PassMode = 'mutating';
  public readonly priority = 100;

  /**
   * Performs safe auto-fixes on timeline items without fixing fatal data corruptions.
   */
  public process(context: RuntimeContext<any>): RuntimeContext<any> {
    const projectId = context.projectId;
    const packVersion = context.packVersion;

    const normalizedItems = (context.items || []).map((rawItem, idx) => {
      if (!rawItem) return rawItem;

      const item = { ...rawItem };

      // 1. Safe Type Normalization via MediaClassifier
      const classification = MediaClassifier.classify(item, projectId, packVersion);
      if (classification.type !== 'unknown' && classification.type !== 'text') {
        // Fix Media Type Drift: SVG / PNG / WEBP / JPG MUST be 'image', MP4 MUST be 'video'
        if (classification.type === 'image' && item.type !== 'image') {
          item.type = 'image';
        } else if (classification.type === 'video' && item.type !== 'video' && item.type !== 'scene') {
          item.type = 'video';
        } else if (classification.type === 'audio' && item.type !== 'audio' && item.type !== 'music' && item.type !== 'voice') {
          item.type = 'audio';
        }
      }

      // 2. Safe Transform Defaults
      item.transform = {
        x: typeof item.transform?.x === 'number' ? item.transform.x : 50,
        y: typeof item.transform?.y === 'number' ? item.transform.y : 50,
        scale: typeof item.transform?.scale === 'number' ? item.transform.scale : 1,
        rotation: typeof item.transform?.rotation === 'number' ? item.transform.rotation : 0,
        baseWidthPercent: item.transform?.baseWidthPercent,
        baseHeightPercent: item.transform?.baseHeightPercent
      };

      // 3. Safe Opacity Defaults
      if (typeof item.opacity !== 'number' || isNaN(item.opacity)) {
        item.opacity = 1.0;
      }

      // 4. Safe Visible Defaults
      if (typeof item.visible !== 'boolean') {
        item.visible = true;
      }

      // Note: We do NOT fix null assetId/url or negative durations here so Validator can reject them.
      return item;
    });

    return {
      ...context,
      items: normalizedItems
    };
  }
}
