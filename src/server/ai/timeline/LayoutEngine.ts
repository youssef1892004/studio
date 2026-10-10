import { TimelineItemPlan } from './TimelinePlanSchemas';

export interface LayoutResolutionResult {
  items: TimelineItemPlan[];
  conflictsDetected: number;
  layersUsed: number;
}

export class LayoutEngine {
  /**
   * Processes a list of TimelineItemPlan items to detect collisions, check safe area,
   * adjust spacing/layer hints if necessary, and assign priority.
   */
  public processLayout(rawItems: TimelineItemPlan[]): LayoutResolutionResult {
    const items: TimelineItemPlan[] = rawItems.map(item => ({
      ...item,
      warnings: [...item.warnings]
    }));

    let conflictsDetected = 0;
    const usedLayers = new Set<string>();

    for (let i = 0; i < items.length; i++) {
      const current = items[i];
      usedLayers.add(current.layerHint);

      // Safe area check
      if (!current.placement.safeZone) {
        current.warnings.push(`Warning: Item ${current.id} is outside guaranteed safe area.`);
      }

      for (let j = i + 1; j < items.length; j++) {
        const other = items[j];

        // Check for time overlap on same layer/track
        const isTimeOverlap = current.startTime < other.endTime && current.endTime > other.startTime;
        const isLayerCollision = current.layerHint === other.layerHint && current.trackHint === other.trackHint;

        if (isTimeOverlap && isLayerCollision) {
          conflictsDetected++;
          const conflictMsg = `Collision: Overlap between ${current.id} (${current.assetId}) and ${other.id} (${other.assetId}) on layer ${current.layerHint} [${current.startTime}s - ${current.endTime}s]`;
          
          current.warnings.push(conflictMsg);
          other.warnings.push(conflictMsg);

          // Adjust layerHint for lower priority item to resolve track clash
          if (other.priority <= current.priority) {
            other.layerHint = `${other.layerHint}_Secondary`;
            other.trackHint = `${other.trackHint}_sub`;
            usedLayers.add(other.layerHint);
          }
        }
      }
    }

    return {
      items,
      conflictsDetected,
      layersUsed: usedLayers.size
    };
  }
}
