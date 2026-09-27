import ProjectHeader from "@/components/studio/ProjectHeader";
import type { StudioController } from "../hooks/useStudioController";

interface StudioTopHeaderProps {
  studio: StudioController;
}

/**
 * Top header with the project title/description and global actions.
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
  } = studio;

  return (
    <div className="h-[60px] bg-[#0A1C29] z-30 shrink-0">
      <ProjectHeader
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
        isAssistantOpen={isAssistantOpen}
      />
    </div>
  );
}
