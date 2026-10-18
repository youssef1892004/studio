"use client";

import { PerformanceProvider } from "@/contexts/PerformanceContext";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import ExportModal from "./ExportModal";
import { ThumbnailStudioModal } from "./thumbnail-studio/ThumbnailStudioModal";
import { StudioLayout } from "./studio-page/components/StudioLayout";
import { StudioLoadingOverlay } from "./studio-page/components/StudioLoadingOverlay";
import { useStudioController } from "./studio-page/hooks/useStudioController";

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
