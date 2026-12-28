'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  AssetVisionAnalysis,
  AssetVisionCategory,
  AssetVisionDetectedRole,
  AssetVisionStatus,
  ProjectAIMetadata,
} from '@/lib/types';
import { VisionAnalysisResult } from '@/server/providers/vision/DeepInfraVisionProvider';

const MAX_CONCURRENT_ANALYSES = 2;
const STORAGE_PREFIX = 'muejam_asset_vision_v2_';
const EXCLUDED_STORAGE_PREFIX = 'muejam_asset_excluded_v2_';

export interface ProjectImageAssetDescriptor {
  assetId: string;
  assetUrl: string;
  assetName: string;
  imageData?: string; // Optional Base64 Data URI when freshly selected/uploaded on client
  userRole?: 'logo' | 'product_image' | 'main_footage' | 'supporting_visual' | 'ui_screenshot';
  createdAt?: string;
}

interface QueueTask {
  projectId: string;
  asset: ProjectImageAssetDescriptor;
  token?: string | null;
  scriptContext?: string;
  aspectRatio?: string;
  forceRetry?: boolean;
}

/**
 * Normalizes an S3 or proxy URL to a stable storage key signature so presigned query params
 * do not trigger unnecessary re-analysis of the same underlying image object.
 */
export function normalizeAssetUrlSignature(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return `data:${trimmed.length}:${trimmed.slice(0, 64)}`;
  }
  try {
    if (trimmed.startsWith('/api/asset-proxy')) {
      const parsed = new URL(trimmed, 'http://localhost');
      const key = parsed.searchParams.get('key');
      if (key) return `s3key:${key}`;
    }
    const parsed = new URL(trimmed);
    return `${parsed.hostname}${parsed.pathname}`;
  } catch {
    return trimmed.split('?')[0];
  }
}

export function isSupportedRasterImageUrl(url?: string, name?: string): boolean {
  const target = `${url || ''} ${name || ''}`.toLowerCase();
  if (!target.trim()) return false;
  if (target.includes('.svg') || target.startsWith('data:image/svg')) return false;
  if (target.startsWith('blob:')) return false;
  return true;
}

/**
 * Deterministically refines an AssetVisionAnalysis record so that application/website screenshots
 * or product showcases that happen to contain a visible company logo are classified as
 * `screenshot` (`ui_screenshot`) or `product` (`product_image`) rather than an isolated `logo`.
 */
export function refineAssetVisionClassification(record: AssetVisionAnalysis): AssetVisionAnalysis {
  if (!record || record.status !== 'completed') return record;

  const textCorpus = [
    record.description || '',
    record.assetName || '',
    ...(Array.isArray(record.semanticTags) ? record.semanticTags : []),
  ]
    .join(' ')
    .toLowerCase();

  const cats = Array.isArray(record.categories) ? [...record.categories] : [];

  const screenshotIndicators = [
    'واجهة',
    'لقطة شاشة',
    'لوحة تحكم',
    'تايم لاين',
    'شاشة',
    'نافذة',
    'متصفح',
    'محرر',
    'قائمة',
    'أزرار',
    'تطبيق',
    'موقع',
    'صفحة',
    'شريط أدوات',
    'لوحة',
    'screenshot',
    'interface',
    'dashboard',
    'timeline',
    'workspace',
    'browser',
    'sidebar',
    'toolbar',
    'editor',
    'panel',
    'window',
    'app screen',
  ];

  const isolatedLogoIndicators = [
    'شعار معزول',
    'خلفية شفافة',
    'شعار فقط',
    'isolated logo',
    'wordmark only',
  ];

  const hasScreenshotEvidence =
    cats.includes('app_screenshot') ||
    cats.includes('website_screenshot') ||
    record.composition?.backgroundType === 'ui' ||
    screenshotIndicators.some((kw) => textCorpus.includes(kw));

  const w = record.imageWidth || 0;
  const h = record.imageHeight || 0;
  const isWideOpaque = !record.hasTransparency && w >= 900 && h > 0 && w / h >= 1.35;
  const hasIsolatedLogoEvidence =
    Boolean(record.hasTransparency) ||
    isolatedLogoIndicators.some((kw) => textCorpus.includes(kw)) ||
    (record.composition?.orientation === 'square' && !hasScreenshotEvidence);

  if (
    (record.detectedRole === 'logo' || record.legacyRole === 'logo') &&
    (hasScreenshotEvidence || (isWideOpaque && !hasIsolatedLogoEvidence))
  ) {
    const nextCats: AssetVisionCategory[] = Array.from(
      new Set([
        'app_screenshot' as AssetVisionCategory,
        ...cats.filter((c) => c !== 'company_logo' && c !== 'brand_symbol'),
      ])
    );
    return {
      ...record,
      detectedRole: 'screenshot',
      legacyRole: 'ui_screenshot',
      categories: nextCats,
    };
  }

  return record;
}

