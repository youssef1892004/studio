import { IRuntimePass, RuntimeContext, RuntimeValidationReport, ValidationError, PassMode } from './RuntimePipeline';

export class RuntimeValidator implements IRuntimePass<any> {
  public readonly name = 'RuntimeValidator';
  public readonly mode: PassMode = 'readonly';
  public readonly priority = 200;

  /**
   * Pure validation pass generating a 3-tier severity RuntimeValidationReport without mutating items.
   */
  public process(context: RuntimeContext<any>): RuntimeValidationReport {
    const items = context.items || [];
    const errors: ValidationError[] = [];
    const seenIds = new Map<string, number>();

    let passedCount = 0;
    let failedCount = 0;
    let warningCount = 0;

    // Check duplicate IDs (Scenario 8)
    items.forEach((item, index) => {
      if (item?.id) {
        const count = (seenIds.get(item.id) || 0) + 1;
        seenIds.set(item.id, count);
      }
    });

    items.forEach((item, index) => {
      let itemHasError = false;

      if (!item) {
        errors.push({
          itemId: `index_${index}`,
          field: 'item',
          message: 'Timeline item is null or undefined',
          severity: 'ERROR',
          reason: 'Null or undefined item in timeline array'
        });
        failedCount++;
        return;
      }

      const id = item.id || `index_${index}`;

      // Check ID existence
      if (!item.id || typeof item.id !== 'string' || item.id.trim() === '') {
        errors.push({
          itemId: id,
          field: 'id',
          message: 'Item missing valid runtime ID',
          severity: 'ERROR',
          reason: 'Runtime item must have a non-empty string ID'
        });
        itemHasError = true;
      }

      // Check Duplicate IDs (Scenario 8)
      if (item.id && (seenIds.get(item.id) || 0) > 1) {
        errors.push({
          itemId: item.id,
          field: 'id',
          message: `Duplicate Runtime ID detected: '${item.id}'`,
          severity: 'ERROR',
          reason: 'Duplicate Runtime ID detected across timeline items'
        });
        itemHasError = true;
      }

      // Check Duration (Scenario 7)
      if (typeof item.duration !== 'number' || isNaN(item.duration) || item.duration <= 0) {
        errors.push({
          itemId: id,
          field: 'duration',
          message: `Invalid duration: ${item.duration}`,
          severity: 'ERROR',
          reason: 'Duration must be a positive number greater than zero'
        });
        itemHasError = true;
      }

      // Check Asset Reference (Scenario 7)
      if (item.type !== 'text') {
        const url = item.url || item.assetId || item.content || item.source;
        if (!url || typeof url !== 'string' || url.trim() === '' || url === 'null' || url === 'undefined') {
          errors.push({
            itemId: id,
            field: 'assetId',
            message: 'Missing or null asset reference',
            severity: 'ERROR',
            reason: 'Non-text timeline item must have a valid asset URL or assetId'
          });
          itemHasError = true;
        }
      }

      // Check Type Validity
      const validTypes = ['image', 'video', 'text', 'audio', 'scene', 'voice', 'effect', 'music'];
      if (!validTypes.includes(item.type)) {
        errors.push({
          itemId: id,
          field: 'type',
          message: `Unsupported item type: '${item.type}'`,
          severity: 'ERROR',
          reason: `Item type must be one of: ${validTypes.join(', ')}`
        });
        itemHasError = true;
      }

      // Check Layer Index
      if (typeof item.layerIndex !== 'number' || item.layerIndex < 0) {
        errors.push({
          itemId: id,
          field: 'layerIndex',
          message: `Invalid layerIndex: ${item.layerIndex}`,
          severity: 'WARNING',
          reason: 'Layer index should be a non-negative integer'
        });
        warningCount++;
      }

      if (itemHasError) {
        failedCount++;
      } else {
        passedCount++;
      }
    });

    return {
      passed: passedCount,
      failed: failedCount,
      warnings: warningCount,
      errors
    };
  }
}
