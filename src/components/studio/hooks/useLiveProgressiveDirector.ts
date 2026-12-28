'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { StudioController } from '../studio-page/hooks/useStudioController';
import type {
  CreativeBriefInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import {
  SceneCompiler,
  type ProvisionalPlanStub,
  type SceneAssetSlotPatch,
} from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompiledCreativeProject,
  CompiledSceneResult,
} from '@/lib/creative-brain/compiler/types';
import {
  evaluateCreativeBrainExportReadiness,
  upsertCreativeBrainSceneToTimeline,
  type CreativeBrainExportReadiness,
  type HonestSceneReadinessStatus,
} from '@/lib/creative-brain/timeline-materializer';
import { resolvePendingAiSuggestion } from '@/lib/creative-brain/user-edit-protection';
import type {
  CreationSessionEvent,
  SceneSlotStatus,
  SessionPerformanceTelemetry,
} from '@/lib/creation-chat/session-events';
import type {
  CreationProductionJobRecord,
  PendingAiFieldSuggestion,
  TimelineItem,
} from '@/lib/types';

export type LiveDirectorSessionStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'pause_requested'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface LiveSceneSlotState {
  sceneId: string;
  sceneNumber: number;
  title: string;
  status: SceneSlotStatus;
  startTimeSec: number;
  durationSec: number;
  readinessStatus?: HonestSceneReadinessStatus;
  resolvedAssetCount: number;
  optionalDegradations: string[];
  criticalBlockers: string[];
  failedRequirementIds: string[];
  lastEventSeq: number;
}

export interface PendingSuggestionSummary {
  itemId: string;
  elementId?: string;
  label: string;
  field: string;
  suggestion: PendingAiFieldSuggestion;
}

export interface LiveSessionCounters {
  totalScenes: number;
  completedScenes: number;
  previewableScenes: number;
  verifiedAssets: number;
  proceduralDegradations: number;
  criticalBlockers: number;
}

export interface UseLiveProgressiveDirectorOptions {
  studio: StudioController;
  uiLang: 'ar' | 'en';
  onPlanUpdate?: (plan: CreativeProductionPlan) => void;
  onCompiledProjectUpdate?: (compiled: CompiledCreativeProject) => void;
}

export interface StartLiveGenerationOptions {
  revisionNonce?: number;
  forceRegenerate?: boolean;
  includeStockMedia?: boolean;
  includeSfx?: boolean;
  generateVoiceover?: boolean;
}

const ACTIVE_JOB_STATUSES = new Set(['queued', 'running']);
const MAX_SSE_RECONNECT_ATTEMPTS = 6;

function mapHonestReadinessToSlotStatus(
  readiness?: string
): SceneSlotStatus {
  switch (readiness) {
    case 'ready':
      return 'READY';
    case 'ready_with_optional_degradation':
      return 'DEGRADED_OPTIONAL';
    case 'blocked_critical':
      return 'BLOCKED_REQUIRED';
    case 'provisional':
      return 'PREVIEWABLE';
    default:
      return 'PREVIEWABLE';
  }
}

function mapSlotStatusToHonestReadiness(
  status?: SceneSlotStatus
): HonestSceneReadinessStatus {
  switch (status) {
    case 'READY':
      return 'ready';
    case 'DEGRADED_OPTIONAL':
      return 'ready_with_optional_degradation';
    case 'BLOCKED_REQUIRED':
    case 'FAILED':
      return 'blocked_critical';
    default:
      return 'provisional';
  }
}

function uniquePush(list: string[], value: string | undefined): string[] {
  if (!value) return list;
  return list.includes(value) ? list : [...list, value];
}

/**
 * Pure deterministic reducer updating ordered scene slot statuses from a replayable
 * `CreationSessionEvent`. Never fabricates progress percentages.
 */
