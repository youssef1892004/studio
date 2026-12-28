import { useCallback } from "react";
import {
  diffModifiedFields,
  stampUserModifiedFields,
} from "@/lib/creative-brain/user-edit-protection";
import type { StudioState } from "./useStudioState";

/**
 * Editing of the selected text clip: content, style, animation and "apply style to all text".
 */
export function useTextClipActions(
  state: StudioState,
  history?: { recordHistory: (cards?: any, video?: any) => void },
  persistence?: { saveTimeline: (itemsToSave: any[], opts?: { force?: boolean; keepalive?: boolean }) => Promise<void> },
) {
  const { setVideoTrackItems, setSelectedItemIds, selectedItemIds, activeVideoId, layersState, projectId } = state;

  const isItemLayerLocked = useCallback(
    (layerId?: string) => {
      if (!layerId) return false;
      const layer = layersState.find((l) => l.id === layerId);
      return Boolean(layer?.isLocked);
    },
    [layersState],
  );

  const handleTextUpdate = useCallback((id: string, newStyle: any) => {
    setVideoTrackItems((prev) => {
      const next = prev.map((item) => {
        if (item.id !== id || isItemLayerLocked(item.layerId)) return item;
        const nextItem = { ...item, textStyle: newStyle };
        const changed = diffModifiedFields(item, nextItem);
        return stampUserModifiedFields(
          nextItem,
          changed.length > 0 ? changed : ["textStyle"],
        );
      });
      history?.recordHistory(undefined, next);
      persistence?.saveTimeline(next, { force: true }).catch((err) => {
        console.error("[Persistence] Error auto-saving text update:", err);
      });
      return next;
    });
    setSelectedItemIds([id]);
  }, [history, isItemLayerLocked, persistence, setSelectedItemIds, setVideoTrackItems]);

  const handleUpdateText = useCallback(
    (content: string, style: any, isCommit: boolean = true) => {
      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId
            ? new Set([activeVideoId])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      setVideoTrackItems((prev) => {
        const isMulti = targetIds.size > 1;
        const next = prev.map((item) => {
          if (!targetIds.has(item.id)) return item;
          if (item.type !== "text" && item.type !== "subtitle") return item;
          if (isItemLayerLocked(item.layerId)) return item;
          const nextItem = {
            ...item,
            content: isMulti && item.id !== activeVideoId ? item.content : content,
            textStyle: { ...(item.textStyle || {}), ...style },
          };
          const changed = diffModifiedFields(item, nextItem);
          return changed.length > 0
            ? stampUserModifiedFields(nextItem, changed)
            : nextItem;
        });
        if (isCommit) {
          history?.recordHistory(undefined, next);
          persistence?.saveTimeline(next, { force: true }).catch((err) => {
            console.error("[Persistence] Error auto-saving text update:", err);
          });
        }
        return next;
      });
    },
    [activeVideoId, selectedItemIds, isItemLayerLocked, history, persistence, setVideoTrackItems],
  );

  const handleApplyStyleToAllText = useCallback(() => {
    if (!activeVideoId) return;
    setVideoTrackItems((prev) => {
      const activeItem = prev.find(
        (item) => item.id === activeVideoId && (item.type === "text" || item.type === "subtitle"),
      );
      if (!activeItem || !activeItem.textStyle) return prev;

      const next = prev.map((item) => {
        if (item.type === "text" || item.type === "subtitle") {
          const nextItem = {
            ...item,
            textStyle: {
              ...item.textStyle,
              ...activeItem.textStyle,
            },
          };
          const changed = diffModifiedFields(item, nextItem);
          return stampUserModifiedFields(
            nextItem,
            changed.length > 0 ? changed : ["textStyle"],
          );
        }
        return item;
      });
      history?.recordHistory(undefined, next);
      persistence?.saveTimeline(next, { force: true }).catch((err) => {
        console.error("[Persistence] Error auto-saving bulk text style:", err);
      });
      return next;
    });
  }, [activeVideoId, history, persistence, setVideoTrackItems]);

  const handleUpdateAnimation = useCallback(
    (newAnimation: any, isCommit: boolean = true) => {
      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId
            ? new Set([activeVideoId])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      setVideoTrackItems((prev) => {
        const next = prev.map((item) => {
          if (!targetIds.has(item.id)) return item;
          if (isItemLayerLocked(item.layerId)) return item;
          const nextItem = {
            ...item,
            animation: newAnimation,
          };
          const changed = diffModifiedFields(item, nextItem);
          return stampUserModifiedFields(
            nextItem,
            changed.length > 0 ? changed : ["animation"],
          );
        });
        if (isCommit) {
          history?.recordHistory(undefined, next);
          persistence?.saveTimeline(next, { force: true }).catch((err) => {
            console.error("[Persistence] Error auto-saving animation update:", err);
          });
        }
        return next;
      });
    },
    [activeVideoId, selectedItemIds, isItemLayerLocked, history, persistence, setVideoTrackItems],
  );

  const handleApplyCaptionDesignPlan = useCallback(
    (plan: any, selectedIds?: string[]) => {
      setVideoTrackItems((prev) => {
        const designMap = new Map<string, any>();
        for (const d of plan.captionDesigns || []) {
          designMap.set(d.captionId, d);
        }

        const targetIdSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
        let appliedCount = 0;

        const next = prev.map((item) => {
          if (item.type !== 'text' && item.type !== 'subtitle') return item;
          if (targetIdSet && !targetIdSet.has(item.id)) return item;

          const designProposal = designMap.get(item.id) || (plan.captionDesigns || []).find((d: any) => 
            Math.abs((Number(d.start) || 0) - (Number(item.start) || 0)) < 0.2
          );
          if (!designProposal) return item;

          // Merge text style
          const existingStyle = item.textStyle || {};
          const newStyleSpec = designProposal.design?.textStyle || {};

          const mergedTextStyle = {
            ...existingStyle,
            fontFamily: newStyleSpec.fontFamily || existingStyle.fontFamily,
            fontSize: newStyleSpec.fontSize || existingStyle.fontSize,
            fontWeight: newStyleSpec.fontWeight || existingStyle.fontWeight,
            color: newStyleSpec.color || existingStyle.color,
            backgroundColor: newStyleSpec.backgroundColor ?? existingStyle.backgroundColor,
            backgroundOpacity: newStyleSpec.backgroundOpacity ?? existingStyle.backgroundOpacity,
            textAlign: newStyleSpec.textAlign || existingStyle.textAlign || 'center',
            letterSpacing: newStyleSpec.letterSpacing ?? existingStyle.letterSpacing,
            lineHeight: newStyleSpec.lineHeight ?? existingStyle.lineHeight,
            textShadow: newStyleSpec.textShadow || existingStyle.textShadow,
            textStroke: newStyleSpec.textStroke || existingStyle.textStroke,
            emphasis: newStyleSpec.emphasis || existingStyle.emphasis,
            captionTemplate: newStyleSpec.captionTemplate ?? existingStyle.captionTemplate,
            templateConfig: newStyleSpec.templateConfig ?? existingStyle.templateConfig,
            borderRadius: newStyleSpec.borderRadius ?? existingStyle.borderRadius,
            padding: newStyleSpec.padding ?? existingStyle.padding,
          };

          // Merge transform position
          const existingTransform = item.transform || { x: 50, y: 82, scale: 1, rotation: 0 };
          const newPos = designProposal.design?.position;
          const mergedTransform = {
            ...existingTransform,
            x: newPos?.x !== undefined ? newPos.x : existingTransform.x,
            y: newPos?.y !== undefined ? newPos.y : existingTransform.y,
            scale: newPos?.scale !== undefined ? newPos.scale : existingTransform.scale,
          };

          const newAnimation = designProposal.design?.animation || item.animation;

          appliedCount++;

          const nextItem = {
            ...item,
            content: item.content, // Content strictly preserved
            textStyle: mergedTextStyle,
            transform: mergedTransform,
            animation: newAnimation,
          };
          const changed = diffModifiedFields(item, nextItem);
          return changed.length > 0
            ? stampUserModifiedFields(nextItem, changed)
            : nextItem;
        });

        console.log(`[CaptionDesigner] Applied design to ${appliedCount} text/subtitle clips.`);
        if (appliedCount > 0) {
          history?.recordHistory(undefined, next);
          // Auto-save immediately to DB to ensure persistence across reloads
          persistence?.saveTimeline(next, { force: true }).then(() => {
            console.log(`[CaptionDesigner] Saved ${appliedCount} caption styles to database.`);
          }).catch((err) => {
            console.error('[CaptionDesigner] Error auto-saving timeline after caption design:', err);
          });

          // Save caption design metadata in localStorage for persistence display
          if (typeof window !== 'undefined' && projectId) {
            try {
              const meta = {
                preset: plan.preset || 'custom',
                presetName: plan.explanation || plan.preset || 'النمط المختار',
                appliedCount,
                appliedAt: new Date().toISOString(),
                hasAnimations: Boolean(plan.globalStyleRules?.entranceAnimation),
              };
              localStorage.setItem(`muejam_caption_design_${projectId}`, JSON.stringify(meta));
            } catch (e) {
              console.warn('[CaptionDesigner] Could not save preset meta to localStorage', e);
            }
          }
        }

        return next;
      });
    },
    [history, persistence, projectId, setVideoTrackItems],
  );

  return {
    handleTextUpdate,
    handleUpdateText,
    handleApplyStyleToAllText,
    handleUpdateAnimation,
    handleApplyCaptionDesignPlan,
  };
}

export type TextClipActions = ReturnType<typeof useTextClipActions>;
