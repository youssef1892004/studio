import { TimelineItemPlan } from '../timeline/TimelinePlanSchemas';

export interface PlannedLayerMapping {
  layerIndex: number;
  layerId: string;
}

export class LayerMapper {
  private static readonly LAYER_MAP: Record<string, number> = {
    Shape: 0,
    Sticker: 1,
    Overlay: 2,
    Overlay_Secondary: 3,
    Subtitle: 4
  };

  /**
   * Maps layerHint to runtime layerIndex (0-indexed) and layerId.
   */
  public mapLayer(item: TimelineItemPlan): PlannedLayerMapping {
    const baseHint = item.layerHint || 'Overlay';
    const index = LayerMapper.LAYER_MAP[baseHint] !== undefined ? LayerMapper.LAYER_MAP[baseHint] : 2;

    return {
      layerIndex: index,
      layerId: `layer-${index}`
    };
  }
}
