import { IRuntimePass, RuntimeContext, RuntimeInspectionReport, PassMode } from './RuntimePipeline';

export class RuntimeInspector implements IRuntimePass<any> {
  public readonly name = 'RuntimeInspector';
  public readonly mode: PassMode = 'readonly';
  public readonly priority = 300;

  /**
   * Diagnostic pass producing a comprehensive RuntimeInspectionReport with Health Score & Grade.
   */
  public process(context: RuntimeContext<any>): RuntimeInspectionReport {
    const items = context.items || [];
    const total = items.length;

    const duplicates: string[] = [];
    const collisions: string[] = [];
    const missingAssets: string[] = [];
    const invalidItems: any[] = [];
    const statistics: Record<string, number> = {
      image: 0,
      video: 0,
      text: 0,
      audio: 0,
      other: 0
    };

    const seenIds = new Set<string>();

    items.forEach((item, idx) => {
      if (!item) {
        invalidItems.push({ index: idx, reason: 'Null item' });
        return;
      }

      // Check statistics
      if (item.type === 'image') statistics.image++;
      else if (item.type === 'video' || item.type === 'scene') statistics.video++;
      else if (item.type === 'text') statistics.text++;
      else if (item.type === 'audio' || item.type === 'music' || item.type === 'voice') statistics.audio++;
      else statistics.other++;

      // Check duplicates
      if (item.id) {
        if (seenIds.has(item.id)) {
          duplicates.push(item.id);
        } else {
          seenIds.add(item.id);
        }
      }

      // Check missing assets
      if (item.type !== 'text') {
        const url = item.url || item.assetId;
        if (!url || url === 'null' || url === 'undefined') {
          missingAssets.push(item.id || `idx_${idx}`);
        }
      }
    });

    const invalidCount = duplicates.length + missingAssets.length + invalidItems.length;
    const validCount = Math.max(0, total - invalidCount);

    // Calculate Health Score (0 - 100)
    let healthScore = 100;
    if (total > 0) {
      const deductionPerIssue = Math.min(25, 100 / total);
      healthScore = Math.max(0, Math.round(100 - (invalidCount * deductionPerIssue)));
    }

    let grade: 'A' | 'B' | 'C' | 'D' | 'F' = 'A';
    if (healthScore < 60) grade = 'F';
    else if (healthScore < 75) grade = 'D';
    else if (healthScore < 85) grade = 'C';
    else if (healthScore < 95) grade = 'B';

    const isProductionReady = healthScore >= 85 && invalidCount === 0;

    const recommendations: string[] = [];
    if (duplicates.length > 0) recommendations.push(`Fix ${duplicates.length} duplicate runtime IDs.`);
    if (missingAssets.length > 0) recommendations.push(`Provide asset paths for ${missingAssets.length} items.`);
    if (isProductionReady) recommendations.push('Timeline state is optimal and production-ready.');

    return {
      runtimeVersion: '1.0.0',
      pipelineVersion: '1.0.0',
      classifierVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      healthScore,
      grade,
      isProductionReady,
      summary: {
        total,
        valid: validCount,
        invalid: invalidCount
      },
      duplicates,
      collisions,
      missingAssets,
      invalidItems,
      statistics,
      recommendations
    };
  }
}