/**
 * Converts a legacy VisionAnalysisResult into a canonical AssetVisionAnalysis record.
 */
export function visionResultToAssetAnalysis(
  assetId: string,
  assetUrl: string,
  assetName: string,
  result: VisionAnalysisResult
): AssetVisionAnalysis {
  const rawRole = result.detectedRole;
  const legacyRole: NonNullable<AssetVisionAnalysis['legacyRole']> =
    rawRole === 'logo' ||
    rawRole === 'product_image' ||
    rawRole === 'main_footage' ||
    rawRole === 'supporting_visual' ||
    rawRole === 'ui_screenshot'
      ? rawRole
      : 'supporting_visual';
  const canonicalRole: AssetVisionDetectedRole =
    result.canonicalRole ||
    (legacyRole === 'logo'
      ? 'logo'
      : legacyRole === 'product_image'
        ? 'product'
        : legacyRole === 'ui_screenshot'
          ? 'screenshot'
          : legacyRole === 'main_footage'
            ? 'broll'
            : 'other');

  const categories: AssetVisionCategory[] =
    Array.isArray(result.categories) && result.categories.length > 0
      ? result.categories
      : [
          canonicalRole === 'logo'
            ? 'company_logo'
            : canonicalRole === 'product'
              ? 'product_image'
              : canonicalRole === 'screenshot'
                ? 'app_screenshot'
                : 'generic_reference',
        ];

  const extractedText =
    result.extractedText ||
    (Array.isArray(result.visibleText) && result.visibleText.length > 0
      ? result.visibleText.join(' | ')
      : undefined);

  return refineAssetVisionClassification({
    assetId,
    assetUrl,
    assetName,
    status: 'completed',
    analyzedAt: result.analyzedAt || new Date().toISOString(),
    modelVersion: result.modelVersion || `${result.modelUsed || 'google/gemma-4-31B-it'}@v2.2`,
    contentHash: result.contentHash || normalizeAssetUrlSignature(assetUrl),
    description: result.description || 'صورة مرئية في مكتبة المشروع',
    categories,
    semanticTags: Array.isArray(result.semanticTags)
      ? result.semanticTags
      : Array.isArray(result.objects)
        ? result.objects
        : [],
    detectedRole: canonicalRole,
    legacyRole,
    extractedText,
    textLanguage: result.textLanguage,
    brandName: result.brandName,
    dominantColors: result.dominantColors,
    aspectRatio: result.aspectRatio,
    imageWidth: result.imageWidth,
    imageHeight: result.imageHeight,
    hasTransparency: result.hasTransparency,
    composition: result.composition,
    ...(result.regions ? { regions: result.regions } : {}),
    ...(result.primaryRegion ? { primaryRegion: result.primaryRegion } : {}),
    ...(result.suggestedFocusRegion ? { suggestedFocusRegion: result.suggestedFocusRegion } : {}),
    ...(result.readability ? { readability: result.readability } : {}),
    confidence: typeof result.confidence === 'number' ? result.confidence : 0.85,
  });
}

