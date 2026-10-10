import { EventBus } from '../core/EventBus';
import { ArtifactRegistry } from '../../../lib/artifact-registry';
import { MotionAsset } from '../execution/MotionAssetSchemas';
import { TimelinePlan, TimelineItemPlan } from './TimelinePlanSchemas';
import { TimingPlanner } from './TimingPlanner';
import { LayerPlanner } from './LayerPlanner';
import { PlacementPlanner } from './PlacementPlanner';
import { AnimationPlanner } from './AnimationPlanner';
import { LayoutEngine } from './LayoutEngine';
import { TimelinePlanningTelemetry } from './TimelinePlanningTelemetry';

export interface BuildTimelinePlanResult {
  artifact: any;
  plan: TimelinePlan;
  telemetry: any;
}

export class TimelinePlanBuilder {
  private timingPlanner = new TimingPlanner();
  private layerPlanner = new LayerPlanner();
  private placementPlanner = new PlacementPlanner();
  private animationPlanner = new AnimationPlanner();
  private layoutEngine = new LayoutEngine();

  /**
   * Main builder method: Transforms MotionAssets into an immutable TimelinePlan artifact.
   */
  public async buildPlan(
    project: any,
    token: string | null,
    motionAssetsArtifact: any
  ): Promise<BuildTimelinePlanResult> {
    const telemetry = new TimelinePlanningTelemetry();
    const eventBus = EventBus.getInstance();
    const projectId = project?.id || 'headless_project';

    const motionAssets: MotionAsset[] = motionAssetsArtifact?.metadata?.assets || [];
    const motionAssetsId = motionAssetsArtifact?.id || 'art_motion_assets';

    // 1. Emit Start Event
    eventBus.emit({
      type: 'TimelinePlanningStarted',
      projectId,
      timestamp: new Date().toISOString(),
      payload: {
        motionAssetsId,
        totalAssets: motionAssets.length
      }
    });

    try {
      // 2. Map raw items through sub-planners
      const rawItems: TimelineItemPlan[] = motionAssets.map((asset, index) => {
        const timing = this.timingPlanner.planTiming(asset, index, motionAssets.length);
        const layer = this.layerPlanner.planLayer(asset);
        const placement = this.placementPlanner.planPlacement(asset, index);
        const animation = this.animationPlanner.planAnimation(asset);

        const plannedItem: TimelineItemPlan = {
          id: `tip_${asset.id || index + 1}`,
          motionAssetId: asset.id,
          assetId: asset.assetId,
          assetType: asset.assetType,
          sectionId: asset.sourcePlanner || 'section_main',
          groupId: `group_${asset.assetType}`,
          trackHint: layer.trackHint,
          layerHint: layer.layerHint,
          startTime: timing.startTime,
          endTime: timing.endTime,
          duration: timing.duration,
          placement,
          animation,
          priority: Math.round(((asset as any).confidence || 0.9) * 100),
          warnings: []
        };

        // Emit item planned event
        eventBus.emit({
          type: 'TimelineItemPlanned',
          projectId,
          timestamp: new Date().toISOString(),
          payload: { itemPlanId: plannedItem.id, assetId: plannedItem.assetId }
        });

        return plannedItem;
      });

      // 3. Process layout (Collisions, Safe Area, Spacing, Priority)
      const layoutResult = this.layoutEngine.processLayout(rawItems);

      if (layoutResult.conflictsDetected > 0) {
        eventBus.emit({
          type: 'TimelineConflictDetected',
          projectId,
          timestamp: new Date().toISOString(),
          payload: { conflictsDetected: layoutResult.conflictsDetected }
        });
      }

      // Calculate summary metrics
      const maxEndTime = layoutResult.items.reduce((max, item) => Math.max(max, item.endTime), 0);
      telemetry.recordLayoutMetrics(
        layoutResult.conflictsDetected,
        layoutResult.layersUsed,
        maxEndTime,
        layoutResult.items.length
      );
      const metrics = telemetry.finalize();

      const timelinePlan: TimelinePlan = {
        id: `plan_timeline_${Date.now()}`,
        motionAssetsId,
        schemaVersion: '1.0.0',
        plannerVersion: 'muejam-timeline-builder@1.0.0',
        items: layoutResult.items,
        summary: {
          totalItems: layoutResult.items.length,
          estimatedLayers: layoutResult.layersUsed,
          estimatedDuration: maxEndTime,
          conflicts: layoutResult.conflictsDetected
        }
      };

      // 4. Register brand new timelinePlan artifact via ArtifactRegistry
      const registeredArtifact = await ArtifactRegistry.register({
        project,
        token,
        type: 'timelinePlan',
        model: timelinePlan.plannerVersion,
        source: 'TimelinePlanBuilder',
        createdBy: 'ai',
        metadata: timelinePlan
      });

      // 5. Emit Completion Event
      eventBus.emit({
        type: 'TimelinePlanningCompleted',
        projectId,
        timestamp: new Date().toISOString(),
        payload: {
          timelinePlanId: registeredArtifact?.id || timelinePlan.id,
          summary: timelinePlan.summary,
          telemetry: metrics
        }
      });

      return {
        artifact: registeredArtifact,
        plan: timelinePlan,
        telemetry: metrics
      };
    } catch (error: any) {
      eventBus.emit({
        type: 'TimelinePlanningFailed',
        projectId,
        timestamp: new Date().toISOString(),
        payload: { error: error.message }
      });
      throw error;
    }
  }
}
