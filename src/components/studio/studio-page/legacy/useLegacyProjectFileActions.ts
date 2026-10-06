import { useCallback } from "react";
import toast from "react-hot-toast";
import posthog from "posthog-js";
import { downloadBlob } from "../utils/downloadBlob";
import type { StudioState } from "../hooks/useStudioState";
import type { Persistence } from "../hooks/usePersistence";

/**
 * LEGACY — kept on purpose, not wired into the page.
 * These members existed in the original StudioPageClient but nothing referenced them.
 * They are preserved (unchanged) for future use; delete this file once you are sure they are not needed.
 */
export function useLegacyProjectFileActions(
  state: StudioState,
  persistence: Persistence,
) {
  const {
    project,
    projectTitle,
    setProjectTitle,
    setProjectDescription,
    cards,
    setCards,
    videoTrackItems,
    setVideoTrackItems,
    activePresetId,
    setActivePresetId,
    setManualLayerCount,
    layersState,
    setLayersState,
  } = state;
  const { saveVoiceBlocks, saveTimeline } = persistence;

  // --- Import/Export Project File ---
  const handleExportProject = useCallback(async () => {
    const toastId = toast.loading(
      "Packing project file (this might take a while)...",
    );
    try {
      const { createMuejamFile } = await import("@/lib/project-file");
      const blob = await createMuejamFile(
        projectTitle,
        cards,
        videoTrackItems,
        activePresetId,
        layersState,
      );

      // Download
      downloadBlob(
        blob,
        `${projectTitle.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.muejam`,
      );

      posthog.capture("project_file_exported", {
        project_title: projectTitle,
        project_id: project?.id,
      });
      toast.success("Project exported successfully!", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("Failed to export project", { id: toastId });
    }
  }, [
    projectTitle,
    cards,
    videoTrackItems,
    activePresetId,
    layersState,
    project,
  ]);

  const handleImportProject = useCallback(
    async (file: File) => {
      const toastId = toast.loading("Importing project & unpacking assets...");
      try {
        const { parseMuejamFile } = await import("@/lib/project-file");
        const projectData = await parseMuejamFile(file);

        // Restore State
        setProjectTitle(projectData.metadata.title);
        setProjectDescription(projectData.metadata.description);
        if (projectData.settings?.activePresetId) {
          setActivePresetId(projectData.settings.activePresetId);
        }

        // IMPORTANT: cards need to be mapped to be compatible if needed, assuming direct match for now
        // But checking types is safer.
        setCards(projectData.content.voiceBlocks);
        setVideoTrackItems(projectData.content.timelineItems);

        if (projectData.content.layersState) {
          setLayersState(projectData.content.layersState);
          setManualLayerCount(projectData.content.layersState.length);
        }

        // Auto-Save imported state
        await Promise.all([
          saveVoiceBlocks(projectData.content.voiceBlocks),
          saveTimeline(projectData.content.timelineItems),
        ]);

        posthog.capture("project_file_imported", {
          project_title: projectData.metadata.title,
        });
        toast.success("Project imported successfully!", { id: toastId });
      } catch (e) {
        console.error(e);
        toast.error("Failed to import project", { id: toastId });
      }
    },
    [saveVoiceBlocks, saveTimeline],
  );

  return {
    handleExportProject,
    handleImportProject,
  };
}
