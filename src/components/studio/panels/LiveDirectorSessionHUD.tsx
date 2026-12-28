'use client';

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type { SceneSlotStatus, SessionPerformanceTelemetry } from '@/lib/creation-chat/session-events';
import type {
  LiveDirectorSessionStatus,
  LiveSceneSlotState,
  LiveSessionCounters,
  PendingSuggestionSummary,
} from '../hooks/useLiveProgressiveDirector';

export interface LiveDirectorSessionHUDProps {
  uiLang: 'ar' | 'en';
  status: LiveDirectorSessionStatus;
  sceneSlots: LiveSceneSlotState[];
  counters: LiveSessionCounters;
  telemetry: SessionPerformanceTelemetry | null;
  errorMessage: string | null;
  historyTruncatedRecovered: boolean;
  isControlBusy: boolean;
  pendingSuggestions: PendingSuggestionSummary[];
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRetryScene: (sceneId: string) => void;
  onRetryAsset: (sceneId: string, requirementId: string) => void;
  onSeekScene: (sceneId: string) => void;
  onResolvePendingSuggestion: (
    itemId: string,
    elementId: string | undefined,
    field: string,
    decision: 'accept' | 'keep'
  ) => void;
}

function getSlotBadgeConfig(
  slotStatus: SceneSlotStatus,
  isAr: boolean
): { label: string; className: string } {
  switch (slotStatus) {
    case 'READY':
      return {
        label: isAr ? 'جاهز' : 'READY',
        className: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
      };
    case 'DEGRADED_OPTIONAL':
      return {
        label: isAr ? 'توليد إجرائي' : 'DEGRADED',
        className: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
      };
    case 'BLOCKED_REQUIRED':
      return {
        label: isAr ? 'أصل مفقود' : 'BLOCKED',
        className: 'bg-red-500/20 text-red-200 border-red-400/40',
      };
    case 'FAILED':
      return {
        label: isAr ? 'فشل' : 'FAILED',
        className: 'bg-red-500/25 text-red-100 border-red-400/50',
      };
    case 'PREVIEWABLE':
      return {
        label: isAr ? 'قابل للمعاينة' : 'PREVIEWABLE',
        className: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
      };
    case 'ASSET_PENDING':
      return {
        label: isAr ? 'جلب الوسائط' : 'ASSETS',
        className: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
      };
    case 'COMPOSING':
      return {
        label: isAr ? 'تأليف المشهد' : 'COMPOSING',
        className: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
      };
    case 'PLANNED':
    default:
      return {
        label: isAr ? 'مخطط' : 'PLANNED',
        className: 'bg-white/10 text-gray-300 border-white/15',
      };
  }
}

function formatMs(ms?: number | null): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

