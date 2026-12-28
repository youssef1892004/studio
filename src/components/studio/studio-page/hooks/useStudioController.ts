import { useEffect } from "react";
import { useStudioState } from "./useStudioState";
import {
  LOCAL_MEDIA_CLOUD_SYNCED_EVENT,
  getLocalMediaObjectUrl,
  type LocalMediaCloudSyncedDetail,
} from "@/lib/local-media-store";
import { prefetchTimelineMedia } from "@/components/studio/hooks/useAssetBuffer";
import { useArtifactRegistryBootstrap } from "./useArtifactRegistryBootstrap";
import { useStateRefMirrors } from "./useStateRefMirrors";
import { useEditorHistory } from "./useEditorHistory";
import { useSelection } from "./useSelection";
import { useToolShortcuts } from "./useToolShortcuts";
import { usePanelResize } from "./usePanelResize";
import { useGlobalContextMenu } from "./useGlobalContextMenu";
import { useProjectLoader } from "./useProjectLoader";
import { useBlocksSubscription } from "./useBlocksSubscription";
import { useMetadataAutosave } from "./useMetadataAutosave";
import { usePersistence } from "./usePersistence";
import { useTranscriptRecovery } from "./useTranscriptRecovery";
import { useToolbarActions } from "./useToolbarActions";
import { useLayerActions } from "./useLayerActions";
import { useAudioControls } from "./useAudioControls";
import { useContextActions } from "./useContextActions";
import { useExportActions } from "./useExportActions";
import { useVoiceBlockActions } from "./useVoiceBlockActions";
import { useAddTimelineItems } from "./useAddTimelineItems";
import { useQuickUpload } from "./useQuickUpload";
import { useClipSplitting } from "./useClipSplitting";
import { useTextClipActions } from "./useTextClipActions";
import { useAiVideoTools } from "./useAiVideoTools";
import { useMediaClipActions } from "./useMediaClipActions";
import { useStudioDerivedData } from "./useStudioDerivedData";
import { useAIGenerationCenter } from "@/components/studio/ai-generation-center/useAIGenerationCenter";

/**
 * Composition root of the studio page logic.
 *
 * Every feature hook is called here, in the same order the original single component declared its
 * effects — that order matters (e.g. the cards autosave effect must run before the timeline autosave effect).
 * The result is one flat object that the layout components read from.
 */
