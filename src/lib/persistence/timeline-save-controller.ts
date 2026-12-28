import { structureTimelineData } from '@/lib/timeline-adapters';
import { computeAiMetadataDelta } from '@/lib/timeline-revision';
import {
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from './creative-metadata-compactor';
import type {
  AssetSlot,
  ProjectAIMetadata,
  SharedStyleTokens,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
} from '@/lib/types';

export const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 600;
export const LIVE_STREAM_AUTOSAVE_DEBOUNCE_MS = 1500;

export interface TimelineSaveOptions {
  force?: boolean;
  keepalive?: boolean;
  silent?: boolean;
  debounceMs?: number;
}

export interface TimelineSnapshotInput {
  items: TimelineItem[];
  layers: TimelineLayer[];
  scenes?: VideoSceneDefinition[];
  assetSlots?: Record<string, AssetSlot>;
  styleTokens?: SharedStyleTokens;
  aiMetadata?: ProjectAIMetadata;
}

/**
 * Serializes a canonical dirty-comparison snapshot for Timeline persistence.
 * Normalizes `layers` to persistent track headers and normalizes `aiMetadata`
 * via `compactProjectAiMetadataForPersistence` so hydrated in-memory Creative Brain
 * documents (`masterDocument` + `.baseline`) and compacted persisted metadata compare equal.
 */
export function serializeTimelinePersistenceSnapshot(input: TimelineSnapshotInput): string {
  const normalizedLayers = (input.layers || []).map((l) => ({
    id: l.id,
    name: l.name,
    type: l.type,
    order: l.order,
    isLocked: l.isLocked,
    isVisible: l.isVisible,
    isMuted: l.isMuted,
  }));

  return JSON.stringify({
    items: input.items || [],
    layers: normalizedLayers,
    scenes: input.scenes || [],
    assetSlots: input.assetSlots || {},
    styleTokens: input.styleTokens,
    aiMetadata: compactProjectAiMetadataForPersistence(input.aiMetadata),
  });
}

export interface TimelineSaveControllerDeps {
  getProjectId: () => string;
  getActivePresetId: () => string | undefined;
  getManualLayerCount: () => number;
  getAuthToken: () => string | null;
  layersStateRef: { current: TimelineLayer[] };
  scenesRef: { current: VideoSceneDefinition[] };
  assetSlotsRef: { current: Record<string, AssetSlot> };
  styleTokensRef: { current: SharedStyleTokens | undefined };
  aiMetadataRef: { current: ProjectAIMetadata | undefined };
  schemaRevisionRef: { current: string };
  timelineRevisionRef: { current: number };
  baselineAiMetadataRef: { current: ProjectAIMetadata | undefined };
  lastSavedTimelineStateRef: { current: string };
  onSyncLayersState: (layers: TimelineLayer[]) => void;
  onStatusChange: (status: 'saved' | 'saving' | 'unsaved' | 'error') => void;
  onConflictReconcile: (conflictBody: { currentRevision?: number; latestBlocksJson?: any }) => Promise<void>;
  onSaveError?: (error: Error, opts?: TimelineSaveOptions) => void;
  fetchImpl?: typeof fetch;
}

/**
 * Deterministic client-side Timeline Save Controller:
 * - Serializes concurrent in-tab saves onto a single promise queue.
 * - Performs a dirty-snapshot + delta recheck when a queued save is dequeued so redundant
 *   autosaves short-circuit with zero network traffic while `{ force: true }` saves always execute.
 * - Compacts redundant Creative Brain `masterDocument` and `.baseline` copies before network send.
 * - Synchronizes `timelineRevisionRef`, `baselineAiMetadataRef`, `layersStateRef`, and
 *   `lastSavedTimelineStateRef` BEFORE notifying React `setLayersState`, eliminating the
 *   self-triggering duplicate-autosave feedback loop on fresh projects.
 * - Never discards a failed save silently: preserves dirty snapshot state for retry, flips
 *   status to `'error'`, and notifies `onSaveError` even on silent autosaves.
 */
export class TimelineSaveController {
  private queue: Promise<void> = Promise.resolve();
  private readonly deps: TimelineSaveControllerDeps;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSave: { items: TimelineItem[]; opts?: TimelineSaveOptions } | null = null;
  private pendingWaiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

  constructor(deps: TimelineSaveControllerDeps) {
    this.deps = deps;
  }

  public hasPendingSave(): boolean {
    return this.pendingTimer !== null || this.pendingSave !== null;
  }

  /**
   * Cancels any scheduled debounced save timer without triggering network I/O
   * (e.g. on React unmount). Resolves pending coalesced waiters cleanly.
   */
  public cancelPendingSave(): void {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.pendingSave = null;
    const waiters = this.pendingWaiters;
    this.pendingWaiters = [];
    for (const w of waiters) {
      w.resolve();
    }
  }

  /**
   * Coalesces rapid bursts of timeline mutations (such as progressive AI Director SSE
   * scene/asset arrivals) into a single serialized CAS save after `debounceMs` (default 1500ms),
   * keeping `expectedRevision` strictly monotonic and preventing 409 CAS storms.
   */
  public scheduleCoalescedSave(
    itemsToSave: TimelineItem[],
    opts?: TimelineSaveOptions
  ): Promise<void> {
    const debounceMs = Math.max(
      0,
      typeof opts?.debounceMs === 'number' && Number.isFinite(opts.debounceMs)
        ? opts.debounceMs
        : LIVE_STREAM_AUTOSAVE_DEBOUNCE_MS
    );

    const prevOpts = this.pendingSave?.opts;
    this.pendingSave = {
      items: itemsToSave,
      opts: {
        silent: opts?.silent ?? prevOpts?.silent ?? true,
        force: Boolean(opts?.force || prevOpts?.force),
        keepalive: Boolean(opts?.keepalive || prevOpts?.keepalive),
      },
    };

    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }

    return new Promise<void>((resolve, reject) => {
      this.pendingWaiters.push({ resolve, reject });
      this.pendingTimer = setTimeout(() => {
        this.pendingTimer = null;
        void this.drainPendingSave();
      }, debounceMs);
    });
  }

  /**
   * Immediately cancels any pending debounce timer and flushes the latest timeline snapshot
   * through the serialized CAS queue (or waits for the active queue tail if nothing is pending).
   */
  public flushPendingSave(
    itemsOverride?: TimelineItem[],
    opts?: TimelineSaveOptions
  ): Promise<void> {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }

    const pending = this.pendingSave;
    const waiters = this.pendingWaiters;
    this.pendingSave = null;
    this.pendingWaiters = [];

    const itemsToFlush = itemsOverride ?? pending?.items;
    if (!itemsToFlush) {
      return this.queue.then(() => {
        for (const w of waiters) w.resolve();
      });
    }

    const mergedOpts: TimelineSaveOptions = {
      silent: opts?.silent ?? pending?.opts?.silent,
      force: Boolean(opts?.force || pending?.opts?.force),
      keepalive: Boolean(opts?.keepalive || pending?.opts?.keepalive),
    };

    const p = this.saveTimeline(itemsToFlush, mergedOpts);
    p.then(
      () => {
        for (const w of waiters) w.resolve();
      },
      (err) => {
        for (const w of waiters) w.reject(err);
      }
    );
    return p;
  }

  private drainPendingSave(): Promise<void> {
    const pending = this.pendingSave;
    const waiters = this.pendingWaiters;
    this.pendingSave = null;
    this.pendingWaiters = [];

    if (!pending) {
      for (const w of waiters) w.resolve();
      return Promise.resolve();
    }

    const p = this.saveTimeline(pending.items, pending.opts);
    p.then(
      () => {
        for (const w of waiters) w.resolve();
      },
      (err) => {
        for (const w of waiters) w.reject(err);
      }
    );
    return p.catch(() => {});
  }

  public saveTimeline(itemsToSave: TimelineItem[], opts?: TimelineSaveOptions): Promise<void> {
    // If an explicit save executes while a debounced autosave is armed, supersede the older
    // debounced timer so it cannot fire afterward with a stale snapshot.
    let supersededWaiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.pendingSave = null;
      supersededWaiters = this.pendingWaiters;
      this.pendingWaiters = [];
    }
    const runSingleSave = async (): Promise<void> => {
      const {
        getProjectId,
        getActivePresetId,
        getManualLayerCount,
        getAuthToken,
        layersStateRef,
        scenesRef,
        assetSlotsRef,
        styleTokensRef,
        aiMetadataRef,
        schemaRevisionRef,
        timelineRevisionRef,
        baselineAiMetadataRef,
        lastSavedTimelineStateRef,
        onSyncLayersState,
        onStatusChange,
        onConflictReconcile,
        onSaveError,
      } = this.deps;

      const fetchFn = this.deps.fetchImpl || fetch;
      const force = Boolean(opts?.force);

      const currentAiMetaRaw = aiMetadataRef.current;
      const hasAnalyzedAssets =
        Boolean(currentAiMetaRaw?.assetAnalyses) &&
        Object.keys(currentAiMetaRaw?.assetAnalyses || {}).length > 0;
      const hasCreativeBrainOrChat = Boolean(
        currentAiMetaRaw?.creativeProductionPlan ||
          currentAiMetaRaw?.compiledCreativeProject ||
          currentAiMetaRaw?.classicDirectorPlan ||
          currentAiMetaRaw?.classicDirectorProduction ||
          currentAiMetaRaw?.creationChat
      );

      // 1. Empty-wipe safety guard (unless forced)
      if (
        !force &&
        !itemsToSave.length &&
        layersStateRef.current.length === 0 &&
        (!scenesRef.current || scenesRef.current.length === 0) &&
        !hasAnalyzedAssets &&
        !hasCreativeBrainOrChat
      ) {
        return;
      }

      const layersBeforeStructure = layersStateRef.current;
      const scenesSnapshot = scenesRef.current || [];
      const assetSlotsSnapshot = assetSlotsRef.current || {};
      const styleTokensSnapshot = styleTokensRef.current;

      // 2. Build V2 structured timeline payload
      const structuredData = structureTimelineData(
        itemsToSave,
        getManualLayerCount(),
        getActivePresetId() || '16:9',
        layersBeforeStructure,
        {
          scenes: scenesSnapshot,
          assetSlots: assetSlotsSnapshot,
          styleTokens: styleTokensSnapshot,
          schemaRevision: schemaRevisionRef.current,
        }
      );

      if (
        structuredData.kind !== 'projectData' ||
        structuredData.version !== 2 ||
        !Array.isArray(structuredData.layers)
      ) {
        onStatusChange('error');
        const schemaErr = new Error('Invalid timeline schema assertion failed');
        onSaveError?.(schemaErr, opts);
        if (opts?.silent) return;
        throw schemaErr;
      }

      // 3. Compact Creative Brain metadata deterministically before diffing & network send
      const compactedCurrentAiMeta = compactProjectAiMetadataForPersistence(currentAiMetaRaw);
      const compactedBaselineAiMeta = compactProjectAiMetadataForPersistence(
        baselineAiMetadataRef.current
      );
      const aiMetadataDelta = computeAiMetadataDelta(
        compactedBaselineAiMeta,
        compactedCurrentAiMeta
      );

      // Candidate post-save snapshot using `structuredData.layers`
      const candidateSnapshot = serializeTimelinePersistenceSnapshot({
        items: itemsToSave,
        layers: structuredData.layers,
        scenes: scenesSnapshot,
        assetSlots: assetSlotsSnapshot,
        styleTokens: styleTokensSnapshot,
        aiMetadata: compactedCurrentAiMeta,
      });

      // Also check snapshot against current `layersBeforeStructure` (for fresh empty-layer projects
      // before any save has synthesized a default layer, `layersChanged` with an actual dirty trigger
      // should execute once, whereas a dequeued redundant save after Save #1 already synced
      // `structuredData.layers` into `lastSavedTimelineStateRef.current` will match `candidateSnapshot`!)
      const preStructureSnapshot = serializeTimelinePersistenceSnapshot({
        items: itemsToSave,
        layers: layersBeforeStructure,
        scenes: scenesSnapshot,
        assetSlots: assetSlotsSnapshot,
        styleTokens: styleTokensSnapshot,
        aiMetadata: compactedCurrentAiMeta,
      });

      // 4. Dequeue Dirty-Snapshot Recheck: exit immediately with zero network traffic if already saved
      if (
        !force &&
        lastSavedTimelineStateRef.current &&
        !aiMetadataDelta &&
        (candidateSnapshot === lastSavedTimelineStateRef.current ||
          preStructureSnapshot === lastSavedTimelineStateRef.current)
      ) {
        return;
      }

      const expectedRevision = timelineRevisionRef.current;
      const projectId = getProjectId();
      const currentToken = getAuthToken();

      const payloadString = JSON.stringify({
        projectId,
        blocksJson: structuredData,
        expectedRevision,
        ...(aiMetadataDelta ? { aiMetadataDelta } : {}),
      });

      const shouldKeepalive = Boolean(opts?.keepalive && payloadString.length < 60_000);
      const fetchOptions: RequestInit = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
        },
        body: payloadString,
      };
      if (shouldKeepalive) {
        fetchOptions.keepalive = true;
      }

      try {
        onStatusChange('saving');
        const res = await fetchFn('/api/project/save-timeline', fetchOptions);

        if (res.status === 409) {
          const conflictData = await res.json().catch(() => ({}));
          await onConflictReconcile(conflictData);
          if (opts?.silent) return;
          throw new Error('Timeline updated from newer server version (409 conflict reconciled).');
        }

        if (!res.ok) {
          onStatusChange('error');
          const errData = await res.json().catch(() => ({}));
          const httpErr = new Error(errData?.error || `HTTP ${res.status}`);
          (httpErr as any).__notifiedSaveError = true;
          onSaveError?.(httpErr, opts);
          if (opts?.silent) return;
          throw httpErr;
        }

        const savedBody = await res.json().catch(() => ({}));

        // 5. Strict Post-Save Synchronization Order:
        //    (a) Revision -> (b) Baseline AI Metadata -> (c) Layers Ref -> (d) Saved Snapshot -> (e) React Layers State
        if (typeof savedBody?.revision === 'number' && savedBody.revision >= 0) {
          timelineRevisionRef.current = savedBody.revision;
        } else {
          timelineRevisionRef.current = expectedRevision + 1;
        }

        const nextBaselineRaw =
          savedBody?.aiMetadata && typeof savedBody.aiMetadata === 'object'
            ? compactProjectAiMetadataForPersistence(
                hydrateProjectAiMetadataFromPersistence(savedBody.aiMetadata)
              )
            : compactedCurrentAiMeta;
        baselineAiMetadataRef.current = nextBaselineRaw
          ? JSON.parse(JSON.stringify(nextBaselineRaw))
          : undefined;

        const layersChangedFromPreSave =
          structuredData.layers.length !== layersBeforeStructure.length ||
          structuredData.layers.some((l, i) => l.id !== layersBeforeStructure[i]?.id);
        const layersUnchangedDuringFetch = layersStateRef.current === layersBeforeStructure;

        if (layersChangedFromPreSave && layersUnchangedDuringFetch) {
          layersStateRef.current = structuredData.layers;
        }

        // Record canonical saved snapshot BEFORE triggering React `setLayersState`
        // so the autosave useEffect sees `currentSnapshot === lastSavedTimelineStateRef.current`!
        lastSavedTimelineStateRef.current = serializeTimelinePersistenceSnapshot({
          items: itemsToSave,
          layers: layersStateRef.current,
          scenes: scenesSnapshot,
          assetSlots: assetSlotsSnapshot,
          styleTokens: styleTokensSnapshot,
          aiMetadata: nextBaselineRaw,
        });

        if (layersChangedFromPreSave && layersUnchangedDuringFetch) {
          onSyncLayersState(structuredData.layers);
        }

        onStatusChange('saved');
      } catch (err: any) {
        const message = String(err?.message || err || 'Timeline save failed');
        if (!message.includes('409 conflict reconciled')) {
          onStatusChange('error');
          const normalizedErr = err instanceof Error ? err : new Error(message);
          // Avoid double-invoking onSaveError if already invoked on !res.ok above
          if (!(normalizedErr as any).__notifiedSaveError) {
            onSaveError?.(normalizedErr, opts);
          }
        }
        if (opts?.silent) return;
        throw err;
      }
    };

    const wrapped = async () => {
      try {
        await runSingleSave();
      } catch (e: any) {
        if (e && typeof e === 'object') {
          e.__notifiedSaveError = true;
        }
        throw e;
      }
    };

    const queued = this.queue.then(wrapped, wrapped);
    if (supersededWaiters.length > 0) {
      queued.then(
        () => {
          for (const w of supersededWaiters) w.resolve();
        },
        (err) => {
          for (const w of supersededWaiters) w.reject(err);
        }
      );
    }
    this.queue = queued.catch(() => {});
    return queued;
  }
}
