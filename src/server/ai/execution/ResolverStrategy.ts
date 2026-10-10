import { PackRegistry } from '@/motion/registry/PackRegistry';
import { PackAsset, AssetCategory } from '@/motion/registry/PackTypes';
import { ApprovedDecision } from './MotionAssetSchemas';

export interface StrategyResult {
  asset: PackAsset;
  strategyName: string;
  isFallback: boolean;
}

export interface IResolverStrategy {
  readonly name: string;
  resolve(decision: ApprovedDecision, registry: PackRegistry): PackAsset | null;
}

export class KeywordResolverStrategy implements IResolverStrategy {
  readonly name = 'KeywordResolver';

  resolve(decision: ApprovedDecision, registry: PackRegistry): PackAsset | null {
    const searchTerms: string[] = [];

    if (decision.keyword) searchTerms.push(decision.keyword);
    if (decision.insightRef?.keyword) searchTerms.push(decision.insightRef.keyword);
    
    // Extract keywords from decision reason or target if needed
    if (decision.target) searchTerms.push(decision.target);

    for (const term of searchTerms) {
      if (!term || term.trim() === '') continue;
      const asset = registry.findByKeyword(term.trim());
      if (asset) return asset;
    }

    return null;
  }
}

export class SemanticResolverStrategy implements IResolverStrategy {
  readonly name = 'SemanticResolver';

  resolve(decision: ApprovedDecision, registry: PackRegistry): PackAsset | null {
    const textToMatch = `${decision.reason || ''} ${decision.target || ''}`.toLowerCase();
    if (!textToMatch.trim()) return null;

    // Search by matching tags/styles against textToMatch
    const allAssets = registry.findAssets({});
    for (const asset of allAssets) {
      if (asset.tags.some(tag => textToMatch.includes(tag.toLowerCase()))) {
        return asset;
      }
      if (asset.keywords.some(kw => textToMatch.includes(kw.toLowerCase()))) {
        return asset;
      }
    }

    return null;
  }
}

export class CategoryResolverStrategy implements IResolverStrategy {
  readonly name = 'CategoryResolver';

  resolve(decision: ApprovedDecision, registry: PackRegistry): PackAsset | null {
    let targetCat: AssetCategory | null = null;

    if (decision.insightRef?.category) {
      targetCat = decision.insightRef.category as AssetCategory;
    } else if (decision.target) {
      const lower = decision.target.toLowerCase();
      if (lower.includes('icon')) targetCat = 'icons';
      else if (lower.includes('emoji')) targetCat = 'emoji';
      else if (lower.includes('sticker')) targetCat = 'stickers';
      else if (lower.includes('callout')) targetCat = 'callouts';
      else if (lower.includes('shape')) targetCat = 'shapes';
    }

    if (targetCat) {
      const categoryAssets = registry.findByCategory(targetCat);
      if (categoryAssets.length > 0) {
        return categoryAssets[0];
      }
    }

    return null;
  }
}

export class FallbackResolverStrategy implements IResolverStrategy {
  readonly name = 'FallbackResolver';

  resolve(decision: ApprovedDecision, registry: PackRegistry): PackAsset | null {
    return registry.findFallback();
  }
}

export class ResolutionPipeline {
  private strategies: IResolverStrategy[];

  constructor() {
    this.strategies = [
      new KeywordResolverStrategy(),
      new SemanticResolverStrategy(),
      new CategoryResolverStrategy(),
      new FallbackResolverStrategy()
    ];
  }

  public execute(decision: ApprovedDecision, registry: PackRegistry): StrategyResult {
    for (const strategy of this.strategies) {
      const asset = strategy.resolve(decision, registry);
      if (asset) {
        const isFallback = strategy.name === 'FallbackResolver' || asset.id === 'fallback_default_shape';
        return {
          asset,
          strategyName: strategy.name,
          isFallback
        };
      }
    }

    // Secondary guarantee: fallback
    const fallbackAsset = registry.findFallback();
    return {
      asset: fallbackAsset,
      strategyName: 'FallbackResolver',
      isFallback: true
    };
  }
}
