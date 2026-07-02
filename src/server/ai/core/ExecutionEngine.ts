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
    
    // 1. Precompute Fingerprint
    const fingerprintPayload = await planner.computeFingerprint(project, user, inputData);
    console.log(`[ExecutionEngine] ${planner.manifest.id} Fingerprint: ${fingerprintPayload.fingerprint}`);

    const context = { project, user, inputData, planner, fingerprintPayload };

    // 2. Evaluate all policies
    for (const policy of this.policies) {
      const evaluation = await policy.evaluateBefore(context);
      
      if (evaluation.action === 'halt') {
        throw new Error(`[ExecutionEngine] Execution blocked by Policy: ${policy.id}. Reason: ${evaluation.reason}`);
      }
      
      if (evaluation.action === 'return' && evaluation.result) {
        const cachedResult = evaluation.result as PlannerResult;
        cachedResult.telemetry = { ...cachedResult.telemetry, cacheHit: true, durationMs: 0 };

        // Restore artifact into project state for downstream dependencies
        if (project && project.blocks_json && cachedResult.artifact) {
          const artifacts = project.blocks_json.aiArtifacts || [];
          if (!artifacts.some((a: any) => a.id === cachedResult.artifact.id)) {
            artifacts.push(cachedResult.artifact);
            project.blocks_json.aiArtifacts = artifacts;
          }
          
          const selections = project.blocks_json.currentSelections || {};
          const type = cachedResult.artifact.type;
          if (type) {
             selections[`${type}Id`] = cachedResult.artifact.id;
             project.blocks_json.currentSelections = selections;
          }
        }

        return cachedResult;
      }
    }

    // 3. Execute Planner
    console.log(`[ExecutionEngine] Launching Planner: ${planner.manifest.id}@${planner.manifest.version}`);
    const result = await planner.execute(project, user, inputData, fingerprintPayload);
    
    // 4. Update L1 Cache
    CachePolicy.setL1Cache(fingerprintPayload.fingerprint, result);

    return result;
  }
}
