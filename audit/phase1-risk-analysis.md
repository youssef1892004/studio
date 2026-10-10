# Phase 1 Risk Analysis

## High Risk Areas

### 1. `activeVisualLayers`
- **Inputs**: `videoTrackItems`, `currentTime`, `activeVideoId`, `isPlaying`
- **Outputs**: `TimelineItem[]` (subset of active clips)
- **Side Effects**: Heavy `filter` and `sort` (O(N log N)). Triggers downstream rendering for `PreviewPlayer`.
- **State Dependencies**: Fully derived from local state.
- **Refactor Risk**: **EXTREME**. If filtering logic or float comparison changes, clips may randomly disappear. The remount storm is likely caused by this array momentarily returning `[]`. 

### 2. `handleLayerReorder`
- **Inputs**: `draggedLayerId`, `targetLayerId`, `newOrder` (from dnd-kit)
- **Outputs**: Modifies `layersState` and `videoTrackItems`.
- **Side Effects**: Syncs internal layer indices across all clips in `videoTrackItems`.
- **State Dependencies**: Depends on `layersState` and `videoTrackItems`.
- **Refactor Risk**: **HIGH**. Removing the nested `setVideoTrackItems` from inside `setLayersState` could cause a race condition if `videoTrackItems` isn't updated in the same render cycle as `layersState`.

### 3. `handleSplit`
- **Inputs**: `splitTime`, `activeMedia`
- **Outputs**: Creates a new clip item, splits the existing one.
- **Side Effects**: Calls `recordHistory`, `toast.success`, updates `selectedItemIds`.
- **State Dependencies**: Needs the exact `prev` state of `videoTrackItems` to ensure the split applies cleanly.
- **Refactor Risk**: **HIGH**. Moving `recordHistory` outside the functional updater means `recordHistory` might capture a stale closure of `videoTrackItems`. `recordHistory` must either take the newly calculated array as an argument or be executed in a way that guarantees fresh state.

### 4. `fetchData`
- **Inputs**: `projectId`, `token`
- **Outputs**: Overwrites `project`, `videoTrackItems`, `cards`, `layersState`.
- **Side Effects**: Network requests, clears local state.
- **State Dependencies**: Overrides all primary states.
- **Refactor Risk**: **MEDIUM**. Adding `AbortController` is low risk, but if it aborts prematurely due to StrictMode unmounts, it might leave the editor in an eternal loading state. Must handle `AbortError` gracefully.

### 5. `timeline autosave`
- **Inputs**: `videoTrackItems`, `layersState`
- **Outputs**: Triggers API call to `/api/project/save-timeline`.
- **Side Effects**: Conditionally updates `layersState` via `setLayersState` if IDs mismatch.
- **State Dependencies**: Reads `layersStateRef.current` to avoid stale closures in the debounce callback.
- **Refactor Risk**: **HIGH**. The loop between `setLayersState` -> `StudioPageClient` rerender -> `useDebounce` -> `saveTimeline` is fragile. Modifying this without addressing `structureTimelineData`'s determinism could break autosave entirely.

### 6. `history manager` (`recordHistory`)
- **Inputs**: `newCards`, `newVideoTrackItems`
- **Outputs**: Mutates `historyRef.current`.
- **Side Effects**: Modifies history pointer.
- **State Dependencies**: Pushes snapshots of state.
- **Refactor Risk**: **MEDIUM**. The current implementation is already flawed (Undo/Redo uses `cardsRef` which is 1 render behind). Refactoring requires passing synchronous state explicitly to avoid stale closures.

### 7. `playback synchronization`
- **Inputs**: `currentTime`, `isPlaying`
- **Outputs**: Drives `activeVisualLayers`.
- **Side Effects**: Updates DOM nodes in `<video>` implicitly via React.
- **State Dependencies**: `currentTime` state updated at 60fps.
- **Refactor Risk**: **HIGH**. Changes here directly impact the perceived performance and correctness of the Preview player.
