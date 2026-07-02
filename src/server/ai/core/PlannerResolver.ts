/**
 * AI Core OS: Planner Resolver
 */

import { PlannerRegistry } from './PlannerRegistry';
import { BasePlanner } from './BasePlanner';

export type ResolutionStrategy = 'latest' | 'stable' | 'experimental' | 'legacy';

export class PlannerResolver {
  private registry = PlannerRegistry.getInstance();

  /**
   * Resolves the best version of a planner given an ID and a strategy.
   * Note: A real implementation would parse SemVer. This is a simplified stub.
   */
  public resolve(plannerId: string, strategy: ResolutionStrategy = 'stable'): BasePlanner {
    const allPlanners = this.registry.getAll().filter(p => p.manifest.id === plannerId);
    
    if (allPlanners.length === 0) {
      throw new Error(`[PlannerResolver] No registered planner found for ID: ${plannerId}`);
    }

    // Sort by version (assuming semantic versioning string formats)
    allPlanners.sort((a, b) => b.manifest.version.localeCompare(a.manifest.version));

    switch (strategy) {
      case 'latest':
      case 'experimental':
        return allPlanners[0]; // Newest available
      case 'stable':
        // Stub: find first non-beta version
        const stable = allPlanners.find(p => !p.manifest.version.includes('beta'));
        return stable || allPlanners[0];
      case 'legacy':
        return allPlanners[allPlanners.length - 1]; // Oldest available
      default:
        return allPlanners[0];
    }
  }
}
