import { EventBus } from '../core/EventBus';
import { TimelinePlan } from '../timeline/TimelinePlanSchemas';
import { TimelineItem } from '../../../lib/types';
import { TimelineStateBuilder } from './TimelineStateBuilder';
import { TimelineMaterializationTelemetry, TimelineMaterializationTelemetryMetrics } from './TimelineMaterializationTelemetry';
import { RuntimePipeline, RuntimeContext } from '../../runtime/RuntimePipeline';
import { RuntimeNormalizer } from '../../runtime/RuntimeNormalizer';
import { RuntimeValidator } from '../../runtime/RuntimeValidator';
import { RuntimeInspector } from '../../runtime/RuntimeInspector';

export interface MaterializationResult {
  videoTrackItems: TimelineItem[];
  telemetry: TimelineMaterializationTelemetryMetrics;
}

export class TimelineMaterializer {
  private stateBuilder = new TimelineStateBuilder();
  private pipeline = new RuntimePipeline<TimelineItem>()
    .use(new RuntimeNormalizer())
    .use(new RuntimeValidator())
    .use(new RuntimeInspector());

  /**
   * Reads an immutable TimelinePlan and materializes it into Studio Runtime videoTrackItems[].
   */
  public async materialize(
    project: any,
    timelinePlanArtifact: any
  ): Promise<MaterializationResult> {
    const telemetry = new TimelineMaterializationTelemetry();
    const eventBus = EventBus.getInstance();
    const projectId = project?.id || 'headless_project';

    const plan: TimelinePlan = timelinePlanArtifact?.metadata || { id: 'empty', items: [], summary: { totalItems: 0, estimatedLayers: 0, estimatedDuration: 0, conflicts: 0 } };

    // 1. Emit Start Event
    await eventBus.emit({
      type: 'TimelineMaterializationStarted',
      projectId,
      timestamp: new Date().toISOString(),
      payload: {
        timelinePlanId: plan.id || timelinePlanArtifact?.id,
        totalPlanItems: plan.items?.length || 0
      }
    });

    try {
      // 2. Build Studio Runtime TimelineItems
      const rawVideoTrackItems = this.stateBuilder.buildTimelineState(plan.items || []);

      // 3. Process items through RuntimePipeline
      const context: RuntimeContext<TimelineItem> = {
        projectId,
        timelinePlanId: plan.id || timelinePlanArtifact?.id,
        items: rawVideoTrackItems
      };

      const pipelineResult = this.pipeline.process(context);

      // Check Fail-Fast validation errors
      if (pipelineResult.validation.errors.some(e => e.severity === 'ERROR')) {
        const firstErr = pipelineResult.validation.errors.find(e => e.severity === 'ERROR')!;
        throw new Error(`RuntimePipeline Validation Failed: ${firstErr.message} (${firstErr.itemId})`);
      }

      const videoTrackItems = (pipelineResult.context.items || []) as TimelineItem[];

      // 4. Output Runtime Materialization Log
      const imagesCount = videoTrackItems.filter(i => i.type === 'image').length;
      const videosCount = videoTrackItems.filter(i => i.type === 'video' || i.type === 'scene').length;
      const textCount = videoTrackItems.filter(i => i.type === 'text').length;
      const audioCount = videoTrackItems.filter(i => i.type === 'audio' || i.type === 'music' || i.type === 'voice' || i.type === 'sfx').length;
      const warningsCount = pipelineResult.validation.warnings || 0;
      const errorsCount = pipelineResult.validation.errors.filter(e => e.severity === 'ERROR').length;

      console.log('\n==============================');
      console.log('Runtime Materialization');
      console.log('==============================');
      console.log(`Timeline Items : ${videoTrackItems.length}`);
      console.log(`Images         : ${imagesCount}`);
      console.log(`Videos         : ${videosCount}`);
      console.log(`Text           : ${textCount}`);
      console.log(`Audio          : ${audioCount}`);
      console.log(`Warnings       : ${warningsCount}`);
      console.log(`Errors         : ${errorsCount}`);
      if (pipelineResult.inspection) {
        console.log(`Health Score   : ${pipelineResult.inspection.healthScore}/100 Grade ${pipelineResult.inspection.grade}`);
      }
      console.log(`Pipeline Time  : ${pipelineResult.telemetry.totalTimeMs.toFixed(2)}ms`);
      console.log('==============================\n');

      // Log each inserted item
      videoTrackItems.forEach(item => {
        console.log(`[${item.id}] type=${item.type} | track=${item.layerId || 'default'} | layer=${item.layerIndex} | url=${item.url}`);
      });
      console.log('\n');

      const uniqueLayers = new Set(videoTrackItems.map(item => item.layerIndex)).size;

      // 5. Emit item created events
      for (const item of videoTrackItems) {
        await eventBus.emit({
          type: 'TimelineItemCreated',
          projectId,
          timestamp: new Date().toISOString(),
          payload: { itemId: item.id, itemType: item.type, layerIndex: item.layerIndex }
        });
      }

      // Record Telemetry
      telemetry.recordMetrics(videoTrackItems.length, uniqueLayers, warningsCount, errorsCount);
      const metrics = telemetry.finalize();

      // 6. Emit Completed Event
      await eventBus.emit({
        type: 'TimelineMaterializationCompleted',
        projectId,
        timestamp: new Date().toISOString(),
        payload: {
          totalRuntimeItems: videoTrackItems.length,
          telemetry: metrics
        }
      });

      return {
        videoTrackItems,
        telemetry: metrics
      };
    } catch (error: any) {
      await eventBus.emit({
        type: 'TimelineMaterializationFailed',
        projectId,
        timestamp: new Date().toISOString(),
        payload: { error: error.message }
      });
      throw error;
    }
  }
}
