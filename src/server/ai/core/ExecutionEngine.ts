/**
 * AI Core OS: Execution Engine
 */

import { BasePlanner, PlannerResult } from './BasePlanner';
import { ExecutionPolicy, BudgetPolicy, CachePolicy } from './ExecutionPolicy';

/**
 * ExecutionEngine intercepts Planner execution to enforce organizational policies
 * (Budget, Cache, Rate Limits) BEFORE hitting the expensive LLMs.
 */
export class ExecutionEngine {
  private policies: ExecutionPolicy[] = [
    new BudgetPolicy(),
    new CachePolicy()
  ];

  public async execute(
    planner: BasePlanner, 
    project: any, 
    user: any, 
    inputData: any
  ): Promise<PlannerResult> {
    
    const context = { project, user, inputData, planner };

    // 1. Evaluate all policies
    for (const policy of this.policies) {
      const canProceed = await policy.evaluateBefore(context);
      if (!canProceed) {
        throw new Error(`[ExecutionEngine] Execution blocked by Policy: ${policy.id}`);
      }
    }

    // 2. Execute Planner
    console.log(`[ExecutionEngine] Launching Planner: ${planner.manifest.id}@${planner.manifest.version}`);
    return await planner.execute(project, user, inputData);
  }
}
