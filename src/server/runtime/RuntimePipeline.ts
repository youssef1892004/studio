export interface RuntimeContext<T> {
  projectId: string;
  packVersion?: string;
  timelinePlanId?: string;
  items: T[];
  telemetry?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type PassMode = 'mutating' | 'readonly';

export interface ValidationError {
  itemId: string;
  field: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'ERROR';
  reason?: string;
}

export interface RuntimeValidationReport {
  passed: number;
  failed: number;
  warnings: number;
  errors: ValidationError[];
}

export interface RuntimeInspectionReport {
  runtimeVersion: string;
  pipelineVersion: string;
  classifierVersion: string;
  generatedAt: string;
  healthScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  isProductionReady: boolean;
  summary: { total: number; valid: number; invalid: number };
  duplicates: string[];
  collisions: string[];
  missingAssets: string[];
  invalidItems: any[];
  statistics: Record<string, number>;
  recommendations: string[];
}

export interface IRuntimePass<T> {
  readonly name: string;
  readonly mode: PassMode;
  readonly priority: number;
  process(context: RuntimeContext<T>): RuntimeContext<T> | RuntimeValidationReport | RuntimeInspectionReport;
}

export interface PipelineProcessResult<T> {
  context: RuntimeContext<T>;
  validation: RuntimeValidationReport;
  inspection?: RuntimeInspectionReport;
  telemetry: {
    pipelineVersion: string;
    passesExecuted: string[];
    normalizationTimeMs: number;
    validationTimeMs: number;
    inspectionTimeMs: number;
    totalTimeMs: number;
  };
}

export class RuntimePipeline<T extends { id?: string }> {
  public static readonly VERSION = 'runtime-pipeline@1.0.0';
  private passes: IRuntimePass<T>[] = [];

  /**
   * Registers a runtime pass and sorts the pass queue ascending by priority.
   */
  public use(pass: IRuntimePass<T>): this {
    this.passes.push(pass);
    this.passes.sort((a, b) => a.priority - b.priority);
    return this;
  }

  /**
   * Executes registered runtime passes sequentially on the context with Fail-Fast protection.
   */
  public process(initialContext: RuntimeContext<T>): PipelineProcessResult<T> {
    const startTime = performance.now();
    let currentContext = { ...initialContext, items: [...(initialContext.items || [])] };
    const passesExecuted: string[] = [];

    let normalizationTimeMs = 0;
    let validationTimeMs = 0;
    let inspectionTimeMs = 0;

    let validationReport: RuntimeValidationReport = {
      passed: currentContext.items.length,
      failed: 0,
      warnings: 0,
      errors: []
    };

    let inspectionReport: RuntimeInspectionReport | undefined = undefined;

    for (const pass of this.passes) {
      const passStart = performance.now();
      passesExecuted.push(pass.name);

      const result = pass.process(currentContext);
      const passDuration = performance.now() - passStart;

      if (pass.name.includes('Normalizer')) {
        normalizationTimeMs += passDuration;
        if ('items' in result) {
          currentContext = result as RuntimeContext<T>;
        }
      } else if (pass.name.includes('Validator')) {
        validationTimeMs += passDuration;
        if ('passed' in result && 'errors' in result) {
          validationReport = result as RuntimeValidationReport;

          // FAIL-FAST CHECK: Halt pipeline if any ERROR-level severity exists
          if (validationReport.errors.some(e => e.severity === 'ERROR')) {
            console.error('\n=============================================================');
            console.error('=== RuntimePipeline FAIL-FAST TRIGGERED ===');
            console.error('=============================================================');
            console.error(`Pipeline Version: ${RuntimePipeline.VERSION}`);
            console.error(`Project ID      : ${currentContext.projectId}`);
            console.error(`Failed Errors   : ${validationReport.errors.filter(e => e.severity === 'ERROR').length}`);
            validationReport.errors.forEach(err => {
              console.error(`  - Reason  : ${err.reason || err.message}`);
              console.error(`    Item ID : ${err.itemId}`);
              console.error(`    Field   : ${err.field}`);
              console.error(`    Severity: ${err.severity}`);
            });
            console.error('=============================================================\n');

            const totalTimeMs = performance.now() - startTime;
            return {
              context: currentContext,
              validation: validationReport,
              telemetry: {
                pipelineVersion: RuntimePipeline.VERSION,
                passesExecuted,
                normalizationTimeMs,
                validationTimeMs,
                inspectionTimeMs,
                totalTimeMs
              }
            };
          }
        }
      } else if (pass.name.includes('Inspector')) {
        inspectionTimeMs += passDuration;
        if ('healthScore' in result && 'grade' in result) {
          inspectionReport = result as RuntimeInspectionReport;
        }
      }
    }

    // Freeze final runtime items for immutability
    const frozenItems = currentContext.items.map(item => Object.freeze({ ...item }));
    currentContext = { ...currentContext, items: frozenItems };

    const totalTimeMs = performance.now() - startTime;

    return {
      context: currentContext,
      validation: validationReport,
      inspection: inspectionReport,
      telemetry: {
        pipelineVersion: RuntimePipeline.VERSION,
        passesExecuted,
        normalizationTimeMs,
        validationTimeMs,
        inspectionTimeMs,
        totalTimeMs
      }
    };
  }
}
