import AssistantSidebar from "@/components/studio/AssistantSidebar";
import type { StudioController } from "../hooks/useStudioController";

interface StudioAssistantSidebarProps {
  studio: StudioController;
}

/**
 * Right-hand AI assistant sidebar (overlays the preview only) and its quick actions.
 */
export function StudioAssistantSidebar({
  studio,
}: StudioAssistantSidebarProps) {
  const {
    project,
    videoTrackItems,
    setActiveLeftTool,
    setIsSidebarOpen,
    isAssistantOpen,
    setIsAssistantOpen,
  } = studio;

  return (
    <AssistantSidebar
      project={project}
      videoTrackItems={videoTrackItems}
      isOpen={isAssistantOpen}
      onClose={() => setIsAssistantOpen(false)}
      onActionClick={(actionId) => {
        if (actionId === "ai_audit") {
          setActiveLeftTool("ai_audit");
          setIsSidebarOpen(true);
          if (window.innerWidth < 1024) {
            setIsAssistantOpen(false);
          }
        } else if (actionId === "voice") {
          setActiveLeftTool("voice");
          setIsSidebarOpen(true);
          if (window.innerWidth < 1024) {
            setIsAssistantOpen(false);
          }
        } else {
          setActiveLeftTool(actionId);
          setIsSidebarOpen(true);
          if (window.innerWidth < 1024) {
            setIsAssistantOpen(false);
          }
        }
      }}
    />
  );
}
