import PreviewPlayer from "@/components/studio/PreviewPlayer";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import { DEFAULT_TRANSFORM } from "../constants";
import type { StudioController } from "../hooks/useStudioController";
import { EmptyProjectOverlay } from "./EmptyProjectOverlay";
import { compileMotionGraphicsDocument } from "@/lib/motion-graphics/compiler";
import {
  diffModifiedFields,
  markAiElementDeleted,
  stampUserModifiedFields,
} from "@/lib/creative-brain/user-edit-protection";
import { canUserRemoveWatermark } from "@/lib/composition/watermark";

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

          if (newTransform?.deleted === true) {
            const tombstonedDoc = markAiElementDeleted(doc, elementId);
            const compiled = compileMotionGraphicsDocument(tombstonedDoc);
            return {
              ...item,
              motionGraphics: {
                ...tombstonedDoc,
                compiledHtml: compiled.fullDocument,
                compiledCss: compiled.css,
                compiledJs: compiled.js,
              },
              metadata: {
                ...(item.metadata || {}),
                userDeletedElementIds: tombstonedDoc.metadata?.userDeletedElementIds,
              },
            };
          }

          const updatedElements = doc.elements.map((el) => {
            if (el.id !== elementId) return el;
            const nextEl = {
              ...el,
              coordinateSpace: 'px' as const,
              x: newTransform.x !== undefined ? Math.round(newTransform.x) : el.x,
              y: newTransform.y !== undefined ? Math.round(newTransform.y) : el.y,
              width: newTransform.width !== undefined ? Math.round(newTransform.width) : el.width,
              height: newTransform.height !== undefined ? Math.round(newTransform.height) : el.height,
              scale: newTransform.scale !== undefined ? newTransform.scale : el.scale,
              rotation: newTransform.rotation !== undefined ? Math.round(newTransform.rotation) : el.rotation,
              ...(newTransform.startTime !== undefined ? { startTime: newTransform.startTime } : {}),
              ...(newTransform.duration !== undefined ? { duration: newTransform.duration } : {}),
            };
            const changedFields = diffModifiedFields(el, nextEl);
            const explicitKeys = Object.keys(newTransform || {}).filter(
              (k) => newTransform[k] !== undefined && k !== 'deleted',
            );
            const fieldsToStamp = Array.from(
              new Set([
                ...changedFields,
                ...explicitKeys,
                ...(el.coordinateSpace !== 'px' ? ['coordinateSpace'] : []),
              ]),
            );
            return fieldsToStamp.length > 0
              ? stampUserModifiedFields(nextEl, fieldsToStamp)
              : nextEl;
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

  const layersMap = new Map((studio.layersState || []).map((l) => [l.id, l]));
  const layersByOrderMap = new Map((studio.layersState || []).map((l) => [l.order, l]));
  const effectivePreviewItems = (videoTrackItems || []).map((item) => {
    const parentLayer =
      (item.layerId ? layersMap.get(item.layerId) : undefined) ||
      (typeof item.layerIndex === 'number' ? layersByOrderMap.get(item.layerIndex) : undefined);
    if (!parentLayer) return item;
    const isParentHidden = parentLayer.isVisible === false;
    const isParentMuted = parentLayer.isMuted === true;
    if (!isParentHidden && !isParentMuted) return item;
    return {
      ...item,
      ...(isParentHidden ? { visible: false, hidden: true } : {}),
      ...(isParentMuted ? { isMuted: true, volume: 0 } : {}),
    };
  });

  return (
    <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden z-10 p-0 bg-[#07090d] border-b border-[#1f242d]">
      <PreviewPlayer
        timelineItems={effectivePreviewItems}
        layers={effectivePreviewItems}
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
              prev.map((item) => {
                if (item.id !== targetId) return item;
                const nextItem = {
                  ...item,
                  transform: { ...(item.transform || {}), ...newTransform },
                };
                const changed = diffModifiedFields(item, nextItem);
                return changed.length > 0
                  ? stampUserModifiedFields(nextItem, changed)
                  : stampUserModifiedFields(nextItem, ['transform']);
              }),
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

      {/* Subtle Live Preview Watermark (matches Export for Free users) */}
      {!canUserRemoveWatermark({
        role: (studio as any).user?.role,
        subscription: studio.subscription,
      }) && (
        <div
          className="pointer-events-none select-none absolute top-4 right-4 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0b0e14]/60 border border-white/15 backdrop-blur-sm opacity-65"
          dir="ltr"
        >
          <span className="w-4 h-4 rounded bg-[#2563eb] flex items-center justify-center text-[9px] text-white font-bold">
            ▶
          </span>
          <span className="text-[11px] font-bold text-white/95 tracking-wide">
            Muejam Studio
          </span>
        </div>
      )}

      {/* Empty Project Overlay */}
      {!hasDismissedEmptyOverlay &&
        videoTrackItems.length === 0 &&
        cards.length === 0 && <EmptyProjectOverlay studio={studio} />}
    </div>
  );
}