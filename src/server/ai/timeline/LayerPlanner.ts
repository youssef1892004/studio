import { MotionAsset } from '../execution/MotionAssetSchemas';

export interface PlannedLayer {
  trackHint: string;
  layerHint: string;
}

export class LayerPlanner {
  /**
   * Determines trackHint and layerHint for a motion asset category.
   */
  public planLayer(asset: MotionAsset): PlannedLayer {
    switch (asset.assetType) {
      case 'callouts':
        return { trackHint: 'track_overlay_top', layerHint: 'Overlay' };
      case 'stickers':
      case 'emoji':
        return { trackHint: 'track_sticker_mid', layerHint: 'Sticker' };
      case 'shapes':
        return { trackHint: 'track_bg_shapes', layerHint: 'Shape' };
      case 'icons':
      default:
        return { trackHint: 'track_overlay_icons', layerHint: 'Overlay' };
    }
  }
}
