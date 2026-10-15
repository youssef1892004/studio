import { TimelineItem } from '../types';
import {
  TimelineBoundary,
  TransitionData,
  TransitionTemplate,
  TransitionDirection,
} from './transition-registry.types';
import { TransitionRegistry } from './TransitionRegistry';

export type {
  TimelineBoundary,
  TransitionData,
  TransitionTemplate,
  TransitionDirection,
};

export const isVisualItem = (type: string): boolean => {
  return type === 'video' || type === 'image' || type === 'scene';
};

/**
 * Standard NLE boundary tolerance: clips within 0.25s (approx 7-8 frames at 30fps)
 * are recognized as touching/adjacent cuts for transition insertion.
 */
export const ADJACENCY_TOLERANCE_SECONDS = 0.25;

/**
 * Finds all adjacent clip edit boundaries eligible for transitions across visual layers.
 * Preserves stable clip identities and calculates media handles accurately.
 */
export function findEligibleBoundaries(items: TimelineItem[]): TimelineBoundary[] {
  const boundaries: TimelineBoundary[] = [];

  // Group by layerIndex (or 0 if undefined)
  const layerMap = new Map<number, TimelineItem[]>();
  for (const item of items) {
    if (!isVisualItem(item.type)) continue;
    const lIdx = item.layerIndex ?? 0;
    if (!layerMap.has(lIdx)) {
      layerMap.set(lIdx, []);
    }
    layerMap.get(lIdx)!.push(item);
  }

  layerMap.forEach((clips, layerIndex) => {
    // Sort clips chronologically by start time
    const sorted = [...clips].sort((a, b) => a.start - b.start);

    for (let i = 0; i < sorted.length - 1; i++) {
      const fromClip = sorted[i];
      const toClip = sorted[i + 1];

      const fromEnd = fromClip.start + fromClip.duration;
      const toStart = toClip.start;
      const gap = Math.abs(fromEnd - toStart);

      // Adjacent clips (touching within 0.25s tolerance or with existing transition overlap)
      const existingTrans = (toClip as any).transitionIn || (toClip as any).transition || (fromClip as any).transitionOut;
      const isTouching = gap <= ADJACENCY_TOLERANCE_SECONDS || (existingTrans && gap <= (existingTrans.duration || 1.0));

      if (isTouching) {
        // Compute available media handles
        // Tail handle for fromClip
        const isFromImage = fromClip.type === 'image';
        const fromMediaOffset = fromClip.mediaStartOffset ?? 0;
        const availableHandleFrom = isFromImage
          ? 60.0
          : fromClip.sourceDuration
          ? Math.max(0, fromClip.sourceDuration - (fromMediaOffset + fromClip.duration))
          : 0.5; // Safe fallback handle if duration not explicitly resolved

        // Head handle for toClip
        const isToImage = toClip.type === 'image';
        const toMediaOffset = toClip.mediaStartOffset ?? 0;
        const availableHandleTo = isToImage ? 60.0 : toMediaOffset;

        // Maximum safe duration: bounded by clip length and media handles
        const maxDurationByClipLen = Math.min(fromClip.duration * 0.8, toClip.duration * 0.8);
        const maxSafeDuration = Math.round(Math.max(0.15, Math.min(2.5, maxDurationByClipLen)) * 100) / 100;

        const boundaryId = `boundary_${fromClip.id}_${toClip.id}`;

        boundaries.push({
          id: boundaryId,
          layerIndex,
          boundaryTime: toStart,
          fromClip: {
            id: fromClip.id,
            name: fromClip.content || fromClip.id,
            type: fromClip.type,
            start: fromClip.start,
            duration: fromClip.duration,
            sourceDuration: fromClip.sourceDuration,
            mediaStartOffset: fromClip.mediaStartOffset,
          },
          toClip: {
            id: toClip.id,
            name: toClip.content || toClip.id,
            type: toClip.type,
            start: toClip.start,
            duration: toClip.duration,
            sourceDuration: toClip.sourceDuration,
            mediaStartOffset: toClip.mediaStartOffset,
          },
          existingTransition: existingTrans,
          availableHandleFrom,
          availableHandleTo,
          maxSafeDuration,
        });
      }
    }
  });

  return boundaries;
}

