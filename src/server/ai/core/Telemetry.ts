/**
 * AI Core OS: Telemetry
 */

/**
 * Captures execution metrics for an AI Planner run.
 */
export interface TelemetryMetrics {
  durationMs: number;
  tokensUsed: number;
  estimatedCost: number;
  retryCount: number;
  cacheHit: boolean;
  schemaFailures: number;
  ruleFailures: number;
}

export interface TelemetryContext {
  plannerId: string;
  plannerName: string;
  plannerVersion: string;
  capability: string;
  promptVersion: string;
  contextVersion: string;
  fingerprint: string;
  workflowId?: string;
  executionId?: string;
}

export class TelemetryLogger {
  private metrics: Partial<TelemetryMetrics> = {
    durationMs: 0,
    tokensUsed: 0,
    estimatedCost: 0,
    retryCount: 0,
    cacheHit: false,
    schemaFailures: 0,
    ruleFailures: 0
  };
  
  private startTime: number;

  constructor(private context: TelemetryContext) {
    this.startTime = Date.now();
  }

  public recordTokens(tokens: number, cost: number) {
    this.metrics.tokensUsed = (this.metrics.tokensUsed || 0) + tokens;
    this.metrics.estimatedCost = (this.metrics.estimatedCost || 0) + cost;
  }

  public recordRetry() {
    this.metrics.retryCount = (this.metrics.retryCount || 0) + 1;
  }
  
  public recordCacheHit() {
    this.metrics.cacheHit = true;
  }

  public recordSchemaFailure() {
    this.metrics.schemaFailures = (this.metrics.schemaFailures || 0) + 1;
  }

  public recordRuleFailure() {
    this.metrics.ruleFailures = (this.metrics.ruleFailures || 0) + 1;
  }

  public finalize(): TelemetryMetrics {
    this.metrics.durationMs = Date.now() - this.startTime;
    return this.metrics as TelemetryMetrics;
  }
}
