import type { ProjectAIMetadata } from './types';

function parsePlainBlocksObject(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  return {};
}

/**
 * Extracts the integer monotonic `timelineRevision` from `blocks_json` (defaults to `0` when absent).
 */
export function extractTimelineRevision(blocksJson: unknown): number {
  const obj = parsePlainBlocksObject(blocksJson);
  const rev = obj.timelineRevision;
  if (typeof rev === 'number' && Number.isInteger(rev) && rev >= 0) {
    return rev;
  }
  if (typeof rev === 'string' && /^\d+$/.test(rev)) {
    const parsed = Number(rev);
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return 0;
}

/**
 * Computes only the top-level / nested map keys of `nextMeta` that changed relative to `baselineMeta`
 * so Timeline saves never transmit stale copies of unchanged `aiMetadata` properties.
 */
export function computeAiMetadataDelta(
  baselineMeta: ProjectAIMetadata | undefined | null,
  nextMeta: ProjectAIMetadata | undefined | null
): Partial<ProjectAIMetadata> | undefined {
  if (!nextMeta || typeof nextMeta !== 'object') return undefined;
  const base: Record<string, any> =
    baselineMeta && typeof baselineMeta === 'object' ? (baselineMeta as Record<string, any>) : {};
  const delta: Record<string, any> = {};
  let hasChanges = false;

  for (const [key, nextVal] of Object.entries(nextMeta as Record<string, any>)) {
    if (nextVal === undefined) continue;
    const prevVal = base[key];
    if (key === 'assetAnalyses' && nextVal && typeof nextVal === 'object') {
      const prevMap = prevVal && typeof prevVal === 'object' ? prevVal : {};
      const changedAnalyses: Record<string, any> = {};
      let mapChanged = false;
      for (const [aKey, aVal] of Object.entries(nextVal)) {
        if (JSON.stringify(prevMap[aKey]) !== JSON.stringify(aVal)) {
          changedAnalyses[aKey] = aVal;
          mapChanged = true;
        }
      }
      if (mapChanged) {
        delta.assetAnalyses = changedAnalyses;
        hasChanges = true;
      }
      continue;
    }

    if (key === 'projectAssetRegistry' && nextVal && typeof nextVal === 'object') {
      const prevMap = prevVal && typeof prevVal === 'object' ? prevVal : {};
      const changedReg: Record<string, any> = {};
      let regChanged = false;
      for (const [rKey, rVal] of Object.entries(nextVal)) {
        if (JSON.stringify(prevMap[rKey]) !== JSON.stringify(rVal)) {
          changedReg[rKey] = rVal;
          regChanged = true;
        }
      }
      if (regChanged) {
        delta.projectAssetRegistry = changedReg;
        hasChanges = true;
      }
      continue;
    }

    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      delta[key] = nextVal;
      hasChanges = true;
    }
  }

  return hasChanges ? (delta as Partial<ProjectAIMetadata>) : undefined;
}
