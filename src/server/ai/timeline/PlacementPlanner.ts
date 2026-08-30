import { MotionAsset } from '../execution/MotionAssetSchemas';
import { TimelineItemPlacement } from './TimelinePlanSchemas';

export class PlacementPlanner {
  /**
   * Calculates logical anchor, alignment, safeZone, and normalized coordinates (x, y).
   */
  public planPlacement(asset: MotionAsset, index: number): TimelineItemPlacement {
    switch (asset.assetType) {
      case 'callouts':
        return {
          anchor: 'bottom_third',
          alignment: 'center',
          safeZone: true,
          x: 50,
          y: 75
        };
      case 'stickers':
      case 'emoji':
        return {
          anchor: index % 2 === 0 ? 'top_right' : 'top_left',
          alignment: 'corner',
          safeZone: true,
          x: index % 2 === 0 ? 80 : 20,
          y: 20
        };
      case 'shapes':
        return {
          anchor: 'center',
          alignment: 'background',
          safeZone: false,
          x: 50,
          y: 50
        };
      case 'icons':
      default:
        return {
          anchor: 'center_right',
          alignment: 'side_bar',
          safeZone: true,
          x: 75,
          y: 40
        };
    }
  }
}
