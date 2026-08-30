export interface ResolutionTelemetryMetrics {
  resolutionTimeMs: number;
  resolvedAssets: number;
  missingAssets: number;
  fallbackCount: number;
  registryCacheHits: number;
  registryCacheMisses: number;
  averageLookupTimeMs: number;
}

export class AssetResolutionTelemetry {
  private startTime: number;
  private resolvedAssets = 0;
  private missingAssets = 0;
  private fallbackCount = 0;

  constructor() {
    this.startTime = performance.now();
  }

  public recordResolved(): void {
    this.resolvedAssets++;
  }

  public recordFallback(): void {
    this.resolvedAssets++;
    this.fallbackCount++;
  }

  public recordMissing(): void {
    this.missingAssets++;
  }

  public finalize(registryMetrics?: { cacheHits: number; cacheMisses: number; averageLookupTimeMs: number }): ResolutionTelemetryMetrics {
    const resolutionTimeMs = Math.round(performance.now() - this.startTime);

    return {
      resolutionTimeMs,
      resolvedAssets: this.resolvedAssets,
      missingAssets: this.missingAssets,
      fallbackCount: this.fallbackCount,
      registryCacheHits: registryMetrics?.cacheHits || 0,
      registryCacheMisses: registryMetrics?.cacheMisses || 0,
      averageLookupTimeMs: registryMetrics?.averageLookupTimeMs || 0
    };
  }
}
