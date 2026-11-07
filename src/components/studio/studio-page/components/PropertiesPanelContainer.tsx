import PropertiesPanel from "@/components/studio/PropertiesPanel";
import type { StudioController } from "../hooks/useStudioController";
import { v4 as uuidv4 } from "uuid";
import { TimelineItem } from "@/lib/types";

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
    selectedMotionElementId,
    setSelectedMotionElementId,
    currentTime,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    handleAddMotionGraphicsScene,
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
      projectAssets={studio.project?.assets}
      contextItems={studio.videoTrackItems}
      onApplyCaptionDesignPlan={studio.handleApplyCaptionDesignPlan}
      selectedMotionElementId={selectedMotionElementId}
      onSelectMotionElementId={setSelectedMotionElementId}
      currentTime={currentTime}
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={handleUndo}
      onRedo={handleRedo}
      onApplyMotionScene={(newDoc: any, dur: number) => {
        const item: TimelineItem = {
          id: uuidv4(),
          type: "scene",
          start: currentTime || 0,
          duration: dur || newDoc.duration || 10,
          content: newDoc.name || "مشهد موشن جرافيك بالذكاء الاصطناعي",
          motionGraphics: newDoc,
          visible: true,
          transform: {
            x: (newDoc.width || 1920) / 2,
            y: (newDoc.height || 1080) / 2,
            scale: 1,
            rotation: 0,
          },
          metadata: {
            isCodeAuthored: true,
            contractSchemaVersion: "1.0",
            source: {
              html: newDoc.compiledHtml,
              css: newDoc.compiledCss,
              js: newDoc.compiledJs,
              fullDocument: newDoc.compiledHtml,
            },
          },
        };
        handleAddMotionGraphicsScene(item);
      }}
      onUpdateMotionGraphics={(updated: any, isCommit: boolean = true) => {
        if (activeVideoId) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((item) => {
                if (item.id !== activeVideoId) return item;
                if (updated && updated.motionGraphics) {
                  return {
                    ...item,
                    duration: updated.duration ?? item.duration,
                    motionGraphics: updated.motionGraphics,
                    metadata: updated.metadata ?? item.metadata,
                  };
                }
                return {
                  ...item,
                  duration: updated?.duration ?? item.duration,
                  motionGraphics: updated,
                };
              }),
            isCommit
          );
        }
      }}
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