export function applySessionEventToSceneSlots(
  prevSlots: LiveSceneSlotState[],
  event: CreationSessionEvent
): LiveSceneSlotState[] {
  const payload = event.payload || {};
  const map = new Map<string, LiveSceneSlotState>(
    prevSlots.map((s) => [s.sceneId, { ...s }])
  );

  const ensureSlot = (
    sceneId: string,
    defaults?: Partial<LiveSceneSlotState>
  ): LiveSceneSlotState => {
    const existing = map.get(sceneId);
    if (existing) {
      return {
        ...existing,
        ...(defaults?.title && !existing.title ? { title: defaults.title } : {}),
        ...(typeof defaults?.sceneNumber === 'number' && defaults.sceneNumber > 0
          ? { sceneNumber: defaults.sceneNumber }
          : {}),
        ...(typeof defaults?.startTimeSec === 'number'
          ? { startTimeSec: defaults.startTimeSec }
          : {}),
        ...(typeof defaults?.durationSec === 'number' && defaults.durationSec > 0
          ? { durationSec: defaults.durationSec }
          : {}),
      };
    }
    const inferredNum =
      defaults?.sceneNumber ??
      (Number((sceneId.match(/(\d+)/) || [])[1]) || map.size + 1);
    return {
      sceneId,
      sceneNumber: inferredNum,
      title: defaults?.title || `Scene ${inferredNum}`,
      status: defaults?.status || 'PLANNED',
      startTimeSec: defaults?.startTimeSec ?? 0,
      durationSec: defaults?.durationSec ?? 5,
      readinessStatus: defaults?.readinessStatus,
      resolvedAssetCount: defaults?.resolvedAssetCount ?? 0,
      optionalDegradations: defaults?.optionalDegradations || [],
      criticalBlockers: defaults?.criticalBlockers || [],
      failedRequirementIds: defaults?.failedRequirementIds || [],
      lastEventSeq: event.seq,
    };
  };

  if (event.type === 'storyboard_ready' || event.type === 'scene_slots_created') {
    const beats: any[] = Array.isArray(payload.timedBeats)
      ? payload.timedBeats
      : Array.isArray(payload.slots)
        ? payload.slots
        : Array.isArray(payload.scenes)
          ? payload.scenes
          : [];
    let cursor = 0;
    beats.forEach((b, idx) => {
      const sceneNumber = Number(b?.sceneNumber ?? idx + 1);
      const sceneId = String(
        b?.sceneId || `scene_${String(sceneNumber).padStart(2, '0')}`
      );
      const durationSec = Math.max(0.5, Number(b?.durationSec ?? b?.targetDurationSec ?? 5));
      const startTimeSec =
        typeof b?.startTimeSec === 'number' ? b.startTimeSec : Number(cursor.toFixed(3));
      cursor = startTimeSec + durationSec;
      const cur = ensureSlot(sceneId, {
        sceneNumber,
        title: String(b?.title || b?.beatName || b?.sceneTitle || `Scene ${sceneNumber}`),
        startTimeSec,
        durationSec,
        status: 'PLANNED',
      });
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sceneId, cur);
    });
  } else if (event.type === 'scene_planning_started') {
    const ids: string[] = Array.isArray(payload.sceneIds)
      ? payload.sceneIds
      : event.sceneId
        ? [event.sceneId]
        : [];
    const nums: number[] = Array.isArray(payload.sceneNumbers) ? payload.sceneNumbers : [];
    ids.forEach((sid, idx) => {
      const cur = ensureSlot(sid, { sceneNumber: nums[idx] });
      if (cur.status === 'PLANNED') {
        cur.status = 'COMPOSING';
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    });
    if (ids.length === 0 && nums.length > 0) {
      nums.forEach((num) => {
        const sid = `scene_${String(num).padStart(2, '0')}`;
        const cur = ensureSlot(sid, { sceneNumber: num });
        if (cur.status === 'PLANNED') cur.status = 'COMPOSING';
        cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
        map.set(sid, cur);
      });
    }
  } else if (event.type === 'scene_plan_ready' || event.type === 'scene_materialized') {
    const sc = payload.scene || payload.compiledScene;
    const sid = String(event.sceneId || sc?.sceneId || '');
    if (sid) {
      const cur = ensureSlot(sid, {
        sceneNumber: sc?.sceneNumber,
        title: sc?.title,
        startTimeSec: sc?.startTimeSec,
        durationSec: sc?.durationSec,
      });
      if (
        cur.status === 'PLANNED' ||
        cur.status === 'COMPOSING' ||
        cur.status === 'ASSET_PENDING'
      ) {
        cur.status = event.type === 'scene_materialized' ? 'PREVIEWABLE' : 'ASSET_PENDING';
      }
      if (!cur.readinessStatus) {
        cur.readinessStatus = 'provisional';
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'asset_resolution_started') {
    const sid = String(event.sceneId || payload.sceneId || '');
    if (sid) {
      const cur = ensureSlot(sid, { sceneNumber: payload.sceneNumber });
      if (cur.status === 'PLANNED' || cur.status === 'COMPOSING') {
        cur.status = 'ASSET_PENDING';
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'asset_resolved') {
    const sid = String(event.sceneId || payload.sceneId || '');
    const reqId = event.requirementId || payload.requirementId;
    if (sid) {
      const cur = ensureSlot(sid, { sceneNumber: payload.sceneNumber });
      cur.resolvedAssetCount += 1;
      if (reqId) {
        cur.failedRequirementIds = cur.failedRequirementIds.filter((id) => id !== reqId);
        cur.criticalBlockers = cur.criticalBlockers.filter((b) => !b.includes(reqId));
      }
      if (cur.status === 'PLANNED' || cur.status === 'COMPOSING' || cur.status === 'ASSET_PENDING') {
        cur.status = 'PREVIEWABLE';
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'asset_rejected') {
    const sid = String(event.sceneId || payload.sceneId || '');
    const reqId = event.requirementId || payload.requirementId;
    if (sid) {
      const cur = ensureSlot(sid, { sceneNumber: payload.sceneNumber });
      if (!payload.willRetry && reqId) {
        cur.failedRequirementIds = uniquePush(cur.failedRequirementIds, String(reqId));
        const reason = String(payload.reason || 'Asset rejected');
        if (payload.required === true) {
          cur.criticalBlockers = uniquePush(cur.criticalBlockers, `${reqId}: ${reason}`);
        } else {
          cur.optionalDegradations = uniquePush(cur.optionalDegradations, `${reqId}: ${reason}`);
        }
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'scene_updated') {
    const sid = String(event.sceneId || payload.sceneId || '');
    if (sid) {
      const cur = ensureSlot(sid, { sceneNumber: payload.sceneNumber });
      if (cur.status === 'PLANNED' || cur.status === 'COMPOSING' || cur.status === 'ASSET_PENDING') {
        cur.status = 'PREVIEWABLE';
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'scene_ready') {
    const sid = String(event.sceneId || payload.sceneId || '');
    if (sid) {
      const cur = ensureSlot(sid, { sceneNumber: payload.sceneNumber });
      const rawStatus = String(payload.status || payload.readinessStatus || 'ready');
      cur.status = mapHonestReadinessToSlotStatus(rawStatus);
      cur.readinessStatus = mapSlotStatusToHonestReadiness(cur.status);
      if (Array.isArray(payload.unresolvedRequiredIds)) {
        cur.failedRequirementIds = Array.from(
          new Set([...cur.failedRequirementIds, ...payload.unresolvedRequiredIds.map(String)])
        );
        if (payload.unresolvedRequiredIds.length > 0) {
          cur.criticalBlockers = payload.unresolvedRequiredIds.map(
            (id: string) => `Missing required asset: ${id}`
          );
        } else {
          cur.criticalBlockers = [];
        }
      }
      if (Array.isArray(payload.optionalDegradations)) {
        cur.optionalDegradations = payload.optionalDegradations.map(String);
      }
      cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
      map.set(sid, cur);
    }
  } else if (event.type === 'generation_failed' && event.sceneId) {
    const cur = ensureSlot(event.sceneId);
    cur.status = 'FAILED';
    cur.readinessStatus = 'blocked_critical';
    cur.criticalBlockers = uniquePush(
      cur.criticalBlockers,
      String(payload.error || 'Scene generation failed')
    );
    cur.lastEventSeq = Math.max(cur.lastEventSeq, event.seq);
    map.set(event.sceneId, cur);
  }

  return Array.from(map.values()).sort((a, b) => a.sceneNumber - b.sceneNumber);
}

/**
 * Computes strictly honest counts from live scene slots & export readiness.
 */
export function computeLiveSessionCounters(
  slots: LiveSceneSlotState[],
  exportReadiness?: CreativeBrainExportReadiness | null
): LiveSessionCounters {
  const totalScenes = slots.length;
  let completedScenes = 0;
  let previewableScenes = 0;
  let verifiedAssets = 0;
  let proceduralDegradations = 0;
  let slotCriticalBlockers = 0;

  for (const slot of slots) {
    if (slot.status === 'READY' || slot.status === 'DEGRADED_OPTIONAL') {
      completedScenes += 1;
      previewableScenes += 1;
    } else if (slot.status === 'PREVIEWABLE') {
      previewableScenes += 1;
    }
    verifiedAssets += slot.resolvedAssetCount;
    if (slot.status === 'DEGRADED_OPTIONAL' || slot.optionalDegradations.length > 0) {
      proceduralDegradations += Math.max(1, slot.optionalDegradations.length);
    }
    if (slot.status === 'BLOCKED_REQUIRED' || slot.status === 'FAILED') {
      slotCriticalBlockers += Math.max(1, slot.criticalBlockers.length);
    }
  }

  const criticalBlockers = Math.max(
    slotCriticalBlockers,
    exportReadiness?.criticalBlockers?.filter((b) => b.code !== 'EMPTY_TIMELINE').length || 0
  );

  return {
    totalScenes,
    completedScenes,
    previewableScenes,
    verifiedAssets,
    proceduralDegradations,
    criticalBlockers,
  };
}

/**
 * Extracts all deferred AI suggestions queued on user-modified timeline items or
 * embedded MotionGraphicsDocument elements so the HUD can render Accept AI / Keep Mine controls.
 */
export function extractPendingAiSuggestionsFromTimeline(
  items: TimelineItem[]
): PendingSuggestionSummary[] {
  const out: PendingSuggestionSummary[] = [];
  for (const item of items || []) {
    const itemPending = item.metadata?.pendingAiSuggestions;
    if (itemPending && typeof itemPending === 'object') {
      for (const [field, suggestion] of Object.entries(itemPending)) {
        if (!suggestion) continue;
        out.push({
          itemId: item.id,
          label: item.name || item.id,
          field,
          suggestion,
        });
      }
    }
    const elements = item.motionGraphics?.elements || [];
    for (const el of elements) {
      const elPending = el.pendingAiSuggestions;
      if (elPending && typeof elPending === 'object') {
        for (const [field, suggestion] of Object.entries(elPending)) {
          if (!suggestion) continue;
          out.push({
            itemId: item.id,
            elementId: el.id,
            label: `${item.name || item.sceneId || item.id} › ${el.name || el.id}`,
            field,
            suggestion,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Parses raw SSE text buffer into complete `{ id, event, data }` frames plus remaining carry-over.
 */
export function parseSseFrames(buffer: string): {
  frames: Array<{ id: string | null; event: string; data: string }>;
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() || '';
  const frames: Array<{ id: string | null; event: string; data: string }> = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let id: string | null = null;
    let event = 'message';
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      const colonIdx = rawLine.indexOf(':');
      const field = colonIdx >= 0 ? rawLine.slice(0, colonIdx).trim() : rawLine.trim();
      const value = colonIdx >= 0 ? rawLine.slice(colonIdx + 1).replace(/^ /, '') : '';
      if (field === 'id') id = value;
      else if (field === 'event') event = value;
      else if (field === 'data') dataLines.push(value);
    }

    if (dataLines.length > 0) {
      frames.push({ id, event, data: dataLines.join('\n') });
    }
  }

  return { frames, remainder };
}

function mapAssetEventPayloadToSlotPatch(
  payload: Record<string, any>,
  requirementId?: string
): SceneAssetSlotPatch | null {
  const asset = payload.asset || payload;
  const url = String(asset?.url || payload.url || '').trim();
  if (!url) return null;

  const effectiveReqId = String(requirementId || payload.requirementId || asset?.assetRequirementId || '');
  const provenance = (payload.provenance || {}) as Record<string, unknown>;
  const provider = String(payload.provider || asset?.provider || '').toLowerCase();
  const mediaType = String(asset?.mediaType || payload.mediaType || '').toLowerCase();
  const rawKind = String(payload.patchKind || payload.assetKind || asset?.assetKind || '').toLowerCase();
  const isAudioExt = /\.(mp3|wav|ogg|aac|m4a)(\?|$)/i.test(url);

  let kind: SceneAssetSlotPatch['kind'] = 'visual';
  if (
    rawKind === 'voiceover' ||
    rawKind === 'voice' ||
    effectiveReqId === 'voiceover' ||
    effectiveReqId.startsWith('voiceover_') ||
    'spokenScript' in provenance ||
    provider === 'elevenlabs'
  ) {
    kind = 'voiceover';
  } else if (
    rawKind === 'sfx' ||
    effectiveReqId.includes('sfx') ||
    'cueIndex' in provenance ||
    provider === 'synthesized_sfx' ||
    provider === 'sfxmint' ||
    mediaType === 'audio' ||
    isAudioExt
  ) {
    kind = 'sfx';
  } else if (
    rawKind === 'backdrop' ||
    rawKind === 'background' ||
    effectiveReqId.startsWith('atmospheric_broll_') ||
    effectiveReqId.startsWith('art_plate_') ||
    provenance.layerRole === 'atmospheric_backdrop'
  ) {
    kind = 'backdrop';
  } else if (rawKind === 'brand_logo' || rawKind === 'logo') {
    kind = 'brand_logo';
  } else if (rawKind === 'product_media' || rawKind === 'ui_screen' || rawKind === 'product_visual') {
    kind = 'product_media';
  } else if (rawKind === 'motion_video') {
    kind = 'motion_video';
  }

  return {
    kind,
    requirementId: requirementId || payload.requirementId || asset?.assetRequirementId,
    url,
    proxyUrl: asset?.proxyUrl || payload.proxyUrl,
    mediaType: asset?.mediaType || payload.mediaType,
    provider: payload.provider || asset?.provider,
    providerAssetId: asset?.providerAssetId || payload.providerAssetId,
    sourcePageUrl: asset?.sourcePageUrl || payload.sourcePageUrl,
    title: asset?.title || asset?.name || payload.title,
    license: asset?.license || payload.license,
    rankingScore: asset?.rankingScore ?? payload.rankingScore,
    matchReasons: asset?.matchReasons || payload.matchReasons,
    trimBeforeSec: asset?.trimBeforeSec ?? payload.trimBeforeSec,
    durationSec: asset?.durationSec ?? payload.durationSec,
    sfxIndex:
      typeof payload.sfxIndex === 'number'
        ? payload.sfxIndex
        : typeof provenance.cueIndex === 'number'
          ? provenance.cueIndex
          : undefined,
    sfxDescription:
      typeof payload.sfxDescription === 'string'
        ? payload.sfxDescription
        : typeof provenance.description === 'string'
          ? provenance.description
          : undefined,
    cueTimeOffsetSec:
      typeof payload.cueTimeOffsetSec === 'number'
        ? payload.cueTimeOffsetSec
        : typeof provenance.cueTimeOffsetSec === 'number'
          ? provenance.cueTimeOffsetSec
          : undefined,
    aiSourceRevision:
      typeof payload.aiSourceRevision === 'number' ? payload.aiSourceRevision : undefined,
  };
}

export function useLiveProgressiveDirector({
  studio,
  uiLang,
  onPlanUpdate,
  onCompiledProjectUpdate,
}: UseLiveProgressiveDirectorOptions) {
  const isAr = uiLang === 'ar';
  const [status, setStatus] = useState<LiveDirectorSessionStatus>('idle');
  const [jobId, setJobId] = useState<string | null>(null);
  const [generationSessionId, setGenerationSessionId] = useState<string | null>(null);
  const [sceneSlots, setSceneSlots] = useState<LiveSceneSlotState[]>([]);
  const [telemetry, setTelemetry] = useState<SessionPerformanceTelemetry | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [historyTruncatedRecovered, setHistoryTruncatedRecovered] = useState(false);
  const [lastEventSeq, setLastEventSeq] = useState(0);
  const [isControlBusy, setIsControlBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const lastSeqRef = useRef(0);
  const activeJobIdRef = useRef<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const statusRef = useRef<LiveDirectorSessionStatus>('idle');
  const planStubRef = useRef<ProvisionalPlanStub | null>(null);
  const scenesPlanMapRef = useRef<Map<string, CreativeScenePlan>>(new Map());
  const compiledScenesMapRef = useRef<Map<string, CompiledSceneResult>>(new Map());
  const aiRevisionRef = useRef(1);
  const masterMusicRef = useRef<{
    url: string;
    name?: string;
    content?: string;
    durationSec?: number;
    volume?: number;
  } | null>(null);
  const hasAutoFocusedFirstSceneRef = useRef(false);
  const didCommitFinalSnapshotRef = useRef(false);
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const onPlanUpdateRef = useRef(onPlanUpdate);
  onPlanUpdateRef.current = onPlanUpdate;
  const onCompiledProjectUpdateRef = useRef(onCompiledProjectUpdate);
  onCompiledProjectUpdateRef.current = onCompiledProjectUpdate;

  const setStatusSynced = useCallback((next: LiveDirectorSessionStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const disconnectStream = useCallback(() => {
    clearReconnectTimer();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, [clearReconnectTimer]);

  const emitIncrementalCompiledProject = useCallback(() => {
    const stub = planStubRef.current;
    const compiledList = Array.from(compiledScenesMapRef.current.values()).sort(
      (a, b) => a.sceneNumber - b.sceneNumber
    );
    if (!stub || compiledList.length === 0) return;

    const masterDocument = SceneCompiler.stitchMasterDocumentFromCompiledScenes(
      stub,
      compiledList,
      {
        generationSessionId: sessionIdRef.current || undefined,
        aiSourceRevision: aiRevisionRef.current,
      }
    );

    const masterTimelineItems: TimelineItem[] = [];
    let cursor = 0;
    for (const sc of compiledList) {
      const scPrefix = `sc${sc.sceneNumber}_`;
      for (const it of sc.timelineItems || []) {
        masterTimelineItems.push({
          ...it,
          id: it.id.startsWith(scPrefix) ? it.id : `${scPrefix}${it.id}`,
          start: Number(((it.start || 0) + cursor).toFixed(3)),
        });
      }
      cursor += sc.durationSec || 5;
    }

    const totalDurationSec = Number(Math.max(0.1, cursor).toFixed(3));
    const syntheticCompiled: CompiledCreativeProject = {
      schemaVersion: '1.0.0',
      compiledAt: new Date().toISOString(),
      sourcePlanId: stub.planId,
      modelAttribution: stub.modelAttribution || {
        provider: 'deepinfra',
        model: 'deepseek-flash',
        requestedModel: 'deepseek-flash',
        returnedModel: 'deepseek-flash',
        latencyMs: 0,
        attempts: 1,
      },
      title: stub.title,
      aspectRatio: stub.aspectRatio,
      width: masterDocument.width,
      height: masterDocument.height,
      fps: masterDocument.fps,
      requestedDurationSec: stub.requestedDurationSec,
      totalDurationSec,
      textDirection: stub.textDirection || 'ltr',
      scenes: compiledList,
      masterDocument,
      masterTimelineItems,
      assetQueue: [],
      audioTimelineManifest: {
        voiceoverPhilosophy: stub.audioDirection?.overallAudioPhilosophy || '',
        musicPromptForSourcing: stub.audioDirection?.musicDirection?.musicPromptForSourcing || '',
        tempoBpmRange: stub.audioDirection?.musicDirection?.tempoBpmRange || '',
        duckingStrategy: stub.audioDirection?.musicDirection?.duckingStrategy || '',
        sceneAudioSpecs: compiledList.map((s) => s.audioSpec),
      },
      validation: { valid: true, errors: [], warnings: [] },
    };

    onCompiledProjectUpdateRef.current?.(syntheticCompiled);
  }, []);

  const upsertSceneIntoNativeTimeline = useCallback(
    (
      scenePlan: CreativeScenePlan,
      compiledScene: CompiledSceneResult,
      sceneStatus: HonestSceneReadinessStatus
    ) => {
      const st = studioRef.current;
      const genSessionId = sessionIdRef.current;
      const stub = planStubRef.current;
      if (!genSessionId || !stub) return;

      const allScenes = Array.from(scenesPlanMapRef.current.values()).sort(
        (a, b) => a.sceneNumber - b.sceneNumber
      );
      const fullPlan: CreativeProductionPlan = {
        schemaVersion: '1.0.0',
        planId: stub.planId,
        createdAt: stub.createdAt || new Date().toISOString(),
        title: stub.title,
        logline: stub.logline || '',
        briefSummary: stub.briefSummary || stub.logline || '',
        language: stub.language || (isAr ? 'ar' : 'en'),
        textDirection: stub.textDirection || (isAr ? 'rtl' : 'ltr'),
        platform: stub.platform || 'youtube',
        aspectRatio: stub.aspectRatio || '16:9',
        resolution: stub.resolution || {
          width: compiledScene.document.width,
          height: compiledScene.document.height,
          fps: compiledScene.document.fps,
        },
        requestedDurationSec: stub.requestedDurationSec,
        totalDurationSec:
          stub.totalDurationSec ||
          allScenes.reduce((acc, s) => acc + (s.durationSec || 5), 0) ||
          scenePlan.durationSec,
        brandIdentity: stub.brandIdentity,
        modelAttribution: stub.modelAttribution || {
          provider: 'deepinfra',
          model: 'deepseek-flash',
          requestedModel: 'deepseek-flash',
          returnedModel: 'deepseek-flash',
          latencyMs: 0,
          attempts: 1,
        },
        creativeDirection: (stub.creativeDirection || {
          overallCreativeConcept: stub.logline || stub.title || 'Live Progressive Production',
          artisticDirection: 'Editorial motion design',
          visualStorytellingApproach: 'Cohesive scene-by-scene narrative progression',
          creativeThesisRationale: stub.logline || 'Progressive AI creative direction.',
          visualLanguage: 'clean',
          cinematicLanguage: 'motion_design',
          colorStrategy: {
            contrastMode: 'dark',
            palette: {
              primary: stub.brandIdentity?.primaryColor || '#0EA5E9',
              secondary: '#38BDF8',
              accent: stub.brandIdentity?.accentColor || '#10B981',
              background: '#090D16',
              surface: '#111827',
              textPrimary: '#F8FAFC',
              textMuted: '#94A3B8',
            },
            colorUsageGuidelines: 'Consistent contrast hierarchy',
          },
          typographySystem: {
            headlineStyle: 'bold',
            bodyStyle: 'clean',
            textTreatmentRationale: 'Clear readable display hierarchy',
          },
          editingRhythm: {
            pacingProfile: 'balanced',
            averageCutCadenceSec: 3.5,
            rhythmNotes: 'Purposeful scene transitions',
          },
        }) as unknown as CreativeProductionPlan['creativeDirection'],
        storyboard: (() => {
          const sceneArr = allScenes.length > 0 ? allScenes : [scenePlan];
          const baseSb = stub.storyboard as Record<string, any> | undefined;
          return {
            ...(baseSb || {}),
            narrativeArc: baseSb?.narrativeArc || stub.logline || stub.title || 'Structured visual story',
            sceneCount: sceneArr.length,
            sceneCountRationale:
              baseSb?.sceneCountRationale || 'Matched to active storyboard beats.',
            progressionBeats:
              Array.isArray(baseSb?.progressionBeats) && baseSb!.progressionBeats.length > 0
                ? baseSb!.progressionBeats
                : sceneArr.map((s) => ({
                    beatNumber: s.sceneNumber,
                    beatName: s.title,
                    purpose: s.narrativeRole || 'story',
                    targetDurationSec: s.durationSec,
                  })),
          } as unknown as CreativeProductionPlan['storyboard'];
        })(),
        scenes: allScenes.length > 0 ? allScenes : [scenePlan],
        audioDirection: (stub.audioDirection || {
          overallAudioPhilosophy: 'Voice-led narrative supported by clean ambient underscore.',
          voiceoverStrategy: {
            required: false,
            narratorPersona: 'Warm, confident editorial narrator',
            pacing: 'natural',
            language: stub.language || 'en',
            notes: '',
          },
          musicDirection: {
            genreAndStyle: 'Electronic Ambient',
            musicPromptForSourcing: 'ambient electronic',
            tempoBpmRange: '110-125',
            mood: 'modern',
            duckingStrategy: 'voice_priority',
          },
          soundDesignDirection: {
            sonicSignature: 'Crisp tactile UI transitions',
          },
        }) as unknown as CreativeProductionPlan['audioDirection'],
        downstreamIntegrationPath:
          stub.downstreamIntegrationPath as CreativeProductionPlan['downstreamIntegrationPath'],
      };

      const upsertRes = upsertCreativeBrainSceneToTimeline({
        generationSessionId: genSessionId,
        plan: fullPlan,
        scene: scenePlan,
        compiledScene,
        masterMusic: masterMusicRef.current || undefined,
        sceneStatus,
        aiSourceRevision: aiRevisionRef.current,
        projectId: st.projectId || '',
        insertionMode: 'isolated_tracks',
        existingItems: st.videoRef.current,
        existingLayers: st.layersStateRef.current,
        existingCards: st.cardsRef.current,
        existingScenes: st.scenesRef.current,
        existingSlots: st.assetSlotsRef.current,
        existingStyleTokens: st.styleTokensRef.current,
        activePresetId: st.activePresetId,
        aiMetadata: st.aiMetadataRef.current,
        isWritable: Boolean(st.projectId && !(st.project as any)?.isReadOnly),
      });

      if (upsertRes.status !== 'upserted') return;

      st.videoRef.current = upsertRes.timelineItems;
      st.layersStateRef.current = upsertRes.layers;
      st.manualLayerCountRef.current = upsertRes.manualLayerCount;
      st.cardsRef.current = upsertRes.cards;
      st.scenesRef.current = upsertRes.scenes;
      st.assetSlotsRef.current = upsertRes.assetSlots;
      if (upsertRes.styleTokens) {
        st.styleTokensRef.current = upsertRes.styleTokens;
        st.setStyleTokens(upsertRes.styleTokens);
      }
      st.aiMetadataRef.current = upsertRes.aiMetadata;

      // Silent streaming update: never pushes noisy per-event Undo frames and never strips userModifiedFields
      st.handleVideoTrackUpdate(upsertRes.timelineItems, {
        silent: true,
        fromAiStream: true,
        nextLayers: upsertRes.layers,
        nextLayerCount: upsertRes.manualLayerCount,
      });
      st.setCards(upsertRes.cards);
      st.setScenes(upsertRes.scenes);
      st.setAssetSlots(upsertRes.assetSlots);
      st.setAiMetadata(upsertRes.aiMetadata);

      if (upsertRes.activePresetId && upsertRes.activePresetId !== st.activePresetId) {
        st.setActivePresetId(upsertRes.activePresetId);
      }

      if (!hasAutoFocusedFirstSceneRef.current && upsertRes.upsertedItemIds.length > 0) {
        hasAutoFocusedFirstSceneRef.current = true;
        st.setHasDismissedEmptyOverlay(true);
        const firstItem = upsertRes.timelineItems.find((it) =>
          upsertRes.upsertedItemIds.includes(it.id)
        );
        if (firstItem) {
          st.setCurrentTime(firstItem.start || 0);
          st.timelineRef.current?.seek(firstItem.start || 0);
        }
      }

      // Coalesced autosave (1500ms) is handled automatically by usePersistence on AI Draft streaming updates;
      // final flush runs immediately on generation_completed / generation_paused / generation_cancelled.
    },
    [isAr]
  );

  const commitFinalizedSnapshotAndFlush = useCallback(async () => {
    if (didCommitFinalSnapshotRef.current) return;
    didCommitFinalSnapshotRef.current = true;
    const st = studioRef.current;
    st.recordHistory(
      st.cardsRef.current,
      st.videoRef.current,
      st.layersStateRef.current,
      st.manualLayerCountRef.current,
      st.scenesRef.current,
      st.assetSlotsRef.current,
      {
        styleTokens: st.styleTokensRef.current,
        activePresetId: st.activePresetId,
        creativePlanContract: st.aiMetadataRef.current?.creativePlanContract,
        lastCreativeBrainApplication:
          st.aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
      }
    );
    if (st.projectId && st.flushPendingSave) {
      try {
        await st.flushPendingSave(st.videoRef.current, { force: true });
      } catch (err) {
        console.warn('[useLiveProgressiveDirector] Final save flush warning:', err);
      }
    }
  }, []);

  const handleIncomingSessionEvent = useCallback(
    (ev: CreationSessionEvent) => {
      if (!ev || typeof ev.seq !== 'number') return;
      if (ev.seq <= lastSeqRef.current) return;
      lastSeqRef.current = ev.seq;
      setLastEventSeq(ev.seq);

      if (ev.generationSessionId) {
        sessionIdRef.current = ev.generationSessionId;
        setGenerationSessionId(ev.generationSessionId);
      }

      setSceneSlots((prev) => applySessionEventToSceneSlots(prev, ev));

      const payload = ev.payload || {};

      if (ev.type === 'brief_analyzed' || ev.type === 'storyboard_ready') {
        const macro = payload.macro;
        planStubRef.current = {
          ...(planStubRef.current || {}),
          planId: String(
            payload.planId ||
              macro?.planId ||
              planStubRef.current?.planId ||
              `plan_${ev.generationSessionId}`
          ),
          title: String(payload.title || macro?.title || planStubRef.current?.title || 'AI Production'),
          logline: String(payload.logline || macro?.logline || planStubRef.current?.logline || ''),
          aspectRatio: payload.aspectRatio || macro?.aspectRatio || planStubRef.current?.aspectRatio || '16:9',
          language: payload.language || macro?.language || planStubRef.current?.language,
          textDirection:
            payload.textDirection ||
            macro?.textDirection ||
            planStubRef.current?.textDirection,
          totalDurationSec:
            payload.totalDurationSec ||
            macro?.totalDurationSec ||
            planStubRef.current?.totalDurationSec,
          creativeDirection:
            payload.creativeDirection ||
            macro?.creativeDirection ||
            planStubRef.current?.creativeDirection,
          audioDirection:
            payload.audioDirection ||
            macro?.audioDirection ||
            planStubRef.current?.audioDirection,
          storyboard: payload.storyboard || macro?.storyboard || planStubRef.current?.storyboard,
        };
      }

      if (ev.type === 'scene_plan_ready' || ev.type === 'scene_materialized') {
        const scPlan: CreativeScenePlan | undefined = payload.scene;
        const incomingCompiled: CompiledSceneResult | undefined = payload.compiledScene;
        if (scPlan?.sceneId) {
          scenesPlanMapRef.current.set(scPlan.sceneId, scPlan);
        }
        const effectiveScenePlan =
          scPlan ||
          (ev.sceneId ? scenesPlanMapRef.current.get(ev.sceneId) : undefined);

        let compiled = incomingCompiled;
        if (!compiled && effectiveScenePlan && planStubRef.current) {
          compiled = SceneCompiler.compileProvisionalScene(
            planStubRef.current,
            effectiveScenePlan,
            {
              sceneIndex:
                typeof payload.sceneIndex === 'number'
                  ? payload.sceneIndex
                  : Math.max(0, effectiveScenePlan.sceneNumber - 1),
              expectedSceneCount:
                typeof payload.totalScenes === 'number' ? payload.totalScenes : undefined,
              generationSessionId: sessionIdRef.current || undefined,
              aiSourceRevision: ++aiRevisionRef.current,
            }
          );
        }

        if (compiled) {
          compiledScenesMapRef.current.set(compiled.sceneId, compiled);
          emitIncrementalCompiledProject();
          if (effectiveScenePlan) {
            upsertSceneIntoNativeTimeline(effectiveScenePlan, compiled, 'provisional');
          }
        }
      }

      if (
        ev.type === 'asset_resolved' ||
        ev.type === 'scene_updated' ||
        ev.type === 'scene_ready'
      ) {
        const sid = String(ev.sceneId || payload.sceneId || '');
        if (sid) {
          let compiled = payload.compiledScene as CompiledSceneResult | undefined;
          const existingCompiled = compiledScenesMapRef.current.get(sid);
          if (!compiled && existingCompiled && ev.type === 'asset_resolved') {
            const slotPatch = mapAssetEventPayloadToSlotPatch(payload, ev.requirementId);
            if (slotPatch) {
              slotPatch.aiSourceRevision = ++aiRevisionRef.current;
              slotPatch.generationSessionId = sessionIdRef.current || undefined;
              compiled = SceneCompiler.patchSceneResolvedAsset(existingCompiled, slotPatch);
            }
          }
          const finalCompiled = compiled || existingCompiled;
          const scPlan =
            (payload.scene as CreativeScenePlan | undefined) ||
            scenesPlanMapRef.current.get(sid);

          if (finalCompiled) {
            compiledScenesMapRef.current.set(sid, finalCompiled);
            emitIncrementalCompiledProject();
            if (scPlan) {
              const readinessStatus: HonestSceneReadinessStatus =
                ev.type === 'scene_ready'
                  ? mapSlotStatusToHonestReadiness(
                      mapHonestReadinessToSlotStatus(
                        String(payload.status || payload.readinessStatus || 'ready')
                      )
                    )
                  : 'provisional';
              upsertSceneIntoNativeTimeline(scPlan, finalCompiled, readinessStatus);
            }
          }
        }
      }

      if (ev.type === 'telemetry' && payload.telemetry) {
        setTelemetry(payload.telemetry as SessionPerformanceTelemetry);
      }

      if (ev.type === 'generation_paused') {
        setStatusSynced('paused');
        void commitFinalizedSnapshotAndFlush();
      } else if (ev.type === 'generation_resumed') {
        didCommitFinalSnapshotRef.current = false;
        setStatusSynced('running');
      } else if (ev.type === 'generation_cancelled') {
        setStatusSynced('cancelled');
        void commitFinalizedSnapshotAndFlush();
      } else if (ev.type === 'generation_completed') {
        if (payload.masterMusic?.url) {
          masterMusicRef.current = payload.masterMusic;
        }
        if (payload.plan) {
          planStubRef.current = payload.plan;
          for (const sc of (payload.plan as CreativeProductionPlan).scenes || []) {
            scenesPlanMapRef.current.set(sc.sceneId, sc);
          }
          onPlanUpdateRef.current?.(payload.plan as CreativeProductionPlan);
        }
        if (masterMusicRef.current) {
          const allCompiled = Array.from(compiledScenesMapRef.current.values()).sort(
            (a, b) => a.sceneNumber - b.sceneNumber
          );
          const anchorCompiled = allCompiled[0];
          const anchorPlan = anchorCompiled
            ? scenesPlanMapRef.current.get(anchorCompiled.sceneId)
            : undefined;
          if (anchorCompiled && anchorPlan) {
            upsertSceneIntoNativeTimeline(anchorPlan, anchorCompiled, 'ready');
          }
        }
        if (payload.telemetry) {
          setTelemetry(payload.telemetry as SessionPerformanceTelemetry);
        }
        setStatusSynced('completed');
        void commitFinalizedSnapshotAndFlush();
      } else if (ev.type === 'generation_failed') {
        setErrorMessage(
          String(payload.error || (isAr ? 'فشل توليد الفيديو.' : 'Generation failed.'))
        );
        if (!ev.sceneId) {
          setStatusSynced('failed');
          void commitFinalizedSnapshotAndFlush();
        }
      }
    },
    [
      commitFinalizedSnapshotAndFlush,
      emitIncrementalCompiledProject,
      isAr,
      setStatusSynced,
      upsertSceneIntoNativeTimeline,
    ]
  );

  const hydrateFromSnapshot = useCallback(
    (snapshotData: Record<string, any>) => {
      const job: CreationProductionJobRecord | undefined = snapshotData.job;
      if (snapshotData.generationSessionId) {
        sessionIdRef.current = String(snapshotData.generationSessionId);
        setGenerationSessionId(String(snapshotData.generationSessionId));
      }

      if (snapshotData.historyTruncated) {
        setHistoryTruncatedRecovered(true);
      }

      const snapLatestSeq = Number(snapshotData.latestSeq || 0);
      if (snapshotData.historyTruncated && snapLatestSeq > lastSeqRef.current) {
        lastSeqRef.current = snapLatestSeq;
        setLastEventSeq(snapLatestSeq);
      }

      if (snapshotData.telemetry) {
        setTelemetry(snapshotData.telemetry as SessionPerformanceTelemetry);
      }

      const snapPlan = snapshotData.plan as CreativeProductionPlan | null;
      if (snapshotData.masterMusic?.url) {
        masterMusicRef.current = snapshotData.masterMusic;
      }
      if (snapPlan) {
        planStubRef.current = snapPlan;
        for (const sc of snapPlan.scenes || []) {
          scenesPlanMapRef.current.set(sc.sceneId, sc);
        }
        onPlanUpdateRef.current?.(snapPlan);
      }

      const snapCompiledScenes: CompiledSceneResult[] = Array.isArray(snapshotData.compiledScenes)
        ? snapshotData.compiledScenes
        : [];
      const snapStatuses: Record<string, any> =
        snapshotData.sceneStatuses && typeof snapshotData.sceneStatuses === 'object'
          ? snapshotData.sceneStatuses
          : {};

      if (snapCompiledScenes.length > 0 || Object.keys(snapStatuses).length > 0) {
        const rebuiltSlots: LiveSceneSlotState[] = [];
        const knownSceneIds = new Set<string>([
          ...(snapPlan?.scenes || []).map((s) => s.sceneId),
          ...snapCompiledScenes.map((c) => c.sceneId),
          ...Object.keys(snapStatuses),
        ]);

        for (const sid of knownSceneIds) {
          const scPlan = snapPlan?.scenes?.find((s) => s.sceneId === sid);
          const comp = snapCompiledScenes.find((c) => c.sceneId === sid);
          const rawSt = snapStatuses[sid];
          const statusValue: SceneSlotStatus =
            typeof rawSt === 'string'
              ? (rawSt as SceneSlotStatus)
              : rawSt?.status
                ? mapHonestReadinessToSlotStatus(rawSt.status)
                : comp
                  ? 'PREVIEWABLE'
                  : 'PLANNED';

          const num =
            scPlan?.sceneNumber ??
            comp?.sceneNumber ??
            (Number((sid.match(/(\d+)/) || [])[1]) || rebuiltSlots.length + 1);
          rebuiltSlots.push({
            sceneId: sid,
            sceneNumber: num,
            title: scPlan?.title || comp?.title || `Scene ${num}`,
            status: statusValue,
            startTimeSec: scPlan?.startTimeSec ?? 0,
            durationSec: comp?.durationSec ?? scPlan?.durationSec ?? 5,
            readinessStatus: mapSlotStatusToHonestReadiness(statusValue),
            resolvedAssetCount: (comp?.assetBindings || []).filter((b) => Boolean(b.resolvedUrl))
              .length,
            optionalDegradations: Array.isArray(rawSt?.optionalDegradations)
              ? rawSt.optionalDegradations
              : [],
            criticalBlockers: Array.isArray(rawSt?.unresolvedRequiredIds)
              ? rawSt.unresolvedRequiredIds.map((id: string) => `Missing required asset: ${id}`)
              : [],
            failedRequirementIds: Array.isArray(rawSt?.unresolvedRequiredIds)
              ? rawSt.unresolvedRequiredIds
              : [],
            lastEventSeq: snapLatestSeq,
          });

          if (comp) {
            compiledScenesMapRef.current.set(sid, comp);
            if (scPlan) {
              upsertSceneIntoNativeTimeline(
                scPlan,
                comp,
                mapSlotStatusToHonestReadiness(statusValue)
              );
            }
          }
        }

        rebuiltSlots.sort((a, b) => a.sceneNumber - b.sceneNumber);
        setSceneSlots(rebuiltSlots);
        emitIncrementalCompiledProject();
      }

      if (job) {
        const cpSessionState = String((job.checkpoint as Record<string, any> | undefined)?.sessionState || '');
        if (job.status === 'completed') {
          setStatusSynced('completed');
        } else if (job.status === 'failed') {
          setStatusSynced('failed');
          setErrorMessage(job.errorMessage || (isAr ? 'فشل توليد الفيديو.' : 'Generation failed.'));
        } else if (job.status === 'cancelled') {
          setStatusSynced('cancelled');
        } else if (cpSessionState === 'paused') {
          setStatusSynced('paused');
        } else if (cpSessionState === 'pause_requested') {
          setStatusSynced('pause_requested');
        } else if (ACTIVE_JOB_STATUSES.has(job.status)) {
          setStatusSynced('running');
        }
      }
    },
    [emitIncrementalCompiledProject, isAr, setStatusSynced, upsertSceneIntoNativeTimeline]
  );

  const connectToJobStream = useCallback(
    async (targetJobId: string, initialSinceSeq?: number) => {
      disconnectStream();
      activeJobIdRef.current = targetJobId;
      setJobId(targetJobId);

      const since =
        typeof initialSinceSeq === 'number' ? initialSinceSeq : lastSeqRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      const token = studioRef.current.token;
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (since > 0) headers['Last-Event-ID'] = String(since);

      try {
        const res = await fetch(
          `/api/creation-chat/jobs/${encodeURIComponent(targetJobId)}/events?sinceSeq=${since}`,
          {
            method: 'GET',
            headers,
            signal: controller.signal,
            cache: 'no-store',
          }
        );

        if (!res.ok || !res.body) {
          throw new Error(`SSE connection failed (HTTP ${res.status})`);
        }

        reconnectAttemptsRef.current = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedTerminal = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { frames, remainder } = parseSseFrames(buffer);
          buffer = remainder;

          for (const frame of frames) {
            let parsed: any = null;
            try {
              parsed = JSON.parse(frame.data);
            } catch {
              continue;
            }

            if (frame.event === 'snapshot') {
              hydrateFromSnapshot(parsed);
            } else if (frame.event === 'done') {
              receivedTerminal = true;
              const terminalStatus = String(parsed?.status || '');
              if (terminalStatus === 'completed') {
                setStatusSynced('completed');
                void commitFinalizedSnapshotAndFlush();
              } else if (terminalStatus === 'failed') {
                setStatusSynced('failed');
                void commitFinalizedSnapshotAndFlush();
              } else if (terminalStatus === 'cancelled') {
                setStatusSynced('cancelled');
                void commitFinalizedSnapshotAndFlush();
              }
            } else if (frame.event === 'job' && parsed?.job) {
              const j = parsed.job as CreationProductionJobRecord;
              const cpState = String((j.checkpoint as Record<string, any> | undefined)?.sessionState || '');
              if (cpState === 'paused') setStatusSynced('paused');
              else if (cpState === 'pause_requested') setStatusSynced('pause_requested');
              if (j.resultSummary?.telemetry) {
                setTelemetry(j.resultSummary.telemetry as SessionPerformanceTelemetry);
              }
            } else if (parsed && typeof parsed.seq === 'number' && parsed.type) {
              handleIncomingSessionEvent(parsed as CreationSessionEvent);
            }
          }
        }

        if (
          !receivedTerminal &&
          !controller.signal.aborted &&
          (statusRef.current === 'running' ||
            statusRef.current === 'starting' ||
            statusRef.current === 'pause_requested')
        ) {
          const attempt = ++reconnectAttemptsRef.current;
          if (attempt <= MAX_SSE_RECONNECT_ATTEMPTS) {
            const backoffMs = Math.min(10000, 1200 * Math.pow(2, attempt - 1));
            reconnectTimerRef.current = setTimeout(() => {
              void connectToJobStream(targetJobId, lastSeqRef.current);
            }, backoffMs);
          }
        }
      } catch (err: any) {
        if (controller.signal.aborted) return;
        const attempt = ++reconnectAttemptsRef.current;
        if (
          attempt <= MAX_SSE_RECONNECT_ATTEMPTS &&
          (statusRef.current === 'running' ||
            statusRef.current === 'starting' ||
            statusRef.current === 'pause_requested')
        ) {
          const backoffMs = Math.min(10000, 1200 * Math.pow(2, attempt - 1));
          reconnectTimerRef.current = setTimeout(() => {
            void connectToJobStream(targetJobId, lastSeqRef.current);
          }, backoffMs);
        } else {
          setErrorMessage(
            err?.message || (isAr ? 'انقطع الاتصال بجلسة التوليد المباشرة.' : 'Lost live generation connection.')
          );
        }
      }
    },
    [
      commitFinalizedSnapshotAndFlush,
      disconnectStream,
      handleIncomingSessionEvent,
      hydrateFromSnapshot,
      isAr,
      setStatusSynced,
    ]
  );

  // Automatic Studio reload reconnect for any active or paused progressive_live job
  useEffect(() => {
    const projectId = studio.projectId;
    if (!projectId) return;
    let cancelled = false;

    const discoverActiveProgressiveJob = async () => {
      try {
        const headers: Record<string, string> = {};
        if (studio.token) headers.Authorization = `Bearer ${studio.token}`;
        const res = await fetch(
          `/api/creation-chat/jobs?projectId=${encodeURIComponent(projectId)}`,
          { method: 'GET', headers, cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const jobs: CreationProductionJobRecord[] = Array.isArray(data?.jobs) ? data.jobs : [];
        const liveJob = jobs.find(
          (j) =>
            j.jobType === 'video_production' &&
            j.inputPayload?.pipelineMode === 'progressive_live' &&
            (ACTIVE_JOB_STATUSES.has(j.status) ||
              (j.checkpoint as Record<string, any> | undefined)?.sessionState === 'paused')
        );
        if (liveJob && !cancelled && !activeJobIdRef.current) {
          void connectToJobStream(liveJob.id, 0);
        }
      } catch {
        // Silent best-effort discovery on reload
      }
    };

    void discoverActiveProgressiveJob();
    return () => {
      cancelled = true;
    };
  }, [studio.projectId, studio.token, connectToJobStream]);

  useEffect(() => {
    return () => {
      disconnectStream();
    };
  }, [disconnectStream]);

  const startLiveGeneration = useCallback(
    async (briefInput: CreativeBriefInput, opts: StartLiveGenerationOptions = {}) => {
      const st = studioRef.current;
      const trimmedBrief = String(briefInput.brief || '').trim();
      if (trimmedBrief.length < 5) {
        const msg = isAr
          ? 'يرجى إدخال وصف أو فكرة واضحة للفيديو (5 أحرف على الأقل)'
          : 'Please enter a video brief (at least 5 characters)';
        setErrorMessage(msg);
        return { ok: false, error: msg };
      }
      if (!st.projectId) {
        const msg = isAr
          ? 'لا يوجد معرّف مشروع نشط لبدء جلسة التوليد المباشرة.'
          : 'No active project ID to start live generation.';
        setErrorMessage(msg);
        return { ok: false, error: msg };
      }

      disconnectStream();
      setErrorMessage(null);
      setHistoryTruncatedRecovered(false);
      setTelemetry(null);
      setSceneSlots([]);
      lastSeqRef.current = 0;
      setLastEventSeq(0);
      aiRevisionRef.current = 1;
      masterMusicRef.current = null;
      scenesPlanMapRef.current.clear();
      compiledScenesMapRef.current.clear();
      planStubRef.current = null;
      hasAutoFocusedFirstSceneRef.current = false;
      didCommitFinalSnapshotRef.current = false;

      // Capture ONE clean pre-session Undo snapshot before any progressive AI upserts occur
      st.recordHistory(
        st.cardsRef.current,
        st.videoRef.current,
        st.layersStateRef.current,
        st.manualLayerCountRef.current,
        st.scenesRef.current,
        st.assetSlotsRef.current,
        {
          styleTokens: st.styleTokensRef.current,
          activePresetId: st.activePresetId,
          creativePlanContract: st.aiMetadataRef.current?.creativePlanContract,
          lastCreativeBrainApplication:
            st.aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
        }
      );

      setStatusSynced('starting');

      try {
        const { computeStableChatIdempotencyKey } = await import('@/lib/creation-chat/chat-helpers');
        const idempotencyKey = computeStableChatIdempotencyKey({
          scope: 'studio_plan',
          projectId: st.projectId,
          primaryText: trimmedBrief,
          attachmentKeys: (briefInput.availableAssets || []).map((a) => `${a.id}:${a.url || ''}`),
          settingsKey: `${briefInput.durationSec}|${briefInput.aspectRatio}|${briefInput.language}|${briefInput.videoPurpose}|${briefInput.platform}`,
          revisionNonce: opts.revisionNonce ?? 0,
        });
        const localSessionId = `gs_${idempotencyKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}`;
        sessionIdRef.current = localSessionId;
        setGenerationSessionId(localSessionId);

        const submitCreateJob = async (idemKey: string, sessId: string) => {
          const r = await fetch('/api/creation-chat/jobs', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(st.token ? { Authorization: `Bearer ${st.token}` } : {}),
            },
            body: JSON.stringify({
              projectId: st.projectId,
              jobType: 'video_production',
              engine: 'creative_brain',
              pipelineMode: 'progressive_live',
              generationSessionId: sessId,
              idempotencyKey: idemKey,
              forceRegenerate: Boolean(opts.forceRegenerate),
              uiLocale: uiLang,
              briefInput,
              requestedDurationSec: briefInput.durationSec,
              includeStockMedia: opts.includeStockMedia !== false,
              includeSfx: opts.includeSfx !== false,
              generateVoiceover: opts.generateVoiceover !== false,
              voiceSettings: st.aiMetadataRef.current?.voiceSettings,
            }),
          });
          const payload = await r.json().catch(() => ({}));
          return { r, payload };
        };

        let { r: res, payload: data } = await submitCreateJob(idempotencyKey, localSessionId);
        // Never trap the user on a previously failed/cancelled job when explicitly re-generating
        if (res.ok && data?.job?.id && (data.job.status === 'failed' || data.job.status === 'cancelled')) {
          const freshNonce = Date.now();
          const retryIdemKey = computeStableChatIdempotencyKey({
            scope: 'studio_plan',
            projectId: st.projectId,
            primaryText: trimmedBrief,
            attachmentKeys: (briefInput.availableAssets || []).map((a) => `${a.id}:${a.url || ''}`),
            settingsKey: `${briefInput.durationSec}|${briefInput.aspectRatio}|${briefInput.language}|${briefInput.videoPurpose}|${briefInput.platform}`,
            revisionNonce: freshNonce,
          });
          const retrySessId = `gs_${retryIdemKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}`;
          sessionIdRef.current = retrySessId;
          setGenerationSessionId(retrySessId);
          ({ r: res, payload: data } = await submitCreateJob(retryIdemKey, retrySessId));
        }

        if (!res.ok || !data?.job?.id) {
          throw new Error(
            data?.error ||
              (isAr ? 'تعذر بدء جلسة الإخراج المباشر.' : 'Failed to start live director session.')
          );
        }

        const createdJob = data.job as CreationProductionJobRecord;
        const confirmedSessionId = String(
          createdJob.inputPayload?.generationSessionId ||
            (createdJob.checkpoint as Record<string, any> | undefined)?.generationSessionId ||
            localSessionId
        );
        sessionIdRef.current = confirmedSessionId;
        setGenerationSessionId(confirmedSessionId);
        setStatusSynced('running');

        void connectToJobStream(createdJob.id, 0);
        return { ok: true, jobId: createdJob.id, generationSessionId: confirmedSessionId };
      } catch (err: any) {
        const msg =
          err?.message ||
          (isAr ? 'حدث خطأ أثناء بدء جلسة التوليد.' : 'Error starting live generation session.');
        setErrorMessage(msg);
        setStatusSynced('failed');
        activeJobIdRef.current = null;
        setJobId(null);
        toast.error(msg);
        return { ok: false, error: msg };
      }
    },
    [connectToJobStream, disconnectStream, isAr, setStatusSynced, uiLang]
  );

  const sendControlAction = useCallback(
    async (
      action: 'pause' | 'resume' | 'cancel' | 'retry_scene' | 'retry_asset',
      params?: { sceneId?: string; requirementId?: string }
    ) => {
      const targetJobId = activeJobIdRef.current;
      if (!targetJobId || isControlBusy) return false;
      setIsControlBusy(true);
      setErrorMessage(null);
      try {
        if (action === 'pause') {
          setStatusSynced('pause_requested');
        }
        const res = await fetch(
          `/api/creation-chat/jobs/${encodeURIComponent(targetJobId)}/control`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(studioRef.current.token
                ? { Authorization: `Bearer ${studioRef.current.token}` }
                : {}),
            },
            body: JSON.stringify({
              action,
              sceneId: params?.sceneId,
              requirementId: params?.requirementId,
              expectedSessionId: sessionIdRef.current || undefined,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Control action "${action}" failed (HTTP ${res.status})`);
        }

        if (action === 'cancel') {
          setStatusSynced('cancelled');
          disconnectStream();
          void commitFinalizedSnapshotAndFlush();
        } else if (action === 'resume' || action === 'retry_scene' || action === 'retry_asset') {
          didCommitFinalSnapshotRef.current = false;
          setStatusSynced('running');
          void connectToJobStream(targetJobId, lastSeqRef.current);
        }
        return true;
      } catch (err: any) {
        const msg = err?.message || `Failed to run "${action}"`;
        setErrorMessage(msg);
        toast.error(msg);
        return false;
      } finally {
        setIsControlBusy(false);
      }
    },
    [
      commitFinalizedSnapshotAndFlush,
      connectToJobStream,
      disconnectStream,
      isControlBusy,
      setStatusSynced,
    ]
  );

  const seekToScene = useCallback((sceneId: string) => {
    const st = studioRef.current;
    const matchItem = st.videoRef.current.find(
      (it) =>
        it.sceneId === sceneId ||
        it.metadata?.sceneId === sceneId
    );
    const slot = sceneSlots.find((s) => s.sceneId === sceneId);
    const targetSec = matchItem ? matchItem.start || 0 : slot?.startTimeSec ?? 0;

    st.setHasDismissedEmptyOverlay(true);
    st.setCurrentTime(targetSec);
    st.timelineRef.current?.seek(targetSec);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studio-seek-time', { detail: { time: targetSec } }));
    }
    if (matchItem) {
      st.setSelectedItemIds([matchItem.id]);
    }
  }, [sceneSlots]);

  const resolveTimelinePendingSuggestion = useCallback(
    (
      itemId: string,
      elementId: string | undefined,
      field: string,
      decision: 'accept' | 'keep'
    ) => {
      const st = studioRef.current;
      const nextItems = st.videoRef.current.map((item) => {
        if (item.id !== itemId) return item;
        if (!elementId) {
          return resolvePendingAiSuggestion(item, field, decision);
        }
        if (!item.motionGraphics?.elements) return item;
        return {
          ...item,
          motionGraphics: {
            ...item.motionGraphics,
            elements: item.motionGraphics.elements.map((el) =>
              el.id === elementId ? resolvePendingAiSuggestion(el, field, decision) : el
            ),
          },
        };
      });

      st.handleVideoTrackUpdate(nextItems, true);
      if (st.projectId && st.saveTimeline) {
        void st.saveTimeline(nextItems, { silent: true });
      }
      toast.success(
        decision === 'accept'
          ? isAr
            ? 'تم تطبيق اقتراح الذكاء الاصطناعي'
            : 'Applied AI suggestion'
          : isAr
            ? 'تم الإبقاء على تعديلك'
            : 'Kept your edit'
      );
    },
    [isAr]
  );

  const exportReadiness = useMemo(
    () =>
      evaluateCreativeBrainExportReadiness({
        timelineItems: studio.videoTrackItems,
        scenes: studio.scenes,
        generationSessionId: generationSessionId || undefined,
      }),
    [studio.videoTrackItems, studio.scenes, generationSessionId]
  );

  const pendingSuggestions = useMemo(
    () => extractPendingAiSuggestionsFromTimeline(studio.videoTrackItems),
    [studio.videoTrackItems]
  );

  const counters = useMemo(
    () => computeLiveSessionCounters(sceneSlots, exportReadiness),
    [sceneSlots, exportReadiness]
  );

  return {
    status,
    jobId,
    generationSessionId,
    sceneSlots,
    telemetry,
    errorMessage,
    historyTruncatedRecovered,
    lastEventSeq,
    isControlBusy,
    counters,
    exportReadiness,
    pendingSuggestions,
    startLiveGeneration,
    pauseSession: () => sendControlAction('pause'),
    resumeSession: () => sendControlAction('resume'),
    cancelSession: () => sendControlAction('cancel'),
    retryScene: (sceneId: string) => sendControlAction('retry_scene', { sceneId }),
    retryAsset: (sceneId: string, requirementId: string) =>
      sendControlAction('retry_asset', { sceneId, requirementId }),
    seekToScene,
    resolveTimelinePendingSuggestion,
  };
}
