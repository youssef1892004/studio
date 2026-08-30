import { TimelineItemPlan } from '../timeline/TimelinePlanSchemas';
import { TrackType } from '../../../lib/types';

export interface PlannedTrackAssignment {
  trackType: TrackType;
  trackName: string;
}

export class TrackBuilder {
  /**
   * Assigns runtime TrackType and trackName based on TimelineItemPlan trackHint and assetType.
   */
  public buildTrackAssignment(item: TimelineItemPlan): PlannedTrackAssignment {
    const assetTypeLower = (item.assetType || '').toLowerCase();
    const trackHintLower = (item.trackHint || '').toLowerCase();

    if (assetTypeLower === 'callouts' || trackHintLower.includes('overlay')) {
      return { trackType: 'effect', trackName: 'Overlay Track' };
    }
    if (assetTypeLower === 'stickers' || assetTypeLower === 'emoji' || trackHintLower.includes('sticker')) {
      return { trackType: 'image', trackName: 'Sticker Track' };
    }
    if (assetTypeLower === 'shapes' || trackHintLower.includes('shape')) {
      return { trackType: 'image', trackName: 'Shape Track' };
    }
    if (assetTypeLower === 'subtitle' || trackHintLower.includes('subtitle')) {
      return { trackType: 'text', trackName: 'Subtitle Track' };
    }

    return { trackType: 'image', trackName: 'Default Track' };
  }
}
