import { useStudioState } from "./useStudioState";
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
