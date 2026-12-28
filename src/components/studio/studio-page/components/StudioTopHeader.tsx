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
    handleExportClick,
    isGenerating,
    subscription,
    handleManualSave,
    saveStatus,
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
    <header className="h-[52px] bg-[#0b0e14] border-b border-[#1f242d] z-40 shrink-0 select-none">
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
        saveStatus={saveStatus}
        subscription={subscription}
        activePresetId={activePresetId}
        setActivePresetId={setActivePresetId}
        onOpenThumbnailStudio={() => studio.setShowThumbnailStudio(true)}
        onSaveAsTemplate={() => studio.setShowSaveTemplateModal(true)}
        onOpenAssetSlots={() => studio.setShowAssetReplacementModal(true)}
        assetSlotsCount={Object.keys(studio.assetSlots || {}).length}
        aiGenerationCenter={studio.aiGenerationCenter}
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
    </header>
  );
}
