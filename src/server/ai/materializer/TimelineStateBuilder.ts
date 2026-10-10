import { TimelineItemPlan } from '../timeline/TimelinePlanSchemas';
import { TimelineItem } from '../../../lib/types';
import { TrackBuilder } from './TrackBuilder';
import { LayerMapper } from './LayerMapper';
import { PositionMapper } from './PositionMapper';
import { MediaClassifier } from '../../../lib/media/MediaClassifier';

export class TimelineStateBuilder {
  private trackBuilder = new TrackBuilder();
  private layerMapper = new LayerMapper();
  private positionMapper = new PositionMapper();

  /**
   * Transforms TimelineItemPlan items into runtime TimelineItem[] items ready for Studio Timeline consumption.
   */
  public buildTimelineState(items: TimelineItemPlan[]): TimelineItem[] {
    return items.map((item, index) => {
      const track = this.trackBuilder.buildTrackAssignment(item);
      const layer = this.layerMapper.mapLayer(item);
      const transform = this.positionMapper.mapPosition(item);

      // Clean asset URL formatting without double extensions
      const rawAsset = item.assetId || item.motionAssetId || `asset_${index + 1}`;
      const assetPath = rawAsset.startsWith('/')
        ? rawAsset
        : rawAsset.includes('.')
          ? `/assets/motion/${rawAsset}`
          : `/assets/motion/${rawAsset}.svg`;

      // Classification via MediaClassifier
      const classification = MediaClassifier.classify({ ...item, url: assetPath });
      let itemType: 'image' | 'video' | 'text' | 'audio' = 'image';
      if (track.trackType === 'text') {
        itemType = 'text';
      } else if (classification.type === 'video') {
        itemType = 'video';
      } else if (classification.type === 'audio') {
        itemType = 'audio';
      } else {
        itemType = 'image';
      }

      // Map animation preset
      const presetName = item.animation?.preset || 'Preset("Pop")';
      let animType: 'pop' | 'slide' | 'scale' | 'fade' = 'pop';
      if (presetName.includes('Slide')) animType = 'slide';
      if (presetName.includes('Scale')) animType = 'scale';
      if (presetName.includes('Fade')) animType = 'fade';

      const runtimeId = item.id ? `rti_${item.id}` : `rti_asset_${index + 1}_${Date.now()}`;

      const runtimeItem: TimelineItem = {
        id: runtimeId,
        type: itemType,
        layerIndex: layer.layerIndex,
        layerId: layer.layerId,
        start: item.startTime,
        duration: item.duration,
        content: item.assetId || 'Motion Asset',
        url: assetPath,
        transform,
        opacity: 1.0,
        visible: true,
        animation: {
          in: {
            type: animType,
            duration: 0.5,
            easing: 'easeOut'
          }
        }
      };

      return runtimeItem;
    });
  }
}
