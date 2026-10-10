import { MotionAsset } from '../execution/MotionAssetSchemas';
import { TimelineItemAnimation } from './TimelinePlanSchemas';

export class AnimationPlanner {
  /**
   * Maps motion asset style and type to an animation preset identifier.
   */
  public planAnimation(asset: MotionAsset): TimelineItemAnimation {
    const styleLower = (asset.assetName || '').toLowerCase();

    if (styleLower.includes('pop') || asset.assetType === 'emoji') {
      return { preset: 'Preset("Pop")' };
    }
    if (styleLower.includes('slide') || asset.assetType === 'callouts') {
      return { preset: 'Preset("SlideIn")' };
    }
    if (asset.assetType === 'shapes') {
      return { preset: 'Preset("Fade")' };
    }

    return { preset: 'Preset("ScaleUp")' };
  }
}
