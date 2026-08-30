/**
 * AI Core OS: Base Planner
 */

import { PlannerManifest } from './PlannerManifest';
import { PlannerContainer, PlannerDependencies } from './PlannerContainer';
import { TelemetryLogger, TelemetryContext, TelemetryMetrics } from './Telemetry';
import { ArtifactRegistry } from '@/lib/artifact-registry';
import { ArtifactType } from '@/lib/ai-artifacts';

export interface PlannerResult<TArtifact = any> {
  artifact: TArtifact;
  telemetry: TelemetryMetrics;
  warnings: string[];
  metrics: any;
  cost: number;
  cacheHit: boolean;
  fingerprint: string;
}

/**
 * Abstract BasePlanner enforcing the 10-step lifecycle.
 * No planner implementation can override `execute()`.
 */
export abstract class BasePlanner<TArtifact = any> {
  protected deps: PlannerDependencies;
  
  constructor(container?: PlannerContainer) {
    this.deps = (container || PlannerContainer.getInstance()).getDependencies();
  }

  public abstract get manifest(): PlannerManifest;

  // Steps that subclasses MUST implement
  protected abstract buildPrompt(contextSnapshot: any): Promise<string>;
  protected abstract validate(rawOutput: any): Promise<boolean>;
  protected abstract normalize(rawOutput: any): Promise<any>;

  // Optional Hooks
  protected async beforeRun(input: any): Promise<void> {}
  protected async afterRun(result: PlannerResult): Promise<void> {}
  protected async onValidationFailed(error: any): Promise<void> {}
  protected async onRuleViolation(violation: any): Promise<void> {}
  
  public async estimate(input: any): Promise<{ timeMs: number, cost: number, tokens: number }> {
    return {
      timeMs: this.manifest.estimatedLatency,
      cost: this.manifest.estimatedCost,
      tokens: 0 // Would be calculated based on tokenizer
    };
  }

  private isRetryableError(error: any): boolean {
    const msg = String(error).toLowerCase();
    // Do NOT retry: Rule Engine, Missing Dependency, Context Build
    if (msg.includes('rule engine') || msg.includes('missing dependency') || msg.includes('context build')) {
      return false;
    }
    // Retry: Timeout, Rate Limit, Network, Invalid JSON, Schema Validation
    if (
      msg.includes('timeout') || 
      msg.includes('rate limit') || 
      msg.includes('network') || 
      msg.includes('json') || 
      msg.includes('schema validation')
    ) {
      return true;
    }
    // Fallback: don't retry unknown errors just in case
    return false;
  }

  // Schema version (can be overridden by subclass)
  protected get schemaVersion(): string { return '1.0'; }

  // Optional: Hook to allow subclasses to run rules per-item (e.g., per suggestion)
  protected async runRulePipeline(data: any, snapshot: any): Promise<{ data: any, report: any }> {
    return this.deps.ruleEngine.runRules(data, snapshot);
  }