export const LiveDirectorSessionHUD: React.FC<LiveDirectorSessionHUDProps> = ({
  uiLang,
  status,
  sceneSlots,
  counters,
  telemetry,
  errorMessage,
  historyTruncatedRecovered,
  isControlBusy,
  pendingSuggestions,
  onPause,
  onResume,
  onCancel,
  onRetryScene,
  onRetryAsset,
  onSeekScene,
  onResolvePendingSuggestion,
}) => {
  const isAr = uiLang === 'ar';
  const t = (ar: string, en: string) => (isAr ? ar : en);

  if (status === 'idle' && sceneSlots.length === 0 && pendingSuggestions.length === 0) {
    return null;
  }

  const isRunning = status === 'starting' || status === 'running';
  const isPaused = status === 'paused';
  const isPauseRequested = status === 'pause_requested';
  const canRetryScoped =
    status === 'paused' ||
    status === 'completed' ||
    status === 'failed' ||
    status === 'cancelled';

  const statusMeta: Record<LiveDirectorSessionStatus, { label: string; badgeClass: string }> = {
    idle: { label: t('جاهز', 'Idle'), badgeClass: 'bg-white/10 text-gray-300 border-white/15' },
    starting: {
      label: t('بدء الجلسة...', 'Starting session...'),
      badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    },
    running: {
      label: t('بث مباشر للتايم لاين', 'Streaming Live to Timeline'),
      badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
    },
    pause_requested: {
      label: t('جاري الإيقاف المؤقت...', 'Pausing...'),
      badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    },
    paused: {
      label: t('متوقف مؤقتاً', 'Paused'),
      badgeClass: 'bg-amber-500/20 text-amber-100 border-amber-400/40',
    },
    completed: {
      label: t('اكتمل التوليد', 'Completed'),
      badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    },
    cancelled: {
      label: t('تم الإلغاء', 'Cancelled'),
      badgeClass: 'bg-gray-500/20 text-gray-200 border-gray-400/30',
    },
    failed: {
      label: t('تعذر الإكمال', 'Failed'),
      badgeClass: 'bg-red-500/20 text-red-200 border-red-400/40',
    },
  };

  const ttfsLabel = formatMs(telemetry?.ttfsMs);
  const ttfpLabel = formatMs(telemetry?.ttfpMs);
  const totalLabel = formatMs(telemetry?.totalElapsedMs);

  return (
    <div
      data-testid="live-director-session-hud"
      className="p-3.5 rounded-xl bg-gradient-to-br from-cyan-500/10 via-[#091220] to-sky-500/10 border border-cyan-400/30 space-y-3"
    >
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isRunning || isPauseRequested ? (
            <Loader2 className="w-4 h-4 text-cyan-300 animate-spin shrink-0" />
          ) : status === 'completed' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          ) : status === 'failed' ? (
            <XCircle className="w-4 h-4 text-red-300 shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-sky-300 shrink-0" />
          )}
          <span className="text-xs font-bold text-white truncate">
            {t('المخرج المباشر', 'Live AI Director')}
          </span>
          <span
            data-testid="live-director-status-badge"
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusMeta[status].badgeClass}`}
          >
            {statusMeta[status].label}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isRunning && (
            <button
              type="button"
              data-testid="live-director-pause-btn"
              disabled={isControlBusy}
              onClick={onPause}
              className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-100 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Pause className="w-3 h-3" />
              <span>{t('إيقاف مؤقت', 'Pause')}</span>
            </button>
          )}
          {isPaused && (
            <button
              type="button"
              data-testid="live-director-resume-btn"
              disabled={isControlBusy}
              onClick={onResume}
              className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              <span>{t('استئناف', 'Resume')}</span>
            </button>
          )}
          {(isRunning || isPaused || isPauseRequested) && (
            <button
              type="button"
              data-testid="live-director-cancel-btn"
              disabled={isControlBusy}
              onClick={onCancel}
              className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-400/35 text-red-200 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>{t('إلغاء', 'Cancel')}</span>
            </button>
          )}
        </div>
      </div>

      {isPauseRequested && (
        <div className="text-[10px] text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-1.5">
          {t(
            'جاري الإيقاف المؤقت بأمان فور اكتمال الخطوة الجارية دون فقدان المشاهد المولّدة...',
            'Pausing safely after the current in-flight step settles without losing completed scenes...'
          )}
        </div>
      )}

      {historyTruncatedRecovered && (
        <div className="text-[10px] text-cyan-200 bg-cyan-500/10 border border-cyan-400/25 rounded-lg px-2.5 py-1">
          {t(
            'تمت استعادة أحدث حالة موثوقة للجلسة بعد إعادة الاتصال.',
            'Synchronized authoritative session snapshot after reconnect.'
          )}
        </div>
      )}

      {/* Honest Counters Bar */}
      {counters.totalScenes > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
          <div className="p-2 rounded-lg bg-black/30 border border-white/10">
            <div className="text-gray-400">{t('المشاهد المكتملة', 'Completed')}</div>
            <div data-testid="live-director-completed-count" className="text-xs font-bold text-white font-mono">
              {counters.completedScenes}/{counters.totalScenes}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/10">
            <div className="text-gray-400">{t('أصول موثقة', 'Verified Assets')}</div>
            <div className="text-xs font-bold text-emerald-300 font-mono">
              {counters.verifiedAssets}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/10">
            <div className="text-gray-400">{t('بدائل إجرائية', 'Procedural Fallbacks')}</div>
            <div className={`text-xs font-bold font-mono ${counters.proceduralDegradations > 0 ? 'text-amber-300' : 'text-gray-300'}`}>
              {counters.proceduralDegradations}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/10">
            <div className="text-gray-400">{t('عوائق حرجة', 'Critical Blockers')}</div>
            <div className={`text-xs font-bold font-mono ${counters.criticalBlockers > 0 ? 'text-red-300' : 'text-gray-300'}`}>
              {counters.criticalBlockers}
            </div>
          </div>
        </div>
      )}

      {/* Measured Telemetry Strip (strictly real measured timings only) */}
      {(ttfsLabel || ttfpLabel || totalLabel) && (
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-gray-300 px-1">
          <span className="inline-flex items-center gap-1 text-cyan-300">
            <Clock className="w-3 h-3" />
            {ttfsLabel && <span>TTFS {ttfsLabel}</span>}
            {ttfpLabel && <span>• TTFP {ttfpLabel}</span>}
            {totalLabel && <span>• Total {totalLabel}</span>}
          </span>
        </div>
      )}

      {/* Ordered Live Scene Slots */}
      {sceneSlots.length > 0 && (
        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {sceneSlots.map((slot) => {
            const badge = getSlotBadgeConfig(slot.status, isAr);
            const showRetryScene =
              canRetryScoped &&
              (slot.status === 'FAILED' ||
                slot.status === 'BLOCKED_REQUIRED' ||
                slot.status === 'DEGRADED_OPTIONAL');

            return (
              <div
                key={slot.sceneId}
                data-testid={`live-scene-slot-${slot.sceneId}`}
                className="p-2 rounded-lg bg-black/30 border border-white/10 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSeekScene(slot.sceneId)}
                    className="flex items-center gap-1.5 min-w-0 text-start hover:text-cyan-200 transition-colors cursor-pointer"
                    title={t('الانتقال إلى هذا المشهد على التايم لاين', 'Seek timeline to this scene')}
                  >
                    <Crosshair className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                      #{slot.sceneNumber}
                    </span>
                    <span className="text-[11px] font-semibold text-white truncate">
                      {slot.title}
                    </span>
                    <span className="text-[10px] font-mono text-gray-400 shrink-0">
                      ({slot.durationSec.toFixed(1)}s)
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.className}`}>
                      {badge.label}
                    </span>
                    {showRetryScene && (
                      <button
                        type="button"
                        data-testid={`retry-scene-btn-${slot.sceneId}`}
                        disabled={isControlBusy}
                        onClick={() => onRetryScene(slot.sceneId)}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9px] text-white font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        <span>{t('إعادة المشهد', 'Retry Scene')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {slot.criticalBlockers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-red-200">
                    <ShieldAlert className="w-3 h-3 text-red-300 shrink-0" />
                    <span className="truncate">{slot.criticalBlockers[0]}</span>
                    {canRetryScoped &&
                      slot.failedRequirementIds.slice(0, 2).map((reqId) => (
                        <button
                          key={reqId}
                          type="button"
                          data-testid={`retry-asset-btn-${slot.sceneId}-${reqId}`}
                          disabled={isControlBusy}
                          onClick={() => onRetryAsset(slot.sceneId, reqId)}
                          className="px-1.5 py-0.5 rounded bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-100 text-[9px] font-mono cursor-pointer disabled:opacity-50"
                        >
                          {t(`إعادة ${reqId}`, `Retry ${reqId}`)}
                        </button>
                      ))}
                  </div>
                )}

                {slot.criticalBlockers.length === 0 && slot.optionalDegradations.length > 0 && (
                  <div className="flex items-center gap-1 text-[10px] text-amber-200/90">
                    <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                    <span className="truncate">{slot.optionalDegradations[0]}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pending AI Suggestions (User-Edit Protection Accept / Keep Banner) */}
      {pendingSuggestions.length > 0 && (
        <div
          data-testid="pending-ai-suggestions-banner"
          className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/35 space-y-2 text-[10px]"
        >
          <div className="font-bold text-amber-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>
              {t(
                `اقتراح ذكاء اصطناعي معلق (${pendingSuggestions.length}) — تم الحفاظ على تعديلاتك`,
                `AI suggestion pending (${pendingSuggestions.length}) — your edits were protected`
              )}
            </span>
          </div>
          <div className="space-y-1.5 max-h-32 overflow-y-auto">
            {pendingSuggestions.slice(0, 6).map((p) => (
              <div
                key={`${p.itemId}_${p.elementId || 'item'}_${p.field}`}
                className="flex flex-wrap items-center justify-between gap-1.5 p-1.5 rounded bg-black/30 border border-white/10"
              >
                <div className="min-w-0 text-gray-200">
                  <span className="font-semibold text-white">{p.label}</span>{' '}
                  <span className="font-mono text-amber-300">[{p.field}]</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`accept-ai-suggestion-${p.itemId}-${p.field}`}
                    onClick={() =>
                      onResolvePendingSuggestion(p.itemId, p.elementId, p.field, 'accept')
                    }
                    className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-100 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    <span>{t('قبول الذكاء', 'Accept AI')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`keep-user-edit-${p.itemId}-${p.field}`}
                    onClick={() =>
                      onResolvePendingSuggestion(p.itemId, p.elementId, p.field, 'keep')
                    }
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 border border-white/15 text-gray-200 font-semibold cursor-pointer"
                  >
                    {t('الإبقاء على تعديلي', 'Keep Mine')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Honest Server Error */}
      {errorMessage && (
        <div
          data-testid="live-director-error-banner"
          className="p-2 rounded-lg bg-red-500/15 border border-red-400/35 text-[11px] text-red-200 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
};

export default LiveDirectorSessionHUD;
