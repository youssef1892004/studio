import { TimelineItemPlan } from '../timeline/TimelinePlanSchemas';

export interface RuntimeTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  baseWidthPercent: number;
  baseHeightPercent: number;
}

export class PositionMapper {
  /**
   * Converts TimelineItemPlan placement into runtime Transform object.
   */
  public mapPosition(item: TimelineItemPlan): RuntimeTransform {
    const placement = item.placement;
    const anchor = placement.anchor || 'center';

    let x = placement.x !== undefined ? placement.x : 50;
    let y = placement.y !== undefined ? placement.y : 50;

    // Anchor-based coordinate mapping
    if (anchor === 'top_right') {
      x = 80;
      y = 20;
    } else if (anchor === 'top_left') {
      x = 20;
      y = 20;
    } else if (anchor === 'bottom_third') {
      x = 50;
      y = 75;
    }

    return {
      x,
      y,
      scale: 1.0,
      rotation: 0,
      baseWidthPercent: item.assetType === 'callouts' ? 40 : 25,
      baseHeightPercent: item.assetType === 'callouts' ? 20 : 25
    };
  }
}
