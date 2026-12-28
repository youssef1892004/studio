import StudioToolbar from "@/components/studio/StudioToolbar";
import Timeline from "@/components/Timeline";
import type { StudioController } from "../hooks/useStudioController";

interface TimelineAreaProps {
  studio: StudioController;
}

/**
 * Bottom timeline section: resize handle, toolbar and the timeline itself.
 */
export function TimelineArea({ studio }: TimelineAreaProps) {
  const {
    cards,
    videoTrackItems,
    setActiveLeftTool,
    timelineHeight,
    setIsResizingTimeline,
    zoomLevel,
    setZoomLevel,
    manualLayerCount,
    masterVolume,
    setMasterVolume,
    layersState,
    isCreatorMode,
    setIsCreatorMode,
    creatorPlatform,
    setCreatorPlatform,
    handleZoomIn,
    handleZoomOut,
    handleAddLayer,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    handleVideoTrackUpdate,
    handleCardsUpdate,
    isGenerating,
    setSubTool,
    activeCardId,
    activeTool,
    setActiveTool,
    addNewBlock,
    setActiveMedia,
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    timelineRef,
    setPlaybackRate,
    selectedItemIds,
    setSelectedItemIds,
    handleVideoClick,
    handleBlockClick,
    handleTrackVolumeChange,
    handleDeleteSelection,
    handleRequestAddLayer,
    handleRequestAddAudioLayer,
    handleLayerUpdate,
    handleLayerReorder,
    handleDeleteLayer,
    handleClearLayer,
    handleDuplicateLayer,
    handleSplit,
    handleSplitAtPlayhead,
    canSplitAtPlayhead,
  } = studio;

  return (
    <div className="flex-shrink-0 border-t border-studio-border z-30 w-full relative flex flex-col">
      {/* Timeline Resize Handle */}
      <div
        className="absolute -top-1.5 left-0 w-full h-3 cursor-ns-resize z-50 group flex items-center justify-center"
        onMouseDown={(e) => {
          e.preventDefault();
          setIsResizingTimeline(true);
        }}
      >
        <div className="w-16 h-1 rounded-full bg-transparent group-hover:bg-primary/50 transition-colors" />
      </div>

      <StudioToolbar
        isPlaying={isPlaying}
        onPlayPause={() => timelineRef.current?.togglePlayPause()}
        onSeekStart={() => timelineRef.current?.seek(0)}
        zoomLevel={zoomLevel}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomChange={setZoomLevel}
        onFitToTimeline={() => {
          const itemEnd = videoTrackItems.reduce(
            (m, it) => Math.max(m, (it.start || 0) + (it.duration || 0)),
            0
          );
          const duration = Math.max(studio.projectDuration || 0, itemEnd, 5);
          const measuredViewport =
            timelineRef.current?.getViewportWidth?.() ||
            Math.max(window.innerWidth - (studio.leftPanelWidth || 320) - 240, 360);
          const availableWidth = Math.max(measuredViewport - 24, 320);
          const optimalZoom = Math.floor(availableWidth / (duration + 1));
          setZoomLevel(Math.min(200, Math.max(10, optimalZoom)));
          timelineRef.current?.scrollToStart?.();
        }}
        activeTool={activeTool}
        onToolChange={setActiveTool}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        onDelete={handleDeleteSelection}
        onSplit={handleSplitAtPlayhead}
        canSplit={canSplitAtPlayhead}
        onAddLayer={() => {
          if (handleRequestAddLayer) handleRequestAddLayer('visual');
          else handleAddLayer();
        }}
        currentTime={currentTime}
        totalDuration={studio.projectDuration}
        isCreatorMode={isCreatorMode}
        onToggleCreatorMode={() => setIsCreatorMode(!isCreatorMode)}
        creatorPlatform={creatorPlatform}
        onPlatformChange={setCreatorPlatform}
      />

      <div style={{ height: `${timelineHeight}px` }} className="min-h-[150px]">
        <Timeline
          ref={timelineRef}
          cards={cards}
          onCardsUpdate={(updater: any) => handleCardsUpdate(updater, true)}
          isBlocksProcessing={isGenerating}
          onBlockClick={(id) => {
            handleBlockClick(id);
            setActiveLeftTool("voice");
          }}
          onAddBlock={addNewBlock}
          videoTrackItems={videoTrackItems}
          onVideoTrackUpdate={handleVideoTrackUpdate}
          activeBlockId={activeCardId}
          onActiveMediaChange={setActiveMedia}
          onTimeUpdate={setCurrentTime}
          onIsPlayingChange={setIsPlaying}
          isBuffering={studio.isBuffering}
          selectedItemIds={selectedItemIds}
          onMultiSelect={setSelectedItemIds}
          onVideoClick={(id) => {
            handleVideoClick(id);
            setActiveLeftTool("properties");
          }}
          onPlaybackRateChange={setPlaybackRate}
          activeTool={activeTool as "select" | "razor"}
          onSplit={handleSplit}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onToolChange={setActiveTool as any}
          onDelete={handleDeleteSelection}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          zoomLevel={zoomLevel}
          manualLayerCount={manualLayerCount}
          layers={layersState}
          onLayersChange={studio.handleLayersStateChange}
          onLayerUpdate={handleLayerUpdate}
          onRequestAddLayer={handleRequestAddLayer}
          onRequestAddAudioLayer={handleRequestAddAudioLayer}
          onLayerReorder={handleLayerReorder}
          onDeleteLayer={handleDeleteLayer}
          isCreatorMode={isCreatorMode}
          creatorPlatform={creatorPlatform}
          onClearLayer={handleClearLayer}
          onDuplicateLayer={handleDuplicateLayer}
          onItemAdded={(id) => {
            setSelectedItemIds([id]);
            setActiveLeftTool("properties");
          }}
          masterVolume={masterVolume}
          onVolumeChange={setMasterVolume}
          onTrackVolumeChange={handleTrackVolumeChange}
        />
      </div>
    </div>
  );
}
