import PreviewPlayer from "@/components/studio/PreviewPlayer";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import { DEFAULT_TRANSFORM } from "../constants";
import type { StudioController } from "../hooks/useStudioController";
import { EmptyProjectOverlay } from "./EmptyProjectOverlay";
import { compileMotionGraphicsDocument } from "@/lib/motion-graphics/compiler";

interface PreviewAreaProps {
  studio: StudioController;
}

/**
 * Center preview: the player plus the empty-project overlay.
 */
export function PreviewArea({ studio }: PreviewAreaProps) {
  const {
    cards,
    videoTrackItems,
    activePresetId,
    setActivePresetId,
    setActiveLeftTool,
    canvasSettings,
    hasDismissedEmptyOverlay,
    handleVideoTrackUpdate,
    activeMedia,
    isPlaying,
    currentTime,
    timelineRef,
    playbackRate,
    globalFilter,
    setSelectedItemIds,
    activeVideoId,
    handleUpdateVolume,
    handleTextUpdate,
    handleMediaMetaUpdate,
    activeTextItems,
    previewZoomMode,
    setPreviewZoomMode,
    previewContainerRef,
    selectedMotionElementId,
    setSelectedMotionElementId,
  } = studio;

  const handleUpdateMotionElement = (layerId: string, elementId: string, newTransform: any, isCommit = true) => {
    handleVideoTrackUpdate(
      (prev) =>
        prev.map((item) => {
          if (item.id !== layerId || !item.motionGraphics) return item;
          const doc = item.motionGraphics;
          const updatedElements = doc.elements.map((el) => {
            if (el.id !== elementId) return el;
            return {
              ...el,
              coordinateSpace: 'px' as const,
              x: newTransform.x !== undefined ? Math.round(newTransform.x) : el.x,
              y: newTransform.y !== undefined ? Math.round(newTransform.y) : el.y,
              width: newTransform.width !== undefined ? Math.round(newTransform.width) : el.width,
              height: newTransform.height !== undefined ? Math.round(newTransform.height) : el.height,
              scale: newTransform.scale !== undefined ? newTransform.scale : el.scale,
              rotation: newTransform.rotation !== undefined ? Math.round(newTransform.rotation) : el.rotation,
            };
          });
          const updatedDoc = { ...doc, elements: updatedElements };
          const compiled = compileMotionGraphicsDocument(updatedDoc);
          return {
            ...item,
            motionGraphics: {
              ...updatedDoc,
              compiledHtml: compiled.fullDocument,
              compiledCss: compiled.css,
              compiledJs: compiled.js,
            },
          };
        }),
      isCommit
    );
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden z-10 p-4">
      <PreviewPlayer
        timelineItems={videoTrackItems}
        layers={videoTrackItems}
        globalFilter={globalFilter}
        activeId={activeVideoId}
        activeMedia={activeMedia}
        isPlaying={isPlaying}
        currentTime={currentTime}
        playbackRate={playbackRate}
        isBuffering={studio.isBuffering}
        onBufferingChange={studio.setIsBuffering}
        onPlayPause={() => timelineRef.current?.togglePlayPause()}
        onSeek={(t: number) => timelineRef.current?.seek(t)}
        onVolumeChange={handleUpdateVolume}
        activeTextItems={activeTextItems}
        onTextUpdate={handleTextUpdate}
        canvasSettings={canvasSettings}
        activePresetId={activePresetId}
        onPresetChange={setActivePresetId}
        aspectRatio={
          (
            ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) ||
            ASPECT_RATIO_PRESETS[0]
          ).ratio
        }
        activeTransform={
          activeVideoId
            ? videoTrackItems.find((i) => i.id === activeVideoId)?.transform ||
              DEFAULT_TRANSFORM
            : activeMedia?.id
              ? videoTrackItems.find((i) => i.id === activeMedia.id)
                  ?.transform || DEFAULT_TRANSFORM
              : DEFAULT_TRANSFORM
        }
        onEditItem={(id: string | null, type?: "text" | "media") => {
          if (id) {
            setSelectedItemIds([id]);
            setActiveLeftTool("properties"); // Auto-switch to properties
          } else {
            setSelectedItemIds([]);
            setSelectedMotionElementId(null);
          }
          if (type === "text")
            window.dispatchEvent(new Event("studio:focus-text"));
        }}
        onTransformUpdate={(newTransform: any) => {
          const targetId = activeVideoId || activeMedia?.id;
          if (targetId) {
            handleVideoTrackUpdate((prev) =>
              prev.map((item) =>
                item.id === targetId
                  ? {
                      ...item,
                      transform: { ...(item.transform || {}), ...newTransform },
                    }
                  : item,
              ),
            );
          }
        }}
        onMediaMetaUpdate={handleMediaMetaUpdate}
        zoomMode={previewZoomMode}
        onZoomChange={setPreviewZoomMode}
        onContainerRef={(el) => {
          previewContainerRef.current = el;
        }}
        selectedMotionElementId={selectedMotionElementId}
        onSelectMotionElement={setSelectedMotionElementId}
        onUpdateMotionElement={handleUpdateMotionElement}
      />

      {/* Empty Project Overlay */}
      {!hasDismissedEmptyOverlay &&
        videoTrackItems.length === 0 &&
        cards.length === 0 && <EmptyProjectOverlay studio={studio} />}
    </div>
  );
}