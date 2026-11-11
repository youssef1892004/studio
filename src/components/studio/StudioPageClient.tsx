"use client";

import { PerformanceProvider } from "@/contexts/PerformanceContext";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import ExportModal from "./ExportModal";
import { ThumbnailStudioModal } from "./thumbnail-studio/ThumbnailStudioModal";
import SaveAsTemplateModal from "./templates/SaveAsTemplateModal";
import AssetReplacementModal from "./templates/AssetReplacementModal";
import AIGenerationCenterModal from "./ai-generation-center/AIGenerationCenterModal";
import { StudioLayout } from "./studio-page/components/StudioLayout";
import { StudioLoadingOverlay } from "./studio-page/components/StudioLoadingOverlay";
import { useStudioController } from "./studio-page/hooks/useStudioController";
import toast from "react-hot-toast";

/**
 * Studio editor page (client side).
 *
 * All logic lives in `studio-page/hooks` (composed by `useStudioController`),
 * all markup in `studio-page/components`. This file only glues the two together.
 */
export default function StudioPageClient() {
  const studio = useStudioController();
  const {
    user,
    showExportModal,
    setShowExportModal,
    confirmExport,
    isExporting,
    nativeDimensions,
    activePresetId,
    isCriticalLoading,
    loadingProgress,
    loadingMessage,
    project,
  } = studio;

  if (!user) {
    return null;
  }

  return (
    <PerformanceProvider>
      <ExportModal
        isOpen={showExportModal}
        onClose={() => {
          if (!studio.isExporting) {
            setShowExportModal(false);
            studio.resetExportState();
          }
        }}
        onExport={confirmExport}
        isExporting={isExporting}
        exportStage={studio.exportStage}
        exportProgress={studio.exportProgress}
        exportStageMessage={studio.exportStageMessage}
        exportError={studio.exportError}
        completedBlob={studio.completedBlob}
        completedFileName={studio.completedFileName}
        elapsedSeconds={studio.elapsedSeconds}
        estimatedRemainingSeconds={studio.estimatedRemainingSeconds}
        onResetState={studio.resetExportState}
        nativeDimensions={nativeDimensions}
        aspectRatio={
          ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.ratio ||
          "16:9"
        }
        durationSeconds={studio.projectDuration}
        projectName={studio.projectTitle || studio.project?.name || studio.project?.title || "مشروع بدون عنوان"}
        projectId={studio.project?.id}
        primaryMediaUrl={studio.primaryMediaUrl}
        onOpenThumbnailStudio={() => studio.setShowThumbnailStudio(true)}
      />
      <ThumbnailStudioModal
        isOpen={studio.showThumbnailStudio}
        onClose={() => studio.setShowThumbnailStudio(false)}
        project={studio.project}
        videoTrackItems={studio.videoTrackItems}
        onThumbnailExported={(assetUrl) => {
          if (studio.handleAssetsUpdated && studio.project) {
            studio.handleAssetsUpdated([
              ...(studio.project.assets || []),
              { url: assetUrl, type: "image", name: "YouTube Thumbnail" },
            ]);
          }
        }}
      />
      <SaveAsTemplateModal
        isOpen={studio.showSaveTemplateModal}
        onClose={() => studio.setShowSaveTemplateModal(false)}
        projectId={studio.project?.id}
        projectTitle={studio.projectTitle || studio.project?.name || ''}
        projectDescription={studio.projectDescription || studio.project?.description || ''}
        activePresetId={studio.activePresetId}
        items={studio.videoTrackItems}
        layersState={studio.layersState}
        manualLayerCount={studio.manualLayerCount}
        scenes={studio.scenes}
        assetSlots={studio.assetSlots}
        styleTokens={studio.styleTokens}
        aiMetadata={studio.aiMetadata}
        cards={studio.cards}
        token={studio.token || undefined}
        onTemplateSaved={(tpl) => {
          toast.success(`تم حفظ القالب "${tpl.name}" بنجاح!`);
        }}
      />
      <AssetReplacementModal
        isOpen={studio.showAssetReplacementModal}
        onClose={() => studio.setShowAssetReplacementModal(false)}
        projectId={studio.project?.id}
        items={studio.videoTrackItems}
        slots={studio.assetSlots}
        onItemsUpdated={(newItems) => {
          studio.handleVideoTrackUpdate(newItems);
        }}
        onSlotsUpdated={(newSlots) => {
          studio.handleAssetSlotsUpdate(newSlots);
        }}
      />
      {studio.aiGenerationCenter && (
        <AIGenerationCenterModal
          controller={studio.aiGenerationCenter}
          studio={studio}
        />
      )}
      {isCriticalLoading && (
        <StudioLoadingOverlay
          loadingProgress={loadingProgress}
          loadingMessage={loadingMessage}
        />
      )}

      {project && <StudioLayout studio={studio} />}
    </PerformanceProvider>
  );
}
