"use client";

import { PerformanceProvider } from "@/contexts/PerformanceContext";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import ExportModal from "./ExportModal";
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
        onClose={() => setShowExportModal(false)}
        onExport={confirmExport}
        isExporting={isExporting}
        nativeDimensions={nativeDimensions}
        aspectRatio={
          ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.ratio ||
          "16:9"
        }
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