  /**
   * Computes the exact deterministic cache footprint of this planner execution.
   */
  public async computeFingerprint(project: any, user: any, inputData: any): Promise<{ fingerprint: string, snapshot: any, hash: string }> {
    const { snapshot, hash } = await this.deps.contextEngine.buildPlannerContext(
      project, 
      user, 
      this.manifest.requiredContext
    );

    // Extract just the required artifacts to hash them explicitly
    const requiredArtifactsFingerprint = crypto.subtle
      ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(snapshot.resolvedArtifacts))))).map(b => b.toString(16).padStart(2, '0')).join('')
      : 'fallback-artifacts';

    const fingerprintPayloadString = JSON.stringify({ 
      plannerVersion: this.manifest.version,
      schemaVersion: this.schemaVersion,
      promptVersion: 'v1',
      contextVersion: hash, 
      requiredArtifactsFingerprint,
      plannerSettings: inputData // Includes Density, Goal, etc.
    });
    
    console.log(`[BasePlanner] ${this.manifest.id} Fingerprint Payload: ${fingerprintPayloadString}`);

    const fingerprint = crypto.subtle
      ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintPayloadString)))).map(b => b.toString(16).padStart(2, '0')).join('')
      : Buffer.from(fingerprintPayloadString).toString('base64');

    return { fingerprint, snapshot, hash };
  }

  /**
   * The unchangeable 10-step lifecycle execution pipeline.
   */
  public async execute(project: any, user: any, inputData: any, precomputed?: { fingerprint: string, snapshot: any, hash: string }): Promise<PlannerResult> {
    const { fingerprint, snapshot, hash } = precomputed || await this.computeFingerprint(project, user, inputData);

    const telemetryContext: TelemetryContext = {
      plannerId: this.manifest.id,
      plannerName: this.manifest.name,
      plannerVersion: this.manifest.version,
      capability: this.manifest.capabilities[0] || 'Unknown',
      promptVersion: 'v1', // Should be dynamic based on subclass
      contextVersion: hash,
      fingerprint: fingerprint 
    };

    const telemetry = new TelemetryLogger(telemetryContext);

    try {
      // 1. prepare
      await this.beforeRun(inputData);
      await this.deps.eventBus.emit('PlannerStarted', project.id, { plannerId: this.manifest.id });

      // 2. buildContext (skipped since precomputed)
      
      // 3. buildPrompt
      const prompt = await this.buildPrompt(snapshot);

      let rawOutput: any;
      let normalizedData: any;
      let retries = 0;
      const MAX_RETRIES = 3;

      while (true) {
        try {
          // 4. callLLM
          rawOutput = await this.deps.llm.generate(prompt, snapshot);
          
          // Telemetry update (mock values)
          telemetry.recordTokens(1000, 0.002);

          // 5. validate
          const isValid = await this.validate(rawOutput);
          if (!isValid) {
            throw new Error('Schema Validation Failed');
          }

          // 6. normalize
          normalizedData = await this.normalize(rawOutput);
          break; // Success! Break out of the retry loop.
        } catch (error: any) {
          const isRetryable = this.isRetryableError(error);
          if (isRetryable && retries < MAX_RETRIES) {
             retries++;
             telemetry.recordRetry();
             if (String(error).includes('Schema Validation')) {
                telemetry.recordSchemaFailure();
             }
             console.log(`[BasePlanner] Retry ${retries}/${MAX_RETRIES} due to: ${error}`);
             continue; // Retry
          }
          
          // Max retries exceeded or not retryable
          if (String(error).includes('Schema Validation')) {
             await this.onValidationFailed(error);
          }
          throw error;
        }
      }

      // 7. runRules
      const { data: finalData, report: ruleReport } = await this.runRulePipeline(normalizedData, snapshot);
      if (ruleReport.hasViolations) {
        telemetry.recordRuleFailure();
        await this.onRuleViolation(ruleReport);
      }

      // 8. registerArtifact
      const artifact = await ArtifactRegistry.register({
        project,
        token: null, // Depending on execution environment
        type: this.manifest.outputArtifact,
        model: 'deepseek-v3', // Derived from Provider
        source: this.manifest.id,
        metadata: finalData,
        createdBy: 'ai',
        createdFromPlanner: this.manifest.id,
        plannerVersion: this.manifest.version,
        promptVersion: telemetryContext.promptVersion,
        contextVersion: telemetryContext.contextVersion,
        fingerprint: telemetryContext.fingerprint
      });

      if (!artifact) throw new Error('Failed to register artifact');

      // 9. emitEvents
      await this.deps.eventBus.emit('ArtifactCreated', project.id, { artifactId: artifact.id });
      await this.deps.eventBus.emit('PlannerFinished', project.id, { plannerId: this.manifest.id });

      const result: PlannerResult = {
        artifact,
        telemetry: telemetry.finalize(),
        warnings: ruleReport.warnings || [],
        metrics: {},
        cost: telemetryContext.fingerprint ? 0.002 : 0, // Mock
        cacheHit: false, // Determined by ExecutionPolicy in a real scenario
        fingerprint: telemetryContext.fingerprint
      };

      // 10. finish
      await this.afterRun(result);

      return result;

    } catch (error) {
      await this.deps.eventBus.emit('PlannerFailed', project.id, { plannerId: this.manifest.id, error: String(error) });
      throw error;
    }
  }
}