class AssetIntelligenceManager {
  private analysesByProject = new Map<string, Record<string, AssetVisionAnalysis>>();
  private excludedByProject = new Map<string, Set<string>>();
  private queue: QueueTask[] = [];
  private activeCount = 0;
  private activeAssetIds = new Set<string>();
  private listeners = new Set<() => void>();
  private metadataUpdaterByProject = new Map<
    string,
    (updater: (prev: ProjectAIMetadata | undefined) => ProjectAIMetadata | undefined) => void
  >();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.error('[AssetIntelligenceManager] Listener error:', err);
      }
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('project-asset-intelligence-updated'));
    }
  }

  public registerMetadataUpdater(
    projectId: string,
    updater: (fn: (prev: ProjectAIMetadata | undefined) => ProjectAIMetadata | undefined) => void
  ) {
    if (!projectId) return;
    this.metadataUpdaterByProject.set(projectId, updater);
  }

  private loadProjectMap(projectId: string): Record<string, AssetVisionAnalysis> {
    if (!projectId) return {};
    let map = this.analysesByProject.get(projectId);
    if (map) return map;

    map = {};
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            Object.entries(parsed).forEach(([id, entry]: [string, any]) => {
              if (entry && typeof entry === 'object' && entry.assetId) {
                // Reset any stale 'analyzing' or 'pending' state from an interrupted session
                const status: AssetVisionStatus =
                  entry.status === 'completed'
                    ? 'completed'
                    : entry.status === 'failed'
                      ? 'failed'
                      : 'pending';
                map![id] = refineAssetVisionClassification({ ...entry, status });
              }
            });
          }
        }
      } catch {
        // Ignore storage read errors
      }
    }
    this.analysesByProject.set(projectId, map);
    return map;
  }

  private saveProjectMap(projectId: string, map: Record<string, AssetVisionAnalysis>) {
    if (!projectId) return;
    this.analysesByProject.set(projectId, map);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(map));
      } catch {
        // Ignore quota errors
      }
    }

    // Sync completed analyses into studio aiMetadata for project JSON persistence
    const updater = this.metadataUpdaterByProject.get(projectId);
    if (updater) {
      const completedOnly: Record<string, AssetVisionAnalysis> = {};
      Object.entries(map).forEach(([k, v]) => {
        if (v && v.status === 'completed') {
          completedOnly[k] = v;
        }
      });
      const excluded = Array.from(this.getExcludedSet(projectId));
      updater((prev) => {
        const prevAnalysesJson = JSON.stringify(prev?.assetAnalyses || {});
        const nextAnalysesJson = JSON.stringify(completedOnly);
        const prevExcludedJson = JSON.stringify(prev?.excludedAssetIds || []);
        const nextExcludedJson = JSON.stringify(excluded);
        if (prev && prevAnalysesJson === nextAnalysesJson && prevExcludedJson === nextExcludedJson) {
          return prev;
        }
        return {
          ...(prev || {}),
          assetAnalyses: completedOnly,
          excludedAssetIds: excluded,
        };
      });
    }
  }

  public getExcludedSet(projectId: string): Set<string> {
    if (!projectId) return new Set();
    let set = this.excludedByProject.get(projectId);
    if (set) return set;

    set = new Set<string>();
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${EXCLUDED_STORAGE_PREFIX}${projectId}`);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            arr.forEach((id) => {
              if (typeof id === 'string') set!.add(id);
            });
          }
        }
      } catch {
        // Ignore
      }
    }
    this.excludedByProject.set(projectId, set);
    return set;
  }

  public setAssetExcluded(projectId: string, assetId: string, excluded: boolean) {
    if (!projectId || !assetId) return;
    const set = new Set(this.getExcludedSet(projectId));
    if (excluded) {
      set.add(assetId);
    } else {
      set.delete(assetId);
    }
    this.excludedByProject.set(projectId, set);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `${EXCLUDED_STORAGE_PREFIX}${projectId}`,
          JSON.stringify(Array.from(set))
        );
      } catch {
        // Ignore
      }
    }
    const map = this.loadProjectMap(projectId);
    this.saveProjectMap(projectId, map);
    this.notify();
  }

  /**
   * Hydrates persisted analyses from ProjectAIMetadata loaded from Hasura blocks_json.
   */
  public hydrateFromProjectMetadata(projectId: string, aiMetadata?: ProjectAIMetadata | null) {
    if (!projectId || !aiMetadata) return;
    const current = { ...this.loadProjectMap(projectId) };
    let changed = false;

    if (aiMetadata.assetAnalyses && typeof aiMetadata.assetAnalyses === 'object') {
      Object.entries(aiMetadata.assetAnalyses).forEach(([assetId, record]) => {
        if (!record || !record.assetId) return;
        const existing = current[assetId];
        if (!existing || existing.status !== 'completed') {
          current[assetId] = refineAssetVisionClassification({
            ...record,
            status: 'completed',
          });
          changed = true;
        }
      });
    }

    if (Array.isArray(aiMetadata.excludedAssetIds)) {
      const set = this.getExcludedSet(projectId);
      aiMetadata.excludedAssetIds.forEach((id) => {
        if (typeof id === 'string' && !set.has(id)) {
          set.add(id);
          changed = true;
        }
      });
      this.excludedByProject.set(projectId, set);
    }

    if (changed) {
      this.analysesByProject.set(projectId, current);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(current));
        } catch {
          // Ignore
        }
      }
      this.notify();
    }
  }

  public getProjectAnalyses(projectId: string): Record<string, AssetVisionAnalysis> {
    return { ...this.loadProjectMap(projectId) };
  }

  public getAssetAnalysis(projectId: string, assetId: string, assetUrl?: string): AssetVisionAnalysis | undefined {
    const map = this.loadProjectMap(projectId);
    if (map[assetId]) return map[assetId];
    if (assetUrl) {
      const targetSig = normalizeAssetUrlSignature(assetUrl);
      if (targetSig) {
        const match = Object.values(map).find(
          (item) =>
            item.status === 'completed' &&
            normalizeAssetUrlSignature(item.assetUrl) === targetSig
        );
        if (match) return match;
      }
    }
    return undefined;
  }

  /**
   * Stores a pre-computed analysis directly (e.g. when AIDirectorPanel or another caller
   * receives an immediate analysis response).
   */
  public recordCompletedAnalysis(projectId: string, analysis: AssetVisionAnalysis) {
    if (!projectId || !analysis?.assetId) return;
    const map = { ...this.loadProjectMap(projectId) };
    map[analysis.assetId] = {
      ...analysis,
      status: 'completed',
    };
    this.saveProjectMap(projectId, map);
    this.notify();
  }

  /**
   * Enqueues a single asset for Vision analysis if not already analyzed (unless forceRetry is true).
   */
  public enqueueAsset(params: {
    projectId: string;
    asset: ProjectImageAssetDescriptor;
    token?: string | null;
    scriptContext?: string;
    aspectRatio?: string;
    forceRetry?: boolean;
  }) {
    const { projectId, asset, token, scriptContext, aspectRatio, forceRetry } = params;
    if (!projectId || !asset?.assetId || !asset.assetUrl) return;
    if (!isSupportedRasterImageUrl(asset.assetUrl, asset.assetName)) return;

    const map = { ...this.loadProjectMap(projectId) };
    const existing = map[asset.assetId];
    const incomingUrlSig = normalizeAssetUrlSignature(asset.assetUrl);

    // Check if an identical image URL in the project already has a completed analysis
    if (!forceRetry && (!existing || existing.status !== 'completed') && incomingUrlSig) {
      const matchingByUrl = Object.values(map).find(
        (item) =>
          item.status === 'completed' &&
          normalizeAssetUrlSignature(item.assetUrl) === incomingUrlSig &&
          item.description
      );
      if (matchingByUrl) {
        map[asset.assetId] = {
          ...matchingByUrl,
          assetId: asset.assetId,
          assetUrl: asset.assetUrl,
          assetName: asset.assetName || matchingByUrl.assetName,
        };
        this.saveProjectMap(projectId, map);
        this.notify();
        return;
      }
    }

    // Reuse existing completed analysis if unchanged
    if (
      !forceRetry &&
      existing &&
      existing.status === 'completed' &&
      existing.description &&
      (!existing.assetUrl || normalizeAssetUrlSignature(existing.assetUrl) === incomingUrlSig)
    ) {
      return;
    }

    // Avoid duplicate queueing if already pending or analyzing
    const taskKey = `${projectId}:${asset.assetId}`;
    if (this.activeAssetIds.has(taskKey)) return;
    if (this.queue.some((q) => q.projectId === projectId && q.asset.assetId === asset.assetId)) {
      return;
    }

    map[asset.assetId] = {
      ...(existing || {
        assetId: asset.assetId,
        analyzedAt: new Date().toISOString(),
        modelVersion: 'google/gemma-4-31B-it@v2.1',
        description: '',
        categories: ['other'],
        semanticTags: [],
        detectedRole: 'other',
        confidence: 0,
      }),
      assetId: asset.assetId,
      assetUrl: asset.assetUrl,
      assetName: asset.assetName,
      status: 'pending',
      errorMessage: undefined,
    };

    this.saveProjectMap(projectId, map);
    this.queue.push({
      projectId,
      asset,
      token,
      scriptContext,
      aspectRatio,
      forceRetry,
    });
    this.notify();
    void this.processQueue();
  }

  /**
   * Inspects all project image assets and queues any unanalyzed images in the background
   * using bounded concurrency.
   */
  public syncAndBackfillProjectAssets(params: {
    projectId: string;
    assets: ProjectImageAssetDescriptor[];
    token?: string | null;
    scriptContext?: string;
    aspectRatio?: string;
  }) {
    const { projectId, assets, token, scriptContext, aspectRatio } = params;
    if (!projectId || !Array.isArray(assets)) return;

    for (const asset of assets) {
      if (!asset?.assetId || !asset.assetUrl) continue;
      if (!isSupportedRasterImageUrl(asset.assetUrl, asset.assetName)) continue;

      const existing = this.getAssetAnalysis(projectId, asset.assetId, asset.assetUrl);
      if (existing && existing.status === 'completed') {
        // Ensure canonical assetId is mapped if matched by URL signature
        const map = this.loadProjectMap(projectId);
        if (!map[asset.assetId]) {
          map[asset.assetId] = {
            ...existing,
            assetId: asset.assetId,
            assetUrl: asset.assetUrl,
            assetName: asset.assetName || existing.assetName,
          };
          this.saveProjectMap(projectId, map);
        }
        continue;
      }
      if (existing && existing.status === 'failed') {
        // Keep failed status visible until user clicks Retry (do not infinite-loop failed calls)
        continue;
      }

      this.enqueueAsset({
        projectId,
        asset,
        token,
        scriptContext,
        aspectRatio,
        forceRetry: false,
      });
    }
  }

  private async processQueue() {
    while (this.activeCount < MAX_CONCURRENT_ANALYSES && this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) break;

      const taskKey = `${task.projectId}:${task.asset.assetId}`;
      this.activeCount++;
      this.activeAssetIds.add(taskKey);

      // Mark status as analyzing
      const mapStart = { ...this.loadProjectMap(task.projectId) };
      if (mapStart[task.asset.assetId]) {
        mapStart[task.asset.assetId] = {
          ...mapStart[task.asset.assetId],
          status: 'analyzing',
          errorMessage: undefined,
        };
        this.saveProjectMap(task.projectId, mapStart);
        this.notify();
      }

      void this.executeTask(task).finally(() => {
        this.activeCount--;
        this.activeAssetIds.delete(taskKey);
        this.notify();
        void this.processQueue();
      });
    }
  }

  private async executeTask(task: QueueTask) {
    const { projectId, asset, token, scriptContext, aspectRatio } = task;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/director/analyze-asset', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          assetId: asset.assetId,
          assetUrl: asset.assetUrl,
          imageData: asset.imageData,
          assetName: asset.assetName,
          userRole: asset.userRole,
          scriptContext,
          aspectRatio,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.analysis) {
        throw new Error(data.error || `فشل تحليل الصورة (${res.status})`);
      }

      const canonical: AssetVisionAnalysis =
        data.assetVisionAnalysis ||
        visionResultToAssetAnalysis(asset.assetId, asset.assetUrl, asset.assetName, data.analysis);

      const mapDone = { ...this.loadProjectMap(projectId) };
      mapDone[asset.assetId] = {
        ...canonical,
        assetId: asset.assetId,
        assetUrl: asset.assetUrl,
        assetName: asset.assetName || canonical.assetName,
        status: 'completed',
        errorMessage: undefined,
      };
      this.saveProjectMap(projectId, mapDone);
    } catch (err: any) {
      const errorMsg = err?.message || 'فشل تحليل الصورة بالذكاء الاصطناعي';
      console.warn(`[AssetIntelligenceManager] Failed to analyze asset ${asset.assetId}:`, errorMsg);
      const mapFail = { ...this.loadProjectMap(projectId) };
      const prev = mapFail[asset.assetId];
      mapFail[asset.assetId] = {
        ...(prev || {
          assetId: asset.assetId,
          assetUrl: asset.assetUrl,
          assetName: asset.assetName,
          analyzedAt: new Date().toISOString(),
          modelVersion: 'google/gemma-4-31B-it@v2.1',
          description: '',
          categories: ['other'],
          semanticTags: [],
          detectedRole: 'other',
          confidence: 0,
        }),
        status: 'failed',
        errorMessage: errorMsg,
      };
      this.saveProjectMap(projectId, mapFail);
    }
  }
}

export const assetIntelligenceManager = new AssetIntelligenceManager();

/**
 * React hook for observing real-time project asset Vision intelligence status & results.
 */
export function useProjectAssetIntelligence(
  projectId: string,
  aiMetadata?: ProjectAIMetadata | null,
  setAiMetadata?: (updater: (prev: ProjectAIMetadata | undefined) => ProjectAIMetadata | undefined) => void
) {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    if (setAiMetadata) {
      assetIntelligenceManager.registerMetadataUpdater(projectId, setAiMetadata);
    }
    if (aiMetadata) {
      assetIntelligenceManager.hydrateFromProjectMetadata(projectId, aiMetadata);
    }
  }, [projectId, aiMetadata, setAiMetadata]);

  useEffect(() => {
    return assetIntelligenceManager.subscribe(() => {
      setTick((t) => t + 1);
    });
  }, []);

  const analyses = projectId ? assetIntelligenceManager.getProjectAnalyses(projectId) : {};
  const excludedSet = projectId ? assetIntelligenceManager.getExcludedSet(projectId) : new Set<string>();

  const retryAsset = useCallback(
    (asset: ProjectImageAssetDescriptor, token?: string | null, scriptContext?: string) => {
      if (!projectId) return;
      assetIntelligenceManager.enqueueAsset({
        projectId,
        asset,
        token,
        scriptContext,
        forceRetry: true,
      });
    },
    [projectId]
  );

  const toggleAssetExcluded = useCallback(
    (assetId: string, excluded: boolean) => {
      if (!projectId) return;
      assetIntelligenceManager.setAssetExcluded(projectId, assetId, excluded);
    },
    [projectId]
  );

  const enqueueAsset = useCallback(
    (params: Parameters<typeof assetIntelligenceManager.enqueueAsset>[0]) => {
      assetIntelligenceManager.enqueueAsset(params);
    },
    []
  );

  const syncAndBackfillProjectAssets = useCallback(
    (params: Parameters<typeof assetIntelligenceManager.syncAndBackfillProjectAssets>[0]) => {
      assetIntelligenceManager.syncAndBackfillProjectAssets(params);
    },
    []
  );

  return {
    analyses,
    excludedSet,
    retryAsset,
    toggleAssetExcluded,
    enqueueAsset,
    syncAndBackfillProjectAssets,
  };
}