export function useStudioController() {
  const state = useStudioState();
  useArtifactRegistryBootstrap();
  useStateRefMirrors(state);
  const history = useEditorHistory(state);
  const selection = useSelection(state);
  useToolShortcuts(state, history);
  const panelResize = usePanelResize(state);
  useGlobalContextMenu(state);
  useProjectLoader(state, history);
  useBlocksSubscription(state);
  useMetadataAutosave(state);
  const persistence = usePersistence(state);
  useTranscriptRecovery(state);
  const toolbar = useToolbarActions(state);
  const layers = useLayerActions(state, history);
  const audio = useAudioControls(state, history);
  const splitting = useClipSplitting(state, history);
  const contextActions = useContextActions(state, history, splitting.handleSplitAtPlayhead);
  const exportActions = useExportActions(state, history);
  const voiceBlocks = useVoiceBlockActions(state, persistence);
  const addItems = useAddTimelineItems(state, history);
  const quickUpload = useQuickUpload(state, addItems);
  const textClip = useTextClipActions(state, history, persistence);
  const aiTools = useAiVideoTools(state);
  const mediaClip = useMediaClipActions(state, history);
  const derived = useStudioDerivedData(state);
  const aiGenerationCenter = useAIGenerationCenter({
    projectId: state.projectId,
    token: state.token,
  });

  // Sync local-only timeline items when the user explicitly uploads an asset to Cloud
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onCloudSynced = (ev: Event) => {
      const detail = (ev as CustomEvent<LocalMediaCloudSyncedDetail>).detail;
      if (!detail?.cloudUrl) return;
      if (detail.projectId && state.projectId && detail.projectId !== state.projectId) return;

      history.handleVideoTrackUpdate(
        (prev) =>
          prev.map((item) => {
            const matchesId =
              Boolean(detail.localMediaId) && item.localMediaId === detail.localMediaId;
            const matchesUrl =
              Boolean(detail.localUrl) &&
              (item.url === detail.localUrl ||
                item.audioUrl === detail.localUrl ||
                item.content === detail.localUrl);
            if (!matchesId && !matchesUrl) return item;

            const isAudio =
              item.type === "music" ||
              item.type === "voice" ||
              item.type === "audio" ||
              item.type === "sfx";
            const nextContent =
              typeof item.content === "string" && !item.content.startsWith("blob:")
                ? item.content
                : detail.cloudUrl;

            return {
              ...item,
              url: detail.cloudUrl,
              content: nextContent,
              audioUrl: isAudio || item.type === "video" ? detail.cloudUrl : item.audioUrl,
              storageMode: "cloud",
              uploadStatus: "done",
              localMediaId: undefined,
            };
          }),
        { silent: true },
      );
    };

    window.addEventListener(LOCAL_MEDIA_CLOUD_SYNCED_EVENT, onCloudSynced);
    return () => window.removeEventListener(LOCAL_MEDIA_CLOUD_SYNCED_EVENT, onCloudSynced);
  }, [history, state.projectId]);

  // Rehydrate fresh blob: URLs from IndexedDB for local-only timeline items after page reload
  useEffect(() => {
    if (typeof window === "undefined") return;
    const localItems = state.videoTrackItems.filter(
      (it) => it.localMediaId && it.storageMode !== "cloud",
    );
    if (localItems.length === 0) return;

    let cancelled = false;
    (async () => {
      const updates = new Map<string, string>();
      for (const item of localItems) {
        if (!item.localMediaId || updates.has(item.localMediaId)) continue;
        try {
          const freshUrl = await getLocalMediaObjectUrl(item.localMediaId);
          if (freshUrl && freshUrl !== item.url) {
            updates.set(item.localMediaId, freshUrl);
          }
        } catch {
          // Ignore individual read failures
        }
      }
      if (cancelled || updates.size === 0) return;

      history.handleVideoTrackUpdate(
        (prev) =>
          prev.map((it) => {
            if (!it.localMediaId) return it;
            const freshUrl = updates.get(it.localMediaId);
            if (!freshUrl || (it.url === freshUrl && (!it.audioUrl || it.audioUrl === freshUrl))) {
              return it;
            }
            const isAudio =
              it.type === "music" ||
              it.type === "voice" ||
              it.type === "audio" ||
              it.type === "sfx";
            const nextContent =
              typeof it.content === "string" && !it.content.startsWith("blob:")
                ? it.content
                : freshUrl;
            return {
              ...it,
              url: freshUrl,
              content: nextContent,
              audioUrl: isAudio || it.type === "video" ? freshUrl : it.audioUrl,
            };
          }),
        { silent: true },
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [history, state.videoTrackItems]);

  // Pre-warm remote timeline audio & video clips (<= 80MB) into local Blob cache
  // so seeking & playback across the timeline stay instant (0ms roundtrips).
  useEffect(() => {
    if (typeof window === "undefined" || !state.videoTrackItems.length) return;
    const urls: string[] = [];
    // Prioritize audio first (small, must never drop out), then video/images
    for (const it of state.videoTrackItems) {
      if (it.type === "audio" || it.type === "voice" || it.type === "music" || it.type === "sfx") {
        if (it.audioUrl) urls.push(it.audioUrl);
        if (it.url) urls.push(it.url);
      }
    }
    for (const it of state.videoTrackItems) {
      if (it.type === "video" || it.type === "image") {
        if (it.url) urls.push(it.url);
      }
    }
    if (urls.length > 0) {
      const timer = setTimeout(() => prefetchTimelineMedia(urls), 1200);
      return () => clearTimeout(timer);
    }
  }, [state.projectId, state.videoTrackItems.length]);

  return {
    ...state,
    ...history,
    ...selection,
    ...panelResize,
    ...persistence,
    ...toolbar,
    ...layers,
    ...audio,
    ...contextActions,
    ...exportActions,
    ...voiceBlocks,
    ...addItems,
    ...quickUpload,
    ...splitting,
    ...textClip,
    ...aiTools,
    ...mediaClip,
    ...derived,
    aiGenerationCenter,
  };
}

export type StudioController = ReturnType<typeof useStudioController>;
