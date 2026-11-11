import StudioSidebar from "@/components/studio/Sidebar";
import type { StudioController } from "../hooks/useStudioController";

interface StudioNavSidebarProps {
  studio: StudioController;
}

/**
 * Full-height left navigation rail (tool selection, undo/redo, export, save).
 */
export function StudioNavSidebar({ studio }: StudioNavSidebarProps) {
  const {
    activeLeftTool,
    setActiveLeftTool,
    isSidebarOpen,
    setIsSidebarOpen,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    handleExportClick,
    router,
    handleManualSave,
  } = studio;

  return (
    <div className="flex-shrink-0  z-40 ">
      <StudioSidebar
        activeItem={activeLeftTool}
        onItemClick={(id) => {
          if (activeLeftTool === id && isSidebarOpen) {
            setIsSidebarOpen(false);
          } else {
            setActiveLeftTool(id as any);
            setIsSidebarOpen(true);
          }
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        onExportVideo={handleExportClick}
        onBack={() => router.push("/projects")}
        onSave={handleManualSave}
        hasActiveAiJob={Boolean(studio.aiGenerationCenter?.activeJobCount && studio.aiGenerationCenter.activeJobCount > 0)}
      />
    </div>
  );
}