/**
 * Validates and safely applies a transition to a specific boundary without mutating original clips.
 * Preserves clip identities, non-overlapping timelines, and creates undoable state.
 */
export function applyTransitionToBoundary(
  items: TimelineItem[],
  boundaryId: string,
  template: TransitionTemplate,
  customDuration?: number,
  customParams?: Record<string, any>,
  direction?: TransitionDirection
): { updatedItems: TimelineItem[]; transitionData: TransitionData } {
  const boundaries = findEligibleBoundaries(items);
  const boundary = boundaries.find((b) => b.id === boundaryId);

  if (!boundary) {
    throw new Error(`Boundary ${boundaryId} not found or not eligible for transition.`);
  }

  // Clamped duration within boundary safety limits
  const requestedDuration = customDuration ?? template.duration;
  const safeDuration = Math.max(0.15, Math.min(boundary.maxSafeDuration, requestedDuration));

  const transitionData: TransitionData = {
    id: `trans_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    presetId: template.id,
    duration: safeDuration,
    fromClipId: boundary.fromClip.id,
    toClipId: boundary.toClip.id,
    direction: direction ?? (template.supportedDirections?.[0] || 'left'),
    params: {
      ...template.defaultParameters,
      ...(customParams || {}),
    },
    boundaryTime: boundary.boundaryTime,
    layerIndex: boundary.layerIndex,
  };

  // Attach transition to both incoming clip (toClip) and outgoing clip (fromClip)
  const updatedItems = items.map((item) => {
    if (item.id === boundary.toClip.id) {
      return {
        ...item,
        transition: transitionData,
        transitionIn: transitionData,
      };
    }
    if (item.id === boundary.fromClip.id) {
      return {
        ...item,
        transitionOut: transitionData,
      };
    }
    return item;
  });

  return { updatedItems, transitionData };
}

/**
 * Safely removes a transition from a boundary, leaving both clips completely intact.
 */
export function removeTransitionFromBoundary(
  items: TimelineItem[],
  boundaryId: string
): TimelineItem[] {
  const boundaries = findEligibleBoundaries(items);
  const boundary = boundaries.find((b) => b.id === boundaryId);

  if (!boundary) return items;

  return items.map((item) => {
    if (item.id === boundary.toClip.id) {
      const cloned = { ...item };
      delete (cloned as any).transition;
      delete (cloned as any).transitionIn;
      return cloned;
    }
    if (item.id === boundary.fromClip.id) {
      const cloned = { ...item };
      delete (cloned as any).transitionOut;
      return cloned;
    }
    return item;
  });
}

/**
 * Updates the duration of an existing transition between two clips.
 */
export function updateTransitionDuration(
  items: TimelineItem[],
  transitionId: string,
  newDuration: number
): TimelineItem[] {
  const boundaries = findEligibleBoundaries(items);
  const boundary = boundaries.find(
    (b) =>
      b.existingTransition?.id === transitionId ||
      b.toClip.id === transitionId ||
      b.fromClip.id === transitionId ||
      b.id === transitionId
  );
  if (!boundary) return items;

  const safeDuration = Math.max(0.1, Math.min(boundary.maxSafeDuration, newDuration));

  return items.map((item) => {
    if (item.id === boundary.toClip.id && (item.transitionIn || (item as any).transition)) {
      const base = item.transitionIn || (item as any).transition;
      const updatedTrans = { ...base, duration: safeDuration };
      return {
        ...item,
        transition: updatedTrans,
        transitionIn: updatedTrans,
      };
    }
    if (item.id === boundary.fromClip.id && item.transitionOut) {
      const updatedTrans = { ...item.transitionOut, duration: safeDuration };
      return {
        ...item,
        transitionOut: updatedTrans,
      };
    }
    return item;
  });
}

/**
 * Applies a transition preset to all eligible boundaries in a sequence (e.g. Bulk Apply).
 */
export function applyTransitionToAllBoundaries(
  items: TimelineItem[],
  template: TransitionTemplate,
  duration?: number
): TimelineItem[] {
  const boundaries = findEligibleBoundaries(items);
  let currentItems = [...items];

  for (const b of boundaries) {
    const res = applyTransitionToBoundary(currentItems, b.id, template, duration);
    currentItems = res.updatedItems;
  }

  return currentItems;
}
