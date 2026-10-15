import PropertiesPanel from "@/components/studio/PropertiesPanel";
import type { StudioController } from "../hooks/useStudioController";

interface PropertiesPanelContainerProps {
  studio: StudioController;
}

/**
 * Wires the PropertiesPanel to the studio state (selected clip / voice block).
 */
export function PropertiesPanelContainer({
  studio,
}: PropertiesPanelContainerProps) {
  const {
    setVideoTrackItems,
    activePresetId,
    setActivePresetId,
    canvasSettings,
    setCanvasSettings,
    handleVideoTrackUpdate,
    handleCardsUpdate,
    activeCardId,
    playbackRate,
    activeVideoId,
    selectedItem,
    handleUpdateVolume,
    handleDetachAudio,
    handleDeleteSelection,
    handleSplitAtPlayhead,
    handleAutoRemoveSilence,
    handleUpdateText,
    handleApplyStyleToAllText,
    handleUpdateAnimation,
    handleUpdateAdjustments,
    handleUpdateCrop,
    handleAnalyzeVideo,
    handleApplyAutoCut,
    handleUpdateItemSpeed,
  } = studio;

  return (
    <PropertiesPanel
      selectedItem={selectedItem as any}
      canvasSettings={canvasSettings}
      onUpdateCanvasSettings={setCanvasSettings}
      activePresetId={activePresetId}
      onUpdatePreset={setActivePresetId}
      currentGlobalSpeed={selectedItem?.playbackRate ?? playbackRate}
      onUpdateVolume={handleUpdateVolume}
      onUpdateSpeed={handleUpdateItemSpeed}
      onDelete={handleDeleteSelection}
      onUpdateText={handleUpdateText}
      onApplyStyleToAllText={handleApplyStyleToAllText}
      projectId={studio.project?.id}
      contextItems={studio.videoTrackItems}
      onApplyCaptionDesignPlan={studio.handleApplyCaptionDesignPlan}
      onUpdateTransform={(newTransform: any) => {
        if (activeVideoId) {
          handleVideoTrackUpdate((prev) =>
            prev.map((item) =>
              item.id === activeVideoId
                ? {
                    ...item,
                    transform: { ...(item.transform || {}), ...newTransform },
                  }
                : item,
            ),
          );
        }
      }}
      onUpdateVisibility={(visible: boolean) => {
        if (activeVideoId) {
          setVideoTrackItems((prev) =>
            prev.map((item) =>
              item.id === activeVideoId ? { ...item, visible: visible } : item,
            ),
          );
        }
      }}
      onUpdateAnimation={handleUpdateAnimation}
      onUpdateAdjustments={handleUpdateAdjustments}
      onUpdateCrop={handleUpdateCrop}
      onUpdateMute={(muted) => {
        if (activeCardId) {
          handleCardsUpdate((prev) =>
            prev.map((c) =>
              c.id === activeCardId ? { ...c, isMuted: muted } : c,
            ),
          );
        } else if (activeVideoId) {
          handleVideoTrackUpdate((prev) =>
            prev.map((i) =>
              i.id === activeVideoId ? { ...i, isMuted: muted } : i,
            ),
          );
        }
      }}
      onUpdateFade={(fadeIn, fadeOut) => {
        if (activeCardId) {
          handleCardsUpdate((prev) =>
            prev.map((c) =>
              c.id === activeCardId ? { ...c, fadeIn, fadeOut } : c,
            ),
          );
        } else if (activeVideoId) {
          handleVideoTrackUpdate((prev) =>
            prev.map((i) =>
              i.id === activeVideoId ? { ...i, fadeIn, fadeOut } : i,
            ),
          );
        }
      }}
      onUpdateTrimStart={(trimStart) => {
        if (activeCardId) {
          handleCardsUpdate((prev) =>
            prev.map((c) => (c.id === activeCardId ? { ...c, trimStart } : c)),
          );
        } else if (activeVideoId) {
          handleVideoTrackUpdate((prev) =>
            prev.map((i) =>
              i.id === activeVideoId
                ? { ...i, mediaStartOffset: trimStart }
                : i,
            ),
          );
        }
      }}
      onAnalyzeVideo={handleAnalyzeVideo}
      onApplyAutoCut={handleApplyAutoCut}
      onDetachAudio={handleDetachAudio}
      onSplitAtPlayhead={handleSplitAtPlayhead}
      onAutoRemoveSilence={handleAutoRemoveSilence}
    />
  );
}
