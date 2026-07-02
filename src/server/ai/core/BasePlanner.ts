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

  /**
   * The unchangeable 10-step lifecycle execution pipeline.
   */
  public async execute(project: any, user: any, inputData: any): Promise<PlannerResult> {
    const telemetryContext: TelemetryContext = {
      plannerId: this.manifest.id,
      plannerName: this.manifest.name,
      plannerVersion: this.manifest.version,
      capability: this.manifest.capabilities[0] || 'Unknown',
      promptVersion: 'v1', // Should be dynamic based on subclass
      contextVersion: 'v1',
      fingerprint: crypto.randomUUID() // Stub
    };

    const telemetry = new TelemetryLogger(telemetryContext);

    try {
      // 1. prepare
      await this.beforeRun(inputData);
      await this.deps.eventBus.emit('PlannerStarted', project.id, { plannerId: this.manifest.id });

      // 2. buildContext
      const { snapshot, hash } = await this.deps.contextEngine.buildPlannerContext(
        project, 
        user, 
        this.manifest.requiredContext
      );

      telemetryContext.contextVersion = hash; // Simple mock of context versioning

      // 3. buildPrompt
      const prompt = await this.buildPrompt(snapshot);
      
      // Compute deterministic fingerprint
      const fingerprintPayload = JSON.stringify({ prompt, hash, inputData });
      telemetryContext.fingerprint = crypto.subtle 
        ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintPayload)))).map(b => b.toString(16).padStart(2, '0')).join('')
        : 'fallback-fingerprint';

      // 4. callLLM
      const rawOutput = await this.deps.llm.generate(prompt, snapshot);
      
      // Telemetry update (mock values)
      telemetry.recordTokens(1000, 0.002);

      // 5. validate
      const isValid = await this.validate(rawOutput);
      if (!isValid) {
        telemetry.recordSchemaFailure();
        await this.onValidationFailed(new Error('Schema Validation Failed'));
        throw new Error('Validation failed');
      }

      // 6. normalize
      const normalizedData = await this.normalize(rawOutput);

      // 7. runRules
      const { data: finalData, report: ruleReport } = await this.deps.ruleEngine.runRules(normalizedData, snapshot);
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
