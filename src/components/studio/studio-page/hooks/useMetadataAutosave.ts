import { useEffect } from "react";
import { updateProject } from "@/lib/graphql";
import type { StudioState } from "./useStudioState";

/**
 * Debounced auto-save of the project title and description.
 */
export function useMetadataAutosave(state: StudioState) {
  const {
    project,
    projectTitle,
    projectDescription,
    isInitialLoad,
    token,
    projectId,
  } = state;

  // Auto-save for project name and description
  useEffect(() => {
    if (isInitialLoad.current) return;
    if (!token) return;
    if (!project) return; // Guard: Project not loaded
    if (!projectTitle || projectTitle.trim() === "") return; // Guard: Empty title overwrite prevents

    console.log("[AutoSave] Queueing metadata save:", {
      projectTitle,
      projectDescription,
    });

    const handler = setTimeout(() => {
      console.log("[AutoSave] Executing metadata save...", { projectTitle });

      updateProject(projectId, projectTitle, projectDescription, token)
        .then((res) => console.log("[AutoSave] Metadata saved details:", res))
        .catch((err) => {
          console.error("Auto-save for metadata failed:", err);
        });
    }, 2000);
    return () => clearTimeout(handler);
  }, [projectTitle, projectDescription, projectId, project, token]);
}
