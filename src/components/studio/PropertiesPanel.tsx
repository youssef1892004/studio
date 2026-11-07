import React, { useEffect } from "react";
import { AnimationControls } from "./properties-panel/AnimationControls";
import { AudioControls } from "./properties-panel/AudioControls";
import { CanvasPropertiesView } from "./properties-panel/CanvasPropertiesView";
import { MediaControls } from "./properties-panel/MediaControls";
import { PropertiesHeader } from "./properties-panel/PropertiesHeader";
import { TextControls } from "./properties-panel/TextControls";
import { MotionGraphicsInspector } from "./motion-graphics/MotionGraphicsInspector";
import { RemotionInspector } from "./remotion/RemotionInspector";
import type { PropertiesPanelProps } from "./properties-panel/types";

const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  selectedItem,
  currentGlobalSpeed,
  onUpdateMotionGraphics,
  onUpdateVolume,
  onUpdateSpeed,
  onDelete,
  onUpdateText,
  onUpdateTransform,
  onUpdateVisibility,
  onUpdateAnimation,
  onUpdateAdjustments,
  onUpdateCrop,
  onUpdateMute,
  onUpdateFade,
  onUpdateTrimStart,
  onApplyStyleToAllText,
  onAnalyzeVideo,
  onApplyAutoCut,
  onDetachAudio,
  onSplitAtPlayhead,
  onAutoRemoveSilence,
  canvasSettings,
  onUpdateCanvasSettings,
  activePresetId = "tiktok",
  onUpdatePreset,
  projectId,
  projectAssets,
  contextItems,
  onApplyCaptionDesignPlan,
  selectedMotionElementId,
  onSelectMotionElementId,
  currentTime = 0,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onApplyMotionScene,
}) => {
  const [openSections, setOpenSections] = React.useState<string[]>([
    "composition",
    "background",
    "safeZones",
    "padding",
    "transform",
    "content",
    "typography",
    "crop",
    "style",
    "timing",
    "audio",
    "animation",
    "ai_tools",
  ]);

  const toggleSection = (section: string) => {
    setOpenSections((prev) =>
      prev.includes(section)
        ? prev.filter((s) => s !== section)
        : [...prev, section],
    );
  };

  useEffect(() => {
    if (selectedItem?.type === "text" || selectedItem?.type === "subtitle") {
      setOpenSections((prev) => Array.from(new Set([...prev, "typography", "content", "transform", "style"])));
    }
  }, [selectedItem?.id, selectedItem?.type]);

  if (!selectedItem) {
    return (
      <CanvasPropertiesView
        canvasSettings={canvasSettings}
        onUpdateCanvasSettings={onUpdateCanvasSettings}
        activePresetId={activePresetId}
        onUpdatePreset={onUpdatePreset}
        openSections={openSections}
        toggleSection={toggleSection}
      />
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#03131F] border-l border-white/10 select-none text-white overflow-hidden shadow-2xl">
      <PropertiesHeader
        selectedItem={selectedItem}
        onDelete={onDelete}
        onUpdateVisibility={onUpdateVisibility}
      />

      <div className="flex-1 overflow-y-auto px-4 py-2 space-y-3 custom-scrollbar">
        {/* 1. TEXT CONTROLS */}
        {(selectedItem.type === "text" || selectedItem.type === "subtitle") && (
          <TextControls
            selectedItem={selectedItem}
            onUpdateText={onUpdateText}
            onApplyStyleToAllText={onApplyStyleToAllText}
            openSections={openSections}
            toggleSection={toggleSection}
            projectId={projectId}
            contextItems={contextItems}
            onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
          />
        )}

        {/* 1b. MOTION GRAPHICS INSPECTOR */}
        {selectedItem.motionGraphics && (
          <MotionGraphicsInspector
            item={selectedItem as any}
            currentTime={currentTime}
            selectedElementId={selectedMotionElementId || undefined}
            onSelectElementId={onSelectMotionElementId}
            projectId={projectId}
            projectAssets={projectAssets}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            onApplyMotionScene={onApplyMotionScene}
            onUpdateItem={(updated, isCommit = true) => {
              if (onUpdateMotionGraphics) {
                onUpdateMotionGraphics(updated, isCommit);
              }
              if (onUpdateTransform && updated.transform) {
                onUpdateTransform(updated.transform as any);
              }
            }}
          />
        )}

        {/* 1c. REMOTION INSPECTOR (Phase 7A PoC) */}
        {(selectedItem as any).remotionScene && (
          <RemotionInspector
            item={selectedItem as any}
            projectId={projectId}
            onUpdateItem={(updated) => {
              if (onUpdateTransform && updated.transform) {
                onUpdateTransform(updated.transform as any);
              }
              if (onUpdateAnimation) {
                // Notifies editor of item state update
              }
            }}
          />
        )}

        {/* 2. MEDIA CONTROLS (Video, Image, Scene) */}
        {!selectedItem.motionGraphics &&
          !(selectedItem as any).remotionScene &&
          (selectedItem.type === "video" ||
            selectedItem.type === "image" ||
            selectedItem.type === "scene") && (
          <MediaControls
            selectedItem={selectedItem}
            onUpdateTransform={onUpdateTransform}
            onUpdateCrop={onUpdateCrop}
            onUpdateAdjustments={onUpdateAdjustments}
            onUpdateAnimation={onUpdateAnimation}
            openSections={openSections}
            toggleSection={toggleSection}
            projectId={projectId}
          />
        )}

        {/* 3. AUDIO CONTROLS */}
        {(selectedItem.type === "voice" ||
          selectedItem.type === "video" ||
          selectedItem.type === "scene" ||
          selectedItem.type === "music") && (
          <AudioControls
            selectedItem={selectedItem}
            currentGlobalSpeed={currentGlobalSpeed}
            onUpdateVolume={onUpdateVolume}
            onUpdateSpeed={onUpdateSpeed}
            onUpdateMute={onUpdateMute}
            onUpdateFade={onUpdateFade}
            onUpdateTrimStart={onUpdateTrimStart}
            onDetachAudio={onDetachAudio}
            openSections={openSections}
            toggleSection={toggleSection}
          />
        )}

        {/* 4. ANIMATION CONTROLS (Non-motionGraphics items) */}
        {!selectedItem.motionGraphics &&
          !(selectedItem as any).remotionScene &&
          (selectedItem.type === "video" ||
            selectedItem.type === "image" ||
            selectedItem.type === "text" ||
            selectedItem.type === "subtitle") && (
          <AnimationControls
            selectedItem={selectedItem}
            onUpdateAnimation={onUpdateAnimation}
            openSections={openSections}
            toggleSection={toggleSection}
          />
        )}
      </div>
    </div>
  );
};

export default PropertiesPanel;
