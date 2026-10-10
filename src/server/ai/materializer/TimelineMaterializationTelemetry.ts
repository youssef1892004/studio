export interface TimelineMaterializationTelemetryMetrics {
  materializationTimeMs: number;
  runtimeItemsCreated: number;
  runtimeTracksCreated: number;
  mappingWarnings: number;
  mappingErrors: number;
}

export class TimelineMaterializationTelemetry {
  private startTime: number;
  private itemsCreated = 0;
  private tracksCreated = 0;
  private warningsCount = 0;
  private errorsCount = 0;

  constructor() {
    this.startTime = performance.now();
  }

  public recordMetrics(items: number, tracks: number, warnings = 0, errors = 0): void {
    this.itemsCreated = items;
    this.tracksCreated = tracks;
    this.warningsCount = warnings;
    this.errorsCount = errors;
  }

  public finalize(): TimelineMaterializationTelemetryMetrics {
    const materializationTimeMs = Math.round(performance.now() - this.startTime);

    return {
      materializationTimeMs,
      runtimeItemsCreated: this.itemsCreated,
      runtimeTracksCreated: this.tracksCreated,
      mappingWarnings: this.warningsCount,
      mappingErrors: this.errorsCount
    };
  }
}
