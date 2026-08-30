export interface TimelinePlanningTelemetryMetrics {
  planningTimeMs: number;
  conflictsDetected: number;
  layersUsed: number;
  estimatedDurationSeconds: number;
  totalPlannedItems: number;
}

export class TimelinePlanningTelemetry {
  private startTime: number;
  private conflictsDetected = 0;
  private layersUsed = 0;
  private estimatedDurationSeconds = 0;
  private totalPlannedItems = 0;

  constructor() {
    this.startTime = performance.now();
  }

  public recordLayoutMetrics(conflicts: number, layers: number, maxDuration: number, totalItems: number): void {
    this.conflictsDetected = conflicts;
    this.layersUsed = layers;
    this.estimatedDurationSeconds = maxDuration;
    this.totalPlannedItems = totalItems;
  }

  public finalize(): TimelinePlanningTelemetryMetrics {
    const planningTimeMs = Math.round(performance.now() - this.startTime);

    return {
      planningTimeMs,
      conflictsDetected: this.conflictsDetected,
      layersUsed: this.layersUsed,
      estimatedDurationSeconds: this.estimatedDurationSeconds,
      totalPlannedItems: this.totalPlannedItems
    };
  }
}
