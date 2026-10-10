import { PackRegistry } from '@/motion/registry/PackRegistry';
import { ApprovedDecision, MotionAsset } from './MotionAssetSchemas';
import { ResolutionPipeline } from './ResolverStrategy';
import { EventBus } from '../core/EventBus';

export interface ResolveOptions {
  sourcePlanner?: string;
  sourceArtifactId?: string;
  sourceArtifactVersion?: number;
  projectId?: string;
  eventBus?: EventBus;
}

export class AssetResolver {
  private registry: PackRegistry;
  private pipeline: ResolutionPipeline;
  public static readonly VERSION = '1.0.0';

  constructor(registry?: PackRegistry) {
    this.registry = registry || PackRegistry.getInstance();
    this.pipeline = new ResolutionPipeline();
  }

  /**
   * Resolves a single approved decision into a MotionAsset.
   * Execution receives ONLY approved decisions.
   */
  public async resolveDecision(decision: ApprovedDecision, options?: ResolveOptions): Promise<MotionAsset> {
    const { asset, strategyName, isFallback } = this.pipeline.execute(decision, this.registry);

    const motionAsset: MotionAsset = {
      id: `ma_${crypto.randomUUID().substring(0, 8)}`,
      decisionId: decision.decisionId,
      assetId: asset.id,
      assetName: asset.name,
      assetType: asset.category,
      packId: asset.packId || 'unknown_pack',
      packVersion: asset.version || '1.0.0',
      resolvedPath: asset.relativePath,
      fallbackUsed: isFallback,
      status: 'resolved',
      resolverVersion: AssetResolver.VERSION,
      resolvedAt: new Date().toISOString(),

      // Lineage metadata
      sourcePlanner: options?.sourcePlanner || 'muejam-motion-planner',
      sourceArtifactId: options?.sourceArtifactId || 'art_unknown',
      sourceArtifactVersion: options?.sourceArtifactVersion || 1
    };

    // Event Bus lifecycle events
    if (options?.eventBus && options?.projectId) {
      if (isFallback) {
        await options.eventBus.emit('MotionAssetFallbackUsed', options.projectId, {
          decisionId: decision.decisionId,
          motionAsset
        });
      } else {
        await options.eventBus.emit('MotionAssetResolved', options.projectId, {
          decisionId: decision.decisionId,
          motionAsset,
          strategy: strategyName
        });
      }
    }

    return motionAsset;
  }
}
