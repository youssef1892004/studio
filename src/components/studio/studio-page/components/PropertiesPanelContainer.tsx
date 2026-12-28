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
    videoTrackItems,
    selectedItemIds,
    setSelectedItemIds,
    setActiveCardId,
    layersState,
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
    handleApplyVolumeToTrack,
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

  const selectedIdSet = new Set(selectedItemIds || []);
  const selectedItems =
    selectedItemIds && selectedItemIds.length > 0
      ? videoTrackItems.filter((item) => selectedIdSet.has(item.id))
      : selectedItem
        ? [selectedItem]
        : [];

  const isLayerLocked = (layerId?: string) => {
    if (!layerId) return false;
    return Boolean(layersState.find((l) => l.id === layerId)?.isLocked);
  };

  const activeLayer = (selectedItem as any)?.layerId
    ? layersState.find((l) => l.id === (selectedItem as any).layerId)
    : undefined;

  const isTrackLocked =
    Boolean(activeLayer?.isLocked) ||
    (selectedItems.length > 1 &&
      selectedItems.every((item: any) => isLayerLocked(item.layerId)));

  const targetIds =
    selectedItemIds && selectedItemIds.length > 1
      ? new Set(selectedItemIds)
      : activeVideoId
        ? new Set([activeVideoId])
        : null;

  return (
    <PropertiesPanel
      selectedItem={selectedItem as any}
      selectedItems={selectedItems as any}
      isTrackLocked={isTrackLocked}
      lockedLayerName={activeLayer?.name}
      canvasSettings={canvasSettings}
      onUpdateCanvasSettings={setCanvasSettings}
      activePresetId={activePresetId}
      onUpdatePreset={setActivePresetId}
      currentGlobalSpeed={selectedItem?.playbackRate ?? playbackRate}
      onUpdateVolume={handleUpdateVolume}
      onApplyVolumeToTrack={handleApplyVolumeToTrack}
      onUpdateSpeed={handleUpdateItemSpeed}
      onDelete={handleDeleteSelection}
      onClearSelection={() => {
        setSelectedItemIds([]);
        setActiveCardId(null);
      }}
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
                if (isLayerLocked(item.layerId)) return item;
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
      onUpdateTransform={(newTransform: any, isCommit: boolean = true) => {
        if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((item) =>
                targetIds.has(item.id) && !isLayerLocked(item.layerId)
                  ? {
                      ...item,
                      transform: {
                        scale: 1,
                        x: 50,
                        y: 50,
                        rotation: 0,
                        ...(item.transform || {}),
                        ...newTransform,
                      },
                    }
                  : item,
              ),
            isCommit,
          );
        }
      }}
      onReplaceMedia={(newUrl: string, newName?: string) => {
        if (activeVideoId && newUrl) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((item) =>
                item.id === activeVideoId && !isLayerLocked(item.layerId)
                  ? {
                      ...item,
                      url: newUrl,
                      content: newUrl,
                      name: newName || item.name,
                    }
                  : item,
              ),
            true,
          );
        }
      }}
      onUpdateVisibility={(visible: boolean) => {
        if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate((prev) =>
            prev.map((item) =>
              targetIds.has(item.id) && !isLayerLocked(item.layerId)
                ? { ...item, visible: visible, hidden: !visible }
                : item,
            ),
          );
        }
      }}
      onUpdateTiming={(patch: { start?: number; duration?: number }, isCommit: boolean = true) => {
        if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((item) => {
                if (!targetIds.has(item.id) || isLayerLocked(item.layerId)) return item;
                const nextStart =
                  patch.start !== undefined
                    ? Math.max(0, Number(patch.start.toFixed(2)))
                    : item.start;
                const nextDuration =
                  patch.duration !== undefined
                    ? Math.max(0.1, Number(patch.duration.toFixed(2)))
                    : item.duration;
                return {
                  ...item,
                  start: nextStart,
                  duration: nextDuration,
                };
              }),
            isCommit,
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
        } else if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate((prev) =>
            prev.map((i) =>
              targetIds.has(i.id) && !isLayerLocked(i.layerId)
                ? { ...i, isMuted: muted }
                : i,
            ),
          );
        }
      }}
      onUpdateFade={(fadeIn, fadeOut, isCommit: boolean = true) => {
        if (activeCardId) {
          handleCardsUpdate(
            (prev) =>
              prev.map((c) =>
                c.id === activeCardId ? { ...c, fadeIn, fadeOut } : c,
              ),
            isCommit,
          );
        } else if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((i) =>
                targetIds.has(i.id) && !isLayerLocked(i.layerId)
                  ? { ...i, fadeIn, fadeOut }
                  : i,
              ),
            isCommit,
          );
        }
      }}
      onUpdateTrimStart={(trimStart, isCommit: boolean = true) => {
        const clampedTrim = Math.max(0, trimStart);
        if (activeCardId) {
          handleCardsUpdate(
            (prev) =>
              prev.map((c) =>
                c.id === activeCardId ? { ...c, trimStart: clampedTrim } : c,
              ),
            isCommit,
          );
        } else if (targetIds && targetIds.size > 0) {
          handleVideoTrackUpdate(
            (prev) =>
              prev.map((i) =>
                targetIds.has(i.id) && !isLayerLocked(i.layerId)
                  ? {
                      ...i,
                      mediaStartOffset: clampedTrim,
                      trimStart: clampedTrim,
                    }
                  : i,
              ),
            isCommit,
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
