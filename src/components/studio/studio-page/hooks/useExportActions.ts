import { useState, useRef, useCallback, useMemo } from "react";
import { resolveMediaDimensions } from "@/components/Timeline";
import { isActualMediaUrl } from "@/lib/media-streaming";
import { ExportSettings } from "@/components/studio/ExportModal";
import toast from "react-hot-toast";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import {
  buildVisualItemsForExport,
  resolveExportDimensions,
} from "../utils/exportPlan";
import { downloadBlob } from "../utils/downloadBlob";
import {
  canUserRemoveWatermark,
  DEFAULT_OUTRO_DURATION_SECONDS,
} from "@/lib/composition/watermark";
import { BrandIdentityResolver } from "@/lib/director/brand-identity-resolver";
import { BrandConsistencyGuard } from "@/lib/director/brand-consistency-guard";
import type { StudioState } from "./useStudioState";
import type { TimelineItem } from '@/lib/types';
import {
  evaluateCreativeBrainExportReadiness,
  type CreativeBrainExportReadiness,
  type ExportReadinessBlocker,
} from '@/lib/creative-brain/timeline-materializer';
import { sampleRenderedVideo, type RenderedFrameBatch } from '@/lib/post-render-frame-sampler';
import {
  applyApprovedTextRepair,
  buildApprovedTextRepairProposal,
  buildDeterministicAudioFindings,
  buildDeterministicBlackFrameFinding,
  buildDeterministicMetadataLeakFindings,
  buildDeterministicStaticSceneFinding,
  buildDeterministicTransitionDefectFinding,
  countSeverePostRenderFindings,
  executeAtomicRepairAttempt,
  MAX_POST_RENDER_REPAIR_ATTEMPTS,
  type AtomicRepairAttemptResult,
  type PostRenderFinding,
  type PostRenderRepairProposal,
  type PostRenderReviewResult,
} from '@/lib/post-render-quality';

export {
  countSeverePostRenderFindings,
  executeAtomicRepairAttempt,
  MAX_POST_RENDER_REPAIR_ATTEMPTS,
  type AtomicRepairAttemptResult,
};

interface ExportHistory {
  recordHistory: (cards?: any, items?: TimelineItem[]) => void;
}

export interface RepairRenderContext {
  attempts: number;
  triedFindingIds: string[];
  timelineOverride?: TimelineItem[];
  preRepairSnapshot?: TimelineItem[];
  lastValidBlob?: Blob;
  baselineSevereCount?: number;
}

export interface ExportReadinessGateDecision {
  action: 'proceed' | 'warn_and_proceed' | 'block';
  status: CreativeBrainExportReadiness['status'];
  summaryAr: string;
  blockers: ExportReadinessBlocker[];
  warningCount: number;
}

/**
 * Pure export-readiness gate for the official Studio export pipeline:
 * - `blocked_critical`: blocks misleading export and surfaces exact blockers (unless caller
 *   explicitly confirms a draft-preview export via `allowDraftPreviewExport: true`).
 * - `ready_with_warnings`: surfaces honest warnings while allowing export through the
 *   official WebCodecs + Audio + Post-Render Critic + FFmpeg pipeline.
 * - `ready`: proceeds without warnings.
 */
export function evaluateExportReadinessGate(
  readiness: CreativeBrainExportReadiness,
  options?: { allowDraftPreviewExport?: boolean }
): ExportReadinessGateDecision {
  if (readiness.status === 'blocked_critical') {
    const blockerPreview = readiness.criticalBlockers
      .slice(0, 3)
      .map((b) => (b.sceneNumber > 0 ? `مشهد ${b.sceneNumber}: ${b.message}` : b.message))
      .join(' | ');
    const moreCount = Math.max(0, readiness.criticalBlockers.length - 3);
    const suffix = moreCount > 0 ? ` (+${moreCount} عائق آخر)` : '';

    if (options?.allowDraftPreviewExport) {
      return {
        action: 'warn_and_proceed',
        status: readiness.status,
        summaryAr: `تصدير مسودة معاينة مع ${readiness.criticalBlockers.length} أصل حرج غير مكتمل: ${blockerPreview}${suffix}`,
        blockers: readiness.criticalBlockers,
        warningCount: readiness.warnings.length,
      };
    }

    return {
      action: 'block',
      status: readiness.status,
      summaryAr: `يتعذر التصدير النهائي لوجود ${readiness.criticalBlockers.length} عائق حرج: ${blockerPreview}${suffix}`,
      blockers: readiness.criticalBlockers,
      warningCount: readiness.warnings.length,
    };
  }

  if (readiness.status === 'ready_with_warnings') {
    const warnPreview = readiness.warnings
      .slice(0, 2)
      .map((w) => ((w.sceneNumber ?? 0) > 0 ? `مشهد ${w.sceneNumber}: ${w.message}` : w.message))
      .join(' | ');
    return {
      action: 'warn_and_proceed',
      status: readiness.status,
      summaryAr: `تصدير مع ${readiness.warnings.length} تنبيه غير حرج (بعض الأصول الاختيارية أو المشاهد المؤقتة قيد الاستكمال): ${warnPreview}`,
      blockers: [],
      warningCount: readiness.warnings.length,
    };
  }

  return {
    action: 'proceed',
    status: 'ready',
    summaryAr: '',
    blockers: [],
    warningCount: 0,
  };
}

