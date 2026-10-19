import DynamicPanel from "@/components/studio/DynamicPanel";
import type { StudioController } from "../hooks/useStudioController";

interface DynamicToolPanelProps {
  studio: StudioController;
  isFullHeight: boolean;
}

/**
 * Renders the DynamicPanel for the currently active tool (voice, text, media, filters, ...).
 */
export function DynamicToolPanel({
  studio,
  isFullHeight,
}: DynamicToolPanelProps) {
  const {
    project,
    voices,
    videoTrackItems,
    setVideoTrackItems,
    currentDynamicToolName,
    setActiveCardId,
    setGlobalFilter,
    globalFilter,
    activeCard,
    handleCreateAndGenerateVoice,
    handleUpdateBlock,
    handleDeleteBlock,
    handleAddGhostBlock,
    handleAssetsUpdated,
    handleAddText,
    handleAddVoice,
    handleAddAudio,
    handleAddAsset,
    handleAddTranscriptVideo,
    handleAddSubtitles,
    handleInsertAIStockClip,
    handleRemoveAIClip,
  } = studio;

  return (
    <div
      className={
        isFullHeight
          ? "flex-1 min-h-0 h-full flex flex-col overflow-hidden"
          : "p-0"
      }
    >
      <DynamicPanel
        voices={voices}
        activeTool={currentDynamicToolName}
        onGenerateVoice={handleCreateAndGenerateVoice}
        activeBlock={activeCard}
        onUpdateBlock={handleUpdateBlock}
        onDeleteBlock={handleDeleteBlock}
        onClearSelection={() => setActiveCardId(null)}
        onAddGhostBlock={handleAddGhostBlock}
        project={project}
        onAssetsUpdated={handleAssetsUpdated}
        onAddText={handleAddText}
        onAddImage={handleAddAsset}
        onUpdateGlobalFilter={setGlobalFilter}
        activeGlobalFilter={globalFilter}
        onAddVideo={handleAddTranscriptVideo}
        onAddSubtitles={handleAddSubtitles}
        onAddVoice={handleAddVoice}
        onAddAudio={handleAddAudio}
        videoTrackItems={videoTrackItems}
        onVideoTrackUpdate={setVideoTrackItems}
        onInsertAIStockClip={handleInsertAIStockClip}
        onRemoveAIClip={handleRemoveAIClip}
        onApplyCaptionDesignPlan={studio.handleApplyCaptionDesignPlan}
        selectedItem={studio.selectedItem}
        onUpdateText={studio.handleUpdateText}
        onSeek={(time: number) => {
          studio.timelineRef.current?.seek(time);
          studio.setCurrentTime(time);
        }}
        onSelectItem={(id: string) => studio.setSelectedItemIds([id])}
        onOpenThumbnailStudio={() => studio.setShowThumbnailStudio(true)}
        studio={studio}
      />
    </div>
  );
}
