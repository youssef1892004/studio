# Studio Core Architecture

This document describes the architectural engines powering the video timeline. We've separated concerns into pure hooks and isolated systems to ensure long-term maintainability, specifically to handle extreme scale (10,000+ clips) without performance degradation.

## 1. Playback Engine (`usePlaybackClock.ts`)
- **Role:** Centralized time manager.
- **Mechanism:** Manages `currentTime` as a React state, but critically separates high-frequency updates from UI rendering. It uses `requestAnimationFrame` when playing to continuously update the state, but depends heavily on memoization across the application to prevent full re-renders.
- **State vs Refs:** It exposes both `currentTime` (for reactive UI that *must* update on every frame, like the playhead) and `currentTimeRef` (for engines that only need to read time inside callbacks without triggering renders).

## 2. Viewport Engine (`useViewportEngine.ts`)
- **Role:** Handles Spatial and Temporal Virtualization.
- **Mechanism:** 
  - Instead of mounting every `<audio>` or `<video>` tag, the engine watches `scrollLeftRef`, `timelineScrollRef`, and `zoomLevel`.
  - It calculates `visibleStart` and `visibleEnd` timeframes.
  - **Temporal Virtualization:** Clips outside this timeframe (plus a dynamic preload window) are mathematically excluded from the DOM.
  - **Binary Search:** Uses a binary search algorithm (`getVisibleItems`) to find visible clips in `O(log N)` time instead of `O(N)`, making it capable of filtering 10,000 clips in `< 1ms`.

## 3. Selection Engine (`useTimelineSelection.ts`)
- **Role:** Pure mathematical intersection for Multi Select.
- **Mechanism:**
  - Maintains `selectionBox` state (`startX`, `startY`, `currentX`, `currentY`).
  - Converts pixel coordinates to timeline percentages/times.
  - **Partial Intersection (Box ∩ Clip ≠ ∅):** Clips only need to be partially touched by the box to be selected.
  - Generates a dynamic `trackLayout` in `Timeline.tsx` representing absolute Y-coordinates of all tracks, ensuring the engine stays completely independent of hardcoded track heights (`TRACK_HEIGHT = 80px`).

## 4. Drag Engine (`useTimelineDrag.ts`)
- **Role:** Handles Drag and Drop logic via HTML5 Drag Events.
- **Mechanism:**
  - Encodes drag payload into `application/json` containing `{ type, id, trackType }`.
  - Calculates global offsets (mouse pointer relative to scroll container) to determine the exact `dropTime`.
  - Integrates directly with the `Snap Engine` during `onDragOver` to dynamically snap the moving item.

## 5. Resize Engine (`useTimelineResize.ts`)
- **Role:** Manages edge dragging to trim clips.
- **Mechanism:**
  - Binds to `pointerdown`, `pointermove`, `pointerup` for smooth resizing outside the HTML5 drag/drop API.
  - Computes exact durations based on zoom levels and imposes hard limits (e.g., minimum duration, maximum source duration bounds).

## 6. Collision Engine (in `Timeline.tsx` handleValidDrop)
- **Role:** Prevents overlapping clips on the same track.
- **Mechanism:**
  - A strict **Rejection Strategy**: if a clip is dropped on a track and intersects (`clampedTime < itemEnd && thisEnd > item.start`) with any existing clip, the entire drop operation is blocked.
  - Ensures robust track isolation (video tracks vs audio tracks).

## 7. Snap Engine (`snapEngine.ts`)
- **Role:** Provides magnetic snapping for drag and resize operations.
- **Mechanism:**
  - Extracts all critical edges (starts, ends, playhead) across all tracks.
  - Evaluates proximity based on `pixels` rather than `seconds` to ensure consistent snapping regardless of the `zoomLevel`.
  - Triggers snapping when proximity falls below a specific threshold (e.g., 10px).