export type ExportModalStage = 'config' | 'exporting' | 'completed' | 'failed';

/**
 * Video export flow: opens the export modal, manages export lifecycle, 
 * tracks honest progress metrics, and downloads the rendered video.
 */
export function useExportActions(state: StudioState, history: ExportHistory) {
  const {
    project,
    projectTitle,
    cards,
    isExporting,
    setIsExporting,
    videoTrackItems,
    videoRef,
    setVideoTrackItems,
    setShowExportModal,
    activePresetId,
    setNativeDimensions,
    nativeDimensions,
    canvasSettings,
    layersStateRef,
    scenes,
    aiMetadata,
    token,
  } = state;

  // Staged Export Lifecycle State
  const [exportStage, setExportStage] = useState<ExportModalStage>('config');
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStageMessage, setExportStageMessage] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [completedBlob, setCompletedBlob] = useState<Blob | null>(null);
  const [completedFileName, setCompletedFileName] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [estimatedRemainingSeconds, setEstimatedRemainingSeconds] = useState<number | null>(null);
  const [appliedExportSettings, setAppliedExportSettings] = useState<ExportSettings | null>(null);
  const [primaryMediaUrl, setPrimaryMediaUrl] = useState<string | undefined>(undefined);
  const [exportReadiness, setExportReadiness] = useState<CreativeBrainExportReadiness | null>(null);
  const [postRenderReviewResult, setPostRenderReviewResult] = useState<PostRenderReviewResult | null>(null);
  const [pendingRepairProposal, setPendingRepairProposal] = useState<PostRenderRepairProposal | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancellationTokenRef = useRef<{ isCancelled: boolean }>({ isCancelled: false });
  const lastSampledBatchRef = useRef<RenderedFrameBatch | null>(null);
  const lastRenderedItemsRef = useRef<TimelineItem[]>([]);
  const lastRepairContextRef = useRef<RepairRenderContext>({ attempts: 0, triedFindingIds: [] });

  const cancelExport = () => {
    cancellationTokenRef.current.isCancelled = true;
    setIsExporting(false);
    setExportStage('config');
    setExportProgress(0);
    setExportStageMessage('تم إلغاء التصدير.');
    setExportError(null);
    toast('تم إلغاء تصدير الفيديو', { icon: '🛑' });
  };

  // Compute accurate total timeline duration from placed timeline items only
  const projectDuration = useMemo(() => {
    const trackDur = videoTrackItems.reduce(
      (acc, i) => Math.max(acc, (i.start || 0) + (i.duration || 0)),
      0
    );
    return Math.max(trackDur, 0);
  }, [videoTrackItems]);

  const resetExportState = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setExportStage('config');
    setExportProgress(0);
    setExportStageMessage('');
    setExportError(null);
    setCompletedBlob(null);
    setCompletedFileName('');
    setElapsedSeconds(0);
    setEstimatedRemainingSeconds(null);
    setPostRenderReviewResult(null);
    setPendingRepairProposal(null);
    setExportReadiness(null);
    lastSampledBatchRef.current = null;
    lastRenderedItemsRef.current = [];
    lastRepairContextRef.current = { attempts: 0, triedFindingIds: [] };
  }, []);

  const resolveActiveGenerationSessionId = (items: TimelineItem[]): string | undefined => {
    const metaSession = (aiMetadata as any)?.creationChat?.activeGenerationSessionId;
    if (typeof metaSession === 'string' && metaSession.length > 0) return metaSession;
    const sessionIds = items
      .map((it) => (it.metadata as any)?.generationSessionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    return sessionIds.length > 0 ? sessionIds[sessionIds.length - 1] : undefined;
  };

  const handleExportClick = () => {
    resetExportState();
    setNativeDimensions(undefined);

    const readiness = evaluateCreativeBrainExportReadiness({
      timelineItems: videoTrackItems,
      scenes: scenes || [],
      generationSessionId: resolveActiveGenerationSessionId(videoTrackItems),
    });
    setExportReadiness(readiness);
    const gate = evaluateExportReadinessGate(readiness);
    if (gate.action === 'block') {
      setExportStageMessage(gate.summaryAr);
      toast.error(gate.summaryAr, { duration: 6000 });
    } else if (gate.action === 'warn_and_proceed') {
      setExportStageMessage(gate.summaryAr);
      toast(gate.summaryAr, { icon: '⚠️', duration: 5000 });
    }

    setShowExportModal(true);

    // Detect Primary Asset Thumbnail / Dimensions
    const visualItems = videoTrackItems
      .filter((i) => ["video", "image", "scene"].includes(i.type))
      .sort((a, b) => a.start - b.start);

    if (visualItems.length > 0) {
      const primary = visualItems[0] as any;
      const rawCandidate = primary.url || primary.src;
      const url = isActualMediaUrl(rawCandidate)
        ? rawCandidate
        : isActualMediaUrl(primary.content)
        ? primary.content
        : undefined;
      setPrimaryMediaUrl(url);

      if (url) {
        resolveMediaDimensions(
          url,
          primary.type === "video" ? "video" : "image",
        )
          .then((dims) => {
            console.log("[Export] Resolved Native Dims:", dims);
            setNativeDimensions(dims);
          })
          .catch(console.error);
      }
    } else {
      setPrimaryMediaUrl(undefined);
    }
  };

  const confirmExport = async (settings: ExportSettings, repairContext: RepairRenderContext = { attempts: 0, triedFindingIds: [] }) => {
    console.log("[Export] confirmExport called with settings:", settings);

    if (isExporting && repairContext.attempts === 0) {
      console.warn("[Export] Already exporting, ignoring request");
      return;
    }

    const exportTimelineItems = repairContext.timelineOverride || videoTrackItems;

    // Honest export readiness gate before entering official WebCodecs / FFmpeg render
    if (repairContext.attempts === 0) {
      const readiness = evaluateCreativeBrainExportReadiness({
        timelineItems: exportTimelineItems,
        scenes: scenes || [],
        generationSessionId: resolveActiveGenerationSessionId(exportTimelineItems),
      });
      setExportReadiness(readiness);
      const gate = evaluateExportReadinessGate(readiness, {
        allowDraftPreviewExport: Boolean((settings as any)?.allowDraftPreviewExport),
      });
      if (gate.action === 'block') {
        setAppliedExportSettings(settings);
        setExportStage('failed');
        setExportProgress(0);
        setExportStageMessage('تعذر التصدير قبل معالجة الأصول الحرجة المفقودة.');
        setExportError(gate.summaryAr);
        toast.error(gate.summaryAr, { duration: 7000 });
        return;
      }
      if (gate.action === 'warn_and_proceed') {
        toast(gate.summaryAr, { icon: '⚠️', duration: 6000 });
      }
    }

    setAppliedExportSettings(settings);
    cancellationTokenRef.current = { isCancelled: false };
    setExportStage('exporting');
    setExportProgress(0);
    setExportStageMessage('جارٍ تجهيز بيئة المعالجة والوسائط...');
    setExportError(null);
    if (repairContext.attempts === 0) {
      setCompletedBlob(null);
      setPostRenderReviewResult(null);
      setPendingRepairProposal(null);
    }
    setElapsedSeconds(0);
    setEstimatedRemainingSeconds(null);
    setIsExporting(true);

    let renderedTimelineItems: TimelineItem[] = [];

    const restorePreRepairSnapshot = (reasonText: string) => {
      if (repairContext.preRepairSnapshot) {
        const snapshotCopy = structuredClone(repairContext.preRepairSnapshot);
        videoRef.current = snapshotCopy;
        setVideoTrackItems(snapshotCopy);
        history.recordHistory(undefined, snapshotCopy);
      }
      if (repairContext.lastValidBlob) {
        setCompletedBlob(repairContext.lastValidBlob);
        setExportStage('completed');
        setExportStageMessage('فشل الإصلاح؛ تم التراجع الذري والاحتفاظ بآخر تصدير صالح.');
        toast.error(`تم التراجع عن الإصلاح والاحتفاظ بالتصدير السابق: ${reasonText}`);
      }
    };

    const finishRenderedOutput = async (blob: Blob, fileName: string): Promise<void> => {
      setExportStageMessage('جارٍ فحص الإطارات والصوت النهائي...');
      let review: PostRenderReviewResult = {
        status: 'unavailable',
        reason: 'frame_sampling_not_completed',
        visionExecuted: false,
        findings: [],
        repairProposals: [],
        omittedSceneIds: [],
        attempts: repairContext.attempts,
        maxAttempts: MAX_POST_RENDER_REPAIR_ATTEMPTS,
      };
      try {
        const contract = aiMetadata?.creativePlanContract?.contract;
        const sampled = await sampleRenderedVideo(blob, contract);
        lastSampledBatchRef.current = sampled;
        lastRenderedItemsRef.current = renderedTimelineItems;

        const deterministicFindings: PostRenderFinding[] = [];
        const pushUnique = (f: PostRenderFinding | null) => {
          if (!f) return;
          if (!deterministicFindings.some((existing) => existing.findingId === f.findingId)) {
            deterministicFindings.push(f);
          }
        };

        for (const sample of sampled.samples) {
          pushUnique(buildDeterministicBlackFrameFinding(sample, contract));
        }

        const staticStarts = new Map(
          sampled.samples
            .filter((s) => s.pairId && s.sampleRole === 'static_start')
            .map((s) => [s.pairId!, s])
        );
        for (const endSample of sampled.samples.filter((s) => s.pairId && s.sampleRole === 'static_end')) {
          const startSample = staticStarts.get(endSample.pairId!);
          if (!startSample) continue;
          pushUnique(
            buildDeterministicStaticSceneFinding({
              startSample,
              endSample,
              sceneId: startSample.sceneId,
              sceneDurationSec: endSample.timestampSec - startSample.timestampSec + 0.8,
              contract,
            })
          );
        }

        const transBefore = new Map(
          sampled.samples
            .filter((s) => s.pairId && s.sampleRole === 'transition_before')
            .map((s) => [s.pairId!, s])
        );
        for (const afterSample of sampled.samples.filter((s) => s.pairId && s.sampleRole === 'transition_after')) {
          const beforeSample = transBefore.get(afterSample.pairId!);
          if (!beforeSample) continue;
          pushUnique(
            buildDeterministicTransitionDefectFinding({
              beforeSample,
              afterSample,
              fromSceneId: beforeSample.sceneId,
              toSceneId: afterSample.sceneId,
              contract,
            })
          );
        }

        if (sampled.audioSummary) {
          for (const af of buildDeterministicAudioFindings({
            audioSummary: sampled.audioSummary,
            totalDurationSec: sampled.durationSec,
            contract,
            samples: sampled.samples,
          })) {
            pushUnique(af);
          }
        }

        for (const leak of buildDeterministicMetadataLeakFindings({
          timelineItems: renderedTimelineItems,
          contract,
          language: aiMetadata?.creativeProductionPlan?.language || (aiMetadata as any)?.language,
          direction: aiMetadata?.creativeProductionPlan?.textDirection,
          samples: sampled.samples,
        })) {
          pushUnique(leak);
        }

        const tried = new Set(repairContext.triedFindingIds);
        const repairProposals: PostRenderRepairProposal[] =
          repairContext.attempts >= MAX_POST_RENDER_REPAIR_ATTEMPTS
            ? []
            : deterministicFindings
                .filter((f) => !tried.has(f.findingId))
                .map((f) => buildApprovedTextRepairProposal(f, exportTimelineItems))
                .filter((p): p is PostRenderRepairProposal => Boolean(p))
                .slice(0, MAX_POST_RENDER_REPAIR_ATTEMPTS - repairContext.attempts);

        review = {
          status: 'partial',
          reason: 'deterministic_local_audit_complete',
          visionExecuted: false,
          findings: deterministicFindings,
          repairProposals,
          omittedSceneIds: sampled.omittedSceneIds,
          attempts: repairContext.attempts,
          maxAttempts: MAX_POST_RENDER_REPAIR_ATTEMPTS,
          audioSummary: sampled.audioSummary ?? null,
        };
      } catch (error: any) {
        review = {
          status: 'unavailable',
          reason: error?.message || 'post_render_review_failed',
          visionExecuted: false,
          findings: [],
          repairProposals: [],
          omittedSceneIds: [],
          attempts: repairContext.attempts,
          maxAttempts: MAX_POST_RENDER_REPAIR_ATTEMPTS,
        };
      }

      // Check degradation against pre-repair baseline when this run was a repair attempt
      const severeCount = countSeverePostRenderFindings(review.findings);
      if (
        repairContext.attempts > 0 &&
        repairContext.lastValidBlob &&
        typeof repairContext.baselineSevereCount === 'number' &&
        severeCount > repairContext.baselineSevereCount
      ) {
        restorePreRepairSnapshot(
          `ارتفع عدد العيوب الحرجة (${severeCount} > ${repairContext.baselineSevereCount})`
        );
        setPostRenderReviewResult(review);
        setPendingRepairProposal(null);
        return;
      }

      // Commit the valid exported artifact & surface non-blocking review state
      setCompletedBlob(blob);
      setCompletedFileName(fileName);
      setPostRenderReviewResult(review);
      setPendingRepairProposal(
        repairContext.attempts < MAX_POST_RENDER_REPAIR_ATTEMPTS
          ? review.repairProposals[0] || null
          : null
      );
      lastRepairContextRef.current = {
        attempts: repairContext.attempts,
        triedFindingIds: repairContext.triedFindingIds,
        lastValidBlob: blob,
        baselineSevereCount: severeCount,
      };

      setExportProgress(100);
      setExportStage('completed');
      setExportStageMessage(
        review.status === 'reviewed'
          ? 'اكتمل التصدير والفحص البصري'
          : review.findings.length > 0
            ? `اكتمل التصدير مع ${review.findings.length} ملاحظة فحص قابلة للمراجعة`
            : 'اكتمل التصدير والفحص التقني بنجاح'
      );
      downloadBlob(blob, fileName);

      if (review.status === 'unavailable') {
        toast(`تم التصدير، لكن فحص الإطارات لم يكتمل: ${review.reason || 'سبب غير معروف'}`, {
          icon: 'ℹ️',
          duration: 5000,
        });
      } else if (review.findings.length > 0) {
        const unresolved = review.findings.filter((finding) => finding.unresolved).length;
        toast(
          `اكتمل التصدير مع ${review.findings.length} ملاحظة فحص${unresolved ? ` (${unresolved} غير مرتبطة بمشهد)` : ''}.`,
          { icon: '⚠️', duration: 6000 }
        );
      } else {
        toast.success('تم التصدير وفحص الجودة بنجاح.');
      }
    };

    const startTime = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    try {
      // Resolve Settings & Aspect Ratio Preset (Guarantees 9:16 export is never silently overridden to 16:9)
      const detectedRatio = (state as any).aiMetadata?.aspectRatio || (project as any)?.aspectRatio;
      let effectivePresetId = activePresetId;
      if (detectedRatio === '9:16' && effectivePresetId === 'youtube') {
        effectivePresetId = 'tiktok';
      } else if (detectedRatio === '1:1' && effectivePresetId === 'youtube') {
        effectivePresetId = 'square';
      }

      const currentPreset =
        ASPECT_RATIO_PRESETS.find((p) => p.id === effectivePresetId) ||
        ASPECT_RATIO_PRESETS[0];
      const ratio = currentPreset.ratio;
      const editorW = currentPreset.width;

      const { width, height } = resolveExportDimensions(
        settings.resolution,
        nativeDimensions,
        ratio,
      );

      const targetFps = settings.fps || 30;

      const activeLayers = layersStateRef.current || [];
      const audioLayers = activeLayers.filter((l) => l.type === "audio");
      const visualLayers = activeLayers.filter((l) => l.type !== "audio");

      const findParentLayer = (item: any, isAudioTrackItem: boolean) => {
        if (item.layerId) {
          const byId = activeLayers.find((l) => l.id === item.layerId);
          if (byId) return byId;
        }
        const idx = Number.isFinite(item.layerIndex) ? item.layerIndex : 0;
        return isAudioTrackItem
          ? audioLayers[idx] || audioLayers.find((l) => l.order === idx)
          : visualLayers.find((l) => l.order === idx);
      };

      const isParentTrackVisible = (item: any, isAudioTrackItem: boolean): boolean => {
        const parentLayer = findParentLayer(item, isAudioTrackItem);
        if (!parentLayer) return true;
        return parentLayer.isVisible !== false && (parentLayer as any).isHidden !== true;
      };

      const isParentTrackMuted = (item: any, isAudioTrackItem: boolean): boolean => {
        const parentLayer = findParentLayer(item, isAudioTrackItem);
        if (!parentLayer) return false;
        return (parentLayer as any).isMuted === true;
      };

      // Resolve brand identity and enforce strict brand consistency guard before export
      const detectedBrief = (state as any).aiMetadata?.generationPrompt || projectTitle || (project as any)?.name || '';
      const resolvedBrand = BrandIdentityResolver.resolve({
        creativeBrief: detectedBrief,
        brandAssets: (project as any)?.brandAssets,
      });
      const sanitizedExportItems = BrandConsistencyGuard.sanitizeTimelineItems(exportTimelineItems, resolvedBrand);

      // Prepare Visual Items for Export (Scale + Layer Order + Visibility + Parent Track Mute)
      const visualItemsForExport = buildVisualItemsForExport(
        sanitizedExportItems,
        activeLayers,
      )
        .filter((i) => (i as any).hidden !== true && isParentTrackVisible(i, false))
        .map((i) =>
          isParentTrackMuted(i, false)
            ? { ...i, isMuted: true, volume: 0 }
            : i
        );

      // Prepare Placed & Enabled Audio Items for Export (Identical for WebCodecs and FFmpeg; excludes unplaced state.cards)
      const enabledAudioItemsForExport = sanitizedExportItems.filter((i) => {
        const isAudioType =
          i.type === "music" ||
          i.type === "audio" ||
          i.type === "voice" ||
          i.type === "sfx";
        if (!isAudioType) return false;
        if (i.visible === false || (i as any).hidden === true) return false;
        if (!isParentTrackVisible(i, true) || isParentTrackMuted(i, true)) return false;
        if (i.isMuted || (i.volume ?? 1) <= 0) return false;
        if ((i.duration ?? 0) <= 0) return false;

        const candidateUrl =
          i.audioUrl ||
          i.url ||
          (typeof i.content === "string" ? i.content : "");
        return Boolean(candidateUrl && isActualMediaUrl(candidateUrl));
      });
      renderedTimelineItems = [...visualItemsForExport, ...enabledAudioItemsForExport] as TimelineItem[];

      // 1. Probe GPU Hardware Acceleration (WebCodecs + WebGPU)
      const { ExportAccelerationDetector } = await import("@/lib/composition/acceleration-detector");
      const capabilities = await ExportAccelerationDetector.detectCapabilities();
      console.log("[Export] Detected Acceleration Capabilities:", capabilities);

      const hasHardwareEncoder =
        capabilities.hasWebCodecs &&
        typeof (window as any).VideoEncoder !== "undefined";

      if (hasHardwareEncoder) {
        console.log("[Export] Selecting GPU-Accelerated Pipeline (WebCodecs + Canvas 2D Compositor + Mediabunny)...");
        setExportStageMessage(`جارٍ التجهيز للمعالجة الفائقة (${settings.resolution})...`);

        const { TimelineNormalizer } = await import("@/lib/composition/normalizer");
        const { auditCompositionForGpuExport } = await import("@/lib/composition/export-guardrail");
        const { WebCodecsAcceleratedExporter } = await import("@/lib/composition/webcodecs-exporter");

        const allItemsForComposition = [
          ...visualItemsForExport,
          ...enabledAudioItemsForExport,
        ];

        const composition = TimelineNormalizer.normalize({
          projectId: project?.id || "studio-project",
          projectName: projectTitle,
          timelineItems: allItemsForComposition,
          preset: currentPreset,
          customDimensions: { width, height },
          canvasSettings,
          fps: targetFps,
        });

        const audit = auditCompositionForGpuExport(composition);
        if (!audit.isSupported) {
          console.warn(
            "[Export] Composition unsupported by GPU accelerated pipeline; falling back to CPU FFmpeg WASM:",
            audit.reasons
          );
        } else {
          try {
            const isGpuProfileRequested =
              typeof window !== "undefined" &&
              (new URLSearchParams(window.location.search).get("gpu_profile") === "1" ||
                localStorage?.getItem("gpu_profile") === "1" ||
                (window as any).__GPU_EXPORT_PROFILING__ === true);

            const exportResult = await WebCodecsAcceleratedExporter.exportComposition(composition, {
              settings: {
                width,
                height,
                fps: targetFps,
                format: "mp4",
                videoCodec: settings.videoCodec,
                audioBitrate: settings.audioBitrate,
                qualityProfile: settings.qualityProfile,
                quality:
                  settings.qualityProfile === "pro"
                    ? "high"
                    : settings.qualityProfile || "balanced",
                crf: settings.crf,
                globalFilter: state.globalFilter,
                // Enforce watermark & CapCut-style animated outro for Free users;
                // only Paid Subscribers and Super Admins can remove them.
                watermark: canUserRemoveWatermark({
                  role: (state as any).user?.role,
                  subscription: state.subscription,
                })
                  ? { enabled: false }
                  : {
                      enabled: true,
                      position: "top-right",
                      includeOutro: true,
                      outroDurationSeconds: DEFAULT_OUTRO_DURATION_SECONDS,
                      locale:
                        typeof window !== "undefined" &&
                        window.location.pathname.startsWith("/en")
                          ? "en"
                          : "ar",
                    },
              },
              cancellationToken: cancellationTokenRef.current,
              enableProfiling: isGpuProfileRequested,
              onProgress: (ev) => {
                const pct = Math.min(100, Math.max(0, Math.round(ev.progressFraction * 100)));
                setExportProgress(pct);

                let stageLabel = 'جارٍ تصدير الفيديو...';
                if (ev.stage === 'VALIDATING' || ev.stage === 'RESOLVING_ASSETS' || ev.stage === 'PREPARING_PLANS' || ev.stage === 'CONFIGURING') {
                  stageLabel = 'جارٍ تجهيز الإطارات والوسائط...';
                } else if (ev.stage === 'RENDERING_FRAMES') {
                  stageLabel = ev.totalFrames > 0
                    ? `جارٍ معالجة الإطارات (${ev.currentFrame || 0} من ${ev.totalFrames})`
                    : 'جارٍ معالجة إطارات الفيديو...';
                } else if (ev.stage === 'ENCODING') {
                  stageLabel = 'جارٍ ترميز ومعالجة تدفق الفيديو...';
                } else if (ev.stage === 'VERIFYING_OUTPUT' || ev.stage === 'COMMITTING') {
                  stageLabel = 'جارٍ تجميع ملف الفيديو والصوت...';
                } else if (ev.message) {
                  stageLabel = ev.message;
                }
                setExportStageMessage(stageLabel);

                if (typeof ev.estimatedRemainingMs === 'number' && ev.estimatedRemainingMs > 0) {
                  setEstimatedRemainingSeconds(Math.max(0, Math.round(ev.estimatedRemainingMs / 1000)));
                } else if (ev.progressFraction > 0.05) {
                  const elapsedNow = (Date.now() - startTime) / 1000;
                  const estTotal = elapsedNow / ev.progressFraction;
                  const rem = Math.max(0, Math.round(estTotal - elapsedNow));
                  setEstimatedRemainingSeconds(rem);
                }
              },
            });

            const fileName = `${projectTitle || "video"}_${settings.resolution}.mp4`;
            await finishRenderedOutput(exportResult.outputBlob, fileName);
            return;
          } catch (gpuError: any) {
            const errCode = gpuError?.details?.code ?? gpuError?.code;
            if (cancellationTokenRef.current.isCancelled || errCode === 'EXPORT_CANCELLED') {
              return;
            }
            console.error("[Export] WebCodecs GPU export encountered runtime error, falling back to FFmpeg WASM:", gpuError);
            const hasMotionScenes = visualItemsForExport.some(
              (it) => it.type === "scene" || Boolean(it.motionGraphics)
            );
            if (hasMotionScenes) {
              toast.error(
                `تعذر التصدير السريع عبر WebCodecs (${gpuError?.message || 'خطأ ترميز'}). قد لا يظهر الموشن جرافيك في المعالجة الاحتياطية.`,
                { duration: 7000 }
              );
            }
          }
        }
      }

      // 2. Fallback to CPU FFmpeg WASM if WebCodecs is not available or unsupported
      console.warn("[Export] Falling back to CPU FFmpeg WASM pipeline.");
      setExportStageMessage(`جارٍ المعالجة الاحتياطية (${settings.resolution})...`);

      let renderTimelineToVideo;
      try {
        const mod = await import("@/lib/ffmpeg-video");
        renderTimelineToVideo = mod.renderTimelineToVideo;
      } catch (err: any) {
        console.error("[Export] Failed to load export engine:", err);
        if (
          err.name === "ChunkLoadError" ||
          err.message?.includes("Loading chunk")
        ) {
          toast.error("New version detected! Reloading...");
          setTimeout(() => window.location.reload(), 500);
          return;
        }
        throw err;
      }

      const allAudioItems = enabledAudioItemsForExport;

      const blob = await renderTimelineToVideo(
        visualItemsForExport,
        allAudioItems,
        {
          width,
          height,
          editorWidth: editorW,
          presetId: settings.presetId,
          projectId: project?.id,
          canvasSettings,
          onProgress: (p) => {
            const pct = Math.min(100, Math.max(0, Math.round(p)));
            setExportProgress(pct);
            if (pct < 85) {
              setExportStageMessage(`جارٍ معالجة الإطارات ... ${pct}%`);
            } else {
              setExportStageMessage('جارٍ تجميع ملف الفيديو النهائي...');
            }
            if (pct > 5) {
              const elapsedNow = (Date.now() - startTime) / 1000;
              const estTotal = elapsedNow / (pct / 100);
              const rem = Math.max(0, Math.round(estTotal - elapsedNow));
              setEstimatedRemainingSeconds(rem);
            }
          },
        },
      );

      const fileName = `${projectTitle || "video"}_${settings.resolution}.mp4`;
      await finishRenderedOutput(blob, fileName);
    } catch (error: any) {
      console.error("[Export] Export Error:", error);
      if (repairContext.preRepairSnapshot || repairContext.lastValidBlob) {
        restorePreRepairSnapshot(error?.message || 'خطأ غير معروف');
      } else {
        setExportStage('failed');
        setExportError(error?.message || "حدث خطأ أثناء معالجة وتصدير الفيديو");
        toast.error(`فشل التصدير: ${error?.message || "خطأ غير معروف"}`);
      }
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsExporting(false);
    }
  };

  /** Explicit non-blocking user opt-in to run server Vision review on the last exported frames. */
  const requestVisionPostRenderReview = useCallback(async (): Promise<PostRenderReviewResult | null> => {
    const sampled = lastSampledBatchRef.current;
    if (!sampled || !project?.id) return null;
    const contract = aiMetadata?.creativePlanContract?.contract;
    const mappedIds = new Set(
      (contract?.scenes || []).flatMap(
        (scene) => scene.timelineMapping?.items.map((item) => item.timelineItemId) || []
      )
    );
    const reviewItems = lastRenderedItemsRef.current
      .filter((item) => mappedIds.has(item.id))
      .slice(0, 500)
      .map((item) => ({
        id: item.id,
        type: item.type,
        locked: item.locked,
        visible: item.visible,
        start: item.start,
        duration: item.duration,
        content: typeof item.content === 'string' ? item.content : undefined,
        sceneId: item.sceneId,
        textStyle: item.textStyle,
        motionGraphics: item.motionGraphics,
      }));
    const ctx = lastRepairContextRef.current;
    try {
      const response = await fetch('/api/ai/editing/post-render-review', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          projectId: project.id,
          durationSec: sampled.durationSec,
          contactSheetDataUri: sampled.contactSheetDataUri,
          samples: sampled.samples.map(({ dataUri: _dataUri, ...sample }) => sample),
          audioSummary: sampled.audioSummary ?? null,
          contract,
          timelineItems: reviewItems,
          attempts: ctx.attempts,
          maxAttempts: MAX_POST_RENDER_REPAIR_ATTEMPTS,
          triedFindingIds: ctx.triedFindingIds,
          omittedSceneIds: sampled.omittedSceneIds,
        }),
      });
      const result = await response.json();
      if (response.ok && result?.report) {
        const nextReport = result.report as PostRenderReviewResult;
        setPostRenderReviewResult(nextReport);
        setPendingRepairProposal(
          ctx.attempts < MAX_POST_RENDER_REPAIR_ATTEMPTS
            ? nextReport.repairProposals[0] || null
            : null
        );
        return nextReport;
      }
      return null;
    } catch {
      return null;
    }
  }, [aiMetadata, project?.id, token]);

  /** Explicit non-blocking approval of `pendingRepairProposal` with atomic snapshot & rollback. */
  const approvePendingRepair = useCallback(async (): Promise<void> => {
    const repair = pendingRepairProposal;
    const settings = appliedExportSettings;
    const prevBlob = completedBlob;
    const ctx = lastRepairContextRef.current;
    if (!repair || !settings || !prevBlob) return;
    if (
      ctx.attempts >= MAX_POST_RENDER_REPAIR_ATTEMPTS ||
      ctx.triedFindingIds.includes(repair.findingId)
    ) {
      setPendingRepairProposal(null);
      return;
    }

    const preRepairSnapshot = structuredClone(videoTrackItems);
    const mappedIds = new Set(repair.itemChanges.map((change) => change.itemId));
    try {
      const repairResponse = await fetch('/api/ai/editing/post-render-repair', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          projectId: project?.id,
          contract: aiMetadata?.creativePlanContract?.contract,
          finding: postRenderReviewResult?.findings.find((f) => f.findingId === repair.findingId),
          proposal: repair,
          timelineItems: preRepairSnapshot
            .filter((item) => mappedIds.has(item.id))
            .map((item) => ({
              id: item.id,
              type: item.type,
              locked: item.locked,
              textStyle: item.textStyle,
              motionGraphics: item.motionGraphics,
              opacity: item.opacity,
              start: item.start,
              duration: item.duration,
              trimStart: item.trimStart,
              trimEnd: item.trimEnd,
            })),
        }),
      });
      const approvedResult = await repairResponse.json();
      const nextItems =
        repairResponse.ok && approvedResult?.success
          ? applyApprovedTextRepair(structuredClone(preRepairSnapshot), repair)
          : null;

      if (!nextItems) {
        toast.error(
          `تم الاحتفاظ بالتصدير الحالي؛ تعذر تطبيق الإصلاح بأمان: ${approvedResult?.error || 'تغير الربط الزمني'}`
        );
        return;
      }

      setPendingRepairProposal(null);
      history.recordHistory(undefined, nextItems);
      videoRef.current = nextItems;
      setVideoTrackItems(nextItems);
      setExportProgress(0);
      setExportStageMessage('تم اعتماد إصلاح المشهد؛ جارٍ إعادة تصدير الفيديو كاملاً...');

      await confirmExport(settings, {
        attempts: ctx.attempts + 1,
        triedFindingIds: [...ctx.triedFindingIds, repair.findingId],
        timelineOverride: nextItems,
        preRepairSnapshot,
        lastValidBlob: prevBlob,
        baselineSevereCount: ctx.baselineSevereCount,
      });
    } catch (err: any) {
      videoRef.current = preRepairSnapshot;
      setVideoTrackItems(preRepairSnapshot);
      history.recordHistory(undefined, preRepairSnapshot);
      setCompletedBlob(prevBlob);
      toast.error(`تم التراجع عن الإصلاح والاحتفاظ بالتصدير السابق: ${err?.message || 'خطأ غير معروف'}`);
    }
  }, [
    pendingRepairProposal,
    appliedExportSettings,
    completedBlob,
    videoTrackItems,
    token,
    project?.id,
    aiMetadata,
    postRenderReviewResult,
    history,
    videoRef,
    setVideoTrackItems,
  ]);

  const dismissPostRenderReview = useCallback(() => {
    setPendingRepairProposal(null);
    setPostRenderReviewResult(null);
  }, []);

  return {
    handleExportClick,
    confirmExport,
    cancelExport,
    resetExportState,
    exportStage,
    exportProgress,
    exportStageMessage,
    exportError,
    completedBlob,
    completedFileName,
    elapsedSeconds,
    estimatedRemainingSeconds,
    appliedExportSettings,
    primaryMediaUrl,
    exportReadiness,
    projectDuration,
    postRenderReviewResult,
    pendingRepairProposal,
    requestVisionPostRenderReview,
    approvePendingRepair,
    dismissPostRenderReview,
  };
}

export type ExportActions = ReturnType<typeof useExportActions>;
