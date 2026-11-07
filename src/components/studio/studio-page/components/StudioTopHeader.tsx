import { useCallback } from "react";
import ProjectHeader from "@/components/studio/ProjectHeader";
import type { StudioController } from "../hooks/useStudioController";

interface StudioTopHeaderProps {
  studio: StudioController;
}

/**
 * Top header: project title / global actions + inline preview controls
 * (aspect-ratio picker, timecode, safe-zone, zoom, fullscreen).
 *
 * Zoom state is lifted into StudioController (previewZoomMode) so
 * PreviewArea's renderer reacts to changes from this header.
 */
export function StudioTopHeader({ studio }: StudioTopHeaderProps) {
  const {
    projectTitle,
    setProjectTitle,
    projectDescription,
    setProjectDescription,
    isExporting,
    activePresetId,
    setActivePresetId,
    setIsAssistantOpen,
    isAssistantOpen,
    handleExportClick,
    isGenerating,
    subscription,
    handleManualSave,
    currentTime,
    canvasSettings,
    setCanvasSettings,
    previewZoomMode,
    setPreviewZoomMode,
    previewContainerRef,
  } = studio;

  const handleSafeZoneChange = useCallback(
    (zone: string) => {
      setCanvasSettings((prev: typeof canvasSettings) => ({ ...prev, safeZone: zone }));
    },
    [setCanvasSettings],
  );

  return (
    <div className="h-[60px] bg-[#0A1C29] z-30 shrink-0">
      <ProjectHeader
        // Project props
        projectTitle={projectTitle}
        setProjectTitle={setProjectTitle}
        projectDescription={projectDescription}
        setProjectDescription={setProjectDescription}
        isGenerating={isGenerating}
        isGenerateDisabled={isExporting}
        handleDownloadAll={handleExportClick}
        handleSave={handleManualSave}
        subscription={subscription}
        activePresetId={activePresetId}
        setActivePresetId={setActivePresetId}
        onToggleAssistant={() => setIsAssistantOpen(!isAssistantOpen)}
        onOpenThumbnailStudio={() => studio.setShowThumbnailStudio(true)}
        onSaveAsTemplate={() => studio.setShowSaveTemplateModal(true)}
        onOpenAssetSlots={() => studio.setShowAssetReplacementModal(true)}
        assetSlotsCount={Object.keys(studio.assetSlots || {}).length}
        // Preview control props
        currentTime={currentTime}
        fps={30}
        onPresetChange={setActivePresetId}
        activeSafeZone={canvasSettings?.safeZone ?? "none"}
        onSafeZoneChange={handleSafeZoneChange}
        zoomMode={previewZoomMode}
        onZoomChange={setPreviewZoomMode}
        fullscreenRef={previewContainerRef as React.RefObject<HTMLElement>}
      />
    </div>
  );
}
