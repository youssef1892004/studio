import { MotionAsset } from '../execution/MotionAssetSchemas';

export interface PlannedTiming {
  startTime: number;
  endTime: number;
  duration: number;
}

export class TimingPlanner {
  private static readonly DEFAULT_DURATIONS: Record<string, number> = {
    icons: 3.0,
    callouts: 4.0,
    stickers: 3.5,
    emoji: 2.5,
    shapes: 3.0
  };

  /**
   * Calculates startTime, endTime, and duration for a given MotionAsset.
   */
  public planTiming(asset: MotionAsset, index: number, totalAssets: number, totalVideoDurationSeconds = 30): PlannedTiming {
    const duration = TimingPlanner.DEFAULT_DURATIONS[asset.assetType] || 3.0;

    // Distribute assets evenly across the total video duration
    const interval = totalAssets > 1 
      ? Math.max(1.0, (totalVideoDurationSeconds - duration) / (totalAssets - 1))
      : 0;

    const startTime = Math.round((index * interval) * 10) / 10;
    const endTime = Math.round((startTime + duration) * 10) / 10;

    return {
      startTime,
      endTime,
      duration
    };
  }
}
