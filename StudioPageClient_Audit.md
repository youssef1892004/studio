# Staff Engineer Forensic Audit: `StudioPageClient.tsx`

**File:** `StudioPageClient.tsx`  
**Estimated LOC:** ~4,000  
**Auditor Role:** Principal Frontend Architect / Performance Engineer  
**Date:** 2026-06-17

---

## Executive Summary

`StudioPageClient.tsx` is a God Component housing the entire orchestration layer of a browser-based video editor. It contains 40+ `useState` declarations, 30+ `useCallback`s, 8+ `useEffect`s, and 5+ `useMemo`s — all in a single 4,000-line file. The component violates every principle of composable React architecture.

Beyond structural problems, there are multiple **production-impacting bugs**:

1. A stale closure in the context menu effect means **context menu type detection is permanently broken** — it always shows "general" options even when items are selected.
2. **Console logs inside `activeVisualLayers` useMemo** fire at 60fps during playback, executing O(n) `.map()` calls per frame.
3. **Side effects inside functional state updaters** (`setTimeout` + `recordHistory` + `toast.success` inside `setState` callbacks) will double-execute in React Strict Mode.
4. **Multiple unregistered `setInterval` handles** (transcription polling, AI recovery) are never cleaned up on unmount, creating memory leaks and post-unmount state updates.
5. **Mutation of state objects** inside `handleLayerReorder` — the spread copy's element objects are mutated directly.
6. **Nested `setState` inside a `setState` updater** in `handleLayerReorder`.
7. **`fetchData` has no abort controller**, meaning all state setters fire on unmounted component if the user navigates away mid-load.
8. **Undo does not work for voice block deletions** — `recordHistory` is a confirmed no-op.
9. The **`saveTimeline` → `setLayersState` → autosave loop** can trigger repeated saves if `structureTimelineData` generates non-stable layer IDs.

Architecture score: **3 / 10**

---

## Architecture Assessment

| Dimension | Score | Notes |
|---|---|---|
| Separation of Concerns | 1/10 | Single file owns data fetching, persistence, UI, playback, export, history |
| State Management | 2/10 | 40+ local states; no Zustand/Jotai store; cardsRef/videoRef stale-closure workarounds everywhere |
| Reactivity Correctness | 3/10 | Multiple stale closures, mutations, nested setStates |
| Performance | 3/10 | O(n) work inside 60fps memo deps; uncancelled intervals; no virtualization evidence |
| Error Handling | 4/10 | Catch blocks present but recovery paths are inconsistent |
| Testability | 1/10 | Untestable monolith; no dependency injection |
| TypeScript Safety | 4/10 | Heavy use of `any`; `as any` casts in critical paths |
| Memory Management | 3/10 | Blob URLs not revoked on unmount; polling intervals leak |

**Overall: 3 / 10**

---

## Critical Issues

| Severity | Area | Problem | Impact | Fix |
|---|---|---|---|---|
| **P0** | Context Menu | `useEffect(() => {}, [])` closes over `activeVideoId` and `activeCardId` at mount (both `null`). Context menu `menuType` is **always `"general"`** regardless of selection. | Context menu never shows item/block actions — broken for all users. | Add `activeVideoIdRef` and `activeCardIdRef`, read refs inside handler instead of closed-over values. |
| **P0** | Memory / State | Multiple `setInterval` handles from transcription polling and AI recovery are **never cleaned up** on unmount. State updates fire on unmounted component. | Memory leak; potential React "setState on unmounted component" warnings; crash if component re-mounts with stale intervals running. | Store interval IDs in a `useRef<Set<NodeJS.Timeout>>`, clear all on unmount via `useEffect` cleanup. |
| **P0** | Render Performance | Two `console.log` calls **inside `activeVisualLayers` useMemo** execute on every `currentTime` tick (60fps). Each call runs `videoTrackItems.map(i => ({...}))` — O(n) GC pressure per frame. | Frame drops; GC pauses; CPU saturation during playback on projects with 50+ clips. | Remove or gate behind `showDebugTools` and a ref debounce. |
| **P0** | Data Integrity | `recordHistory` is **a confirmed no-op**: `// Legacy Cards History - No-op for now`. Undo does not record or restore voice block deletions. | Deleted voice blocks cannot be undone. Work loss for users. | Wire `handleCardsUpdate` with `historyData` through `pushHistory` for delete operations, same as video track items. |
| **P0** | State Mutation | `handleLayerReorder` mutates state element objects directly: `l.order = index` on a shallow copy of the `prev` array. The layer objects themselves are not new references. | React may not detect the change; derived consumers using object identity checks will get stale data. | Deep-clone each layer: `newLayers.map((l, i) => ({ ...l, order: i }))`. |
| **P0** | Race Condition | `fetchData` has **no `AbortController`**. If user navigates away mid-fetch, all `setProject`, `setCards`, `setVideoTrackItems` calls fire on unmounted component. | Potential state corruption if component re-mounts to a different project before prior fetch completes. | Add `const controller = new AbortController()` and pass `signal` to all fetch calls. Return `() => controller.abort()` from the effect. |
| **P1** | Race Condition | **Subscription fires before `fetchData` completes.** `subscribeToBlocks` is set up in a separate `useEffect([projectId])` that can execute before or concurrently with the async `fetchData`. Subscription's `setCards` functional update may overwrite the local `isGenerating: false` state on partially-loaded data. | Server cards can appear with stale `isGenerating` state; newly loaded cards can be silently replaced with subscription snapshot. | Gate subscription in state: only start subscription after `setTimelineLoaded(true)` signal, or use a `isDataReady` ref to filter subscription updates until initial load completes. |
| **P1** | Side Effects in State Updaters | `handleSplit` (both voice and video branches) calls `setTimeout(() => recordHistory(...), 0)`, `setTimeout(() => toast.success(...), 0)`, and `setTimeout(() => setSelectedItemIds([]), 0)` **inside functional state updater callbacks**. | In React Strict Mode (dev), state updaters are intentionally invoked twice. All toasts and history entries fire twice. In production, these side effects are not guaranteed to run or to run in the correct order. | Move all side effects outside the updater. Compute next state first, then call `setState(next)`, then fire toast/history. |
| **P1** | Infinite Loop Risk | `saveTimeline` calls `setTimeout(() => setLayersState(structuredData.layers), 0)` when layer IDs differ. `setLayersState` triggers re-render → `layersState` changes → `layersStateRef` updates → next autosave fires → if `structureTimelineData` regenerates IDs again (unstable output), `hasChanges` is always true → loop. | Repeated saves; server rate-limit exhaustion; excessive re-renders. | Ensure `structureTimelineData` uses stable/deterministic IDs. Do not call `setLayersState` inside `saveTimeline`. Instead, return the merged layers and let the caller update state. |
| **P1** | Memory Leak | `pocBlobUrl` blob URL is **never revoked on unmount**. `handleRunEngine` revokes before creating new but not on unmount. | Memory leak of video blobs in browser; can exhaust tab memory on repeated test exports. | Add `useEffect(() => () => { if (pocBlobUrl) URL.revokeObjectURL(pocBlobUrl); }, [pocBlobUrl])`. |
| **P1** | Fetch without abort | Background transcription IIFE in `handleFileChange` fires uncancellable `fetch("/api/transcript", ...)` and polling interval without checking mount state. | Transcript results applied to unmounted component; intervals leak after navigation. | Return cleanup from a `useEffect` or track a `mountedRef`. Cancel fetch with `AbortController`. |
| **P2** | Nested setState | `handleLayerReorder` calls `setVideoTrackItems(...)` **inside** `setLayersState((prev) => { ... })` updater. | Calling `setState` inside another `setState` updater is undefined behavior in concurrent mode. React may process the inner call at unpredictable times. | Extract the items recalculation, call `setLayersState` and `setVideoTrackItems` sequentially in the same synchronous scope. |
| **P2** | Autosave Race | `isInitialLoad` ref is shared between the voice blocks and timeline autosave effects. The timeline effect writes `isInitialLoad.current = false`. If effects run in order, voice blocks effect sees it as `true` and skips, then timeline sets it to false. On the **next** cards change, voice blocks autosave fires immediately (no actual protection). | Voice blocks save may fire earlier than intended after initial load. | Use two separate refs: `isVoiceInitialLoad` and `isTimelineInitialLoad`. |
| **P2** | Double setState | `handleDeleteLayer` calls `setVideoTrackItems` **twice** (filter, then shift indices). While functional updates queue correctly, the two passes are O(2n) and error-prone if called in a batch with other updates. | Logic is fragile; incorrect intermediate state between the two passes. | Combine into a single `setVideoTrackItems((prev) => { const filtered = ...; return shiftIndices(filtered); })`. |
| **P2** | stale `token` dep | `fetchData` useEffect dependency array only contains `[projectId]`, not `token`. If token refreshes, the effect doesn't re-run, leaving the component with stale auth state. | Silent auth failures for users with token refreshes mid-session. | Add `token` to the dependency array. Guard the effect with `if (!token) return`. |
| **P3** | Dead Code | `addCard = useCallback(() => {}, [])` and `addNewBlock = () => {}` are empty functions passed as props. | Misleads maintainers; causes unnecessary prop reference changes. | Remove both. |
| **P3** | `window.__renderDebug` | Global window assignment without TypeScript declaration merging. Present in production code path. | Exposes internal render state globally; TypeScript error. | Move behind `showDebugTools` guard and use `declare global { interface Window { __renderDebug: any } }`. |

---

## Performance Problems

| Area | Problem | Complexity | Fix |
|---|---|---|---|
| `activeVisualLayers` useMemo | `console.log("FILTER INPUT", videoTrackItems.map(...))` + `console.log("ACTIVE VISUAL LAYERS", ...)` run on every `currentTime` change (60fps). Creates two O(n) array transforms per frame as GC garbage. | O(n) × 60fps | Remove immediately. If debug logging is needed, wrap in `if (showDebugTools && process.env.NODE_ENV !== 'production')`. |
| `activeVisualLayers` useMemo | filter + sort executes on every `currentTime` tick (60fps). For 100 clips: ~100 comparisons/tick, 6000/sec. For 1000 clips: potentially noticeable frame drops. | O(n log n) × 60fps | Pre-bucket clips by layerIndex into a sorted structure. Only recompute when `videoTrackItems` changes, not on every `currentTime` tick. Separate the two concerns. |
| `activeTextItems` useMemo | Same problem — depends on `currentTime`, runs filter+map at 60fps. | O(n) × 60fps | Same fix: separate `currentTime`-dependent filtering from heavy `videoTrackItems` preprocessing. |
| `handleVideoClick` recreated on every clip update | `videoTrackItems` is in `useCallback` deps. Every clip resize/drag recreates this callback, propagating new references to `Timeline` component. | O(1) per update, but forces Timeline re-render | Use `videoTrackItemsRef` for the `.find()` lookups inside the callback. Remove `videoTrackItems` from the dep array. |
| `confirmExport` not memoized | ~480-line async function recreated on every render. Passed as `onExport` prop to `ExportModal`. | O(1) creation, but forces `ExportModal` re-render on any Studio state change | Wrap with `useCallback`. Deps: `[isExporting, videoTrackItems, cards, project, activePresetId, ...]`. |
| `handleContextAction` not memoized | Large switch-statement function, recreated every render. | O(1) but forces `StudioContextMenu` re-render | Wrap with `useCallback`. |
| `handleAssetsUpdated` not memoized | Recreated every render, passed to `DynamicPanel`. | O(1) | Wrap with `useCallback([project])`. |
| O(n²) risk in subscription merge | `serverCards.map(...)` calls `currentCards.find(c => c.id === serverBlock.id)` per block. | O(n²) for n blocks | Pre-build a `Map<string, StudioBlock>` from `currentCards`. Then lookups are O(1). |
| `lastSavedCardsState` comparison | `JSON.stringify(cards.map(...))` on every debounce tick. For 100 blocks with large content, this is expensive. | O(n × content_size) | Hash the state with a cheap FNV/djb2 hash or track a dirty bit instead of full serialization. |
| Inline arrow functions as JSX props | `onUpdateTransform`, `onUpdateVisibility`, `onUpdateMute`, `onUpdateFade`, `onUpdateTrimStart` are all inline in JSX — new reference every render. | O(1) but forces `PropertiesPanel` re-render | Extract all to named `useCallback` hooks. |
| Export visual item sort | `typePriority` is a locally-scoped function defined inside `.sort()` but also a separate outer function with the same name (`typePriority`). The outer one is never called. | O(n log n) | Dedup — remove the inner shadowing function. Use the outer one. |

---

## State Management Problems

| State | Problem | Impact | Fix |
|---|---|---|---|
| `videoTrackItems` | **Single source of truth for clips, layers, audio, text, transitions, scene**. All edit operations call `setVideoTrackItems`. Any update triggers all 5+ memos that depend on it. | Every clip resize triggers `activeVisualLayers`, `activeTextItems`, `selectedItem`, `currentMenuVolume`, `handleVideoClick` recalculation. | Split into domain-specific slices: `clipItems`, `textItems`, `musicItems`. Or migrate to Zustand with selectors. |
| `cards` | Voice blocks stored as local state AND synced via GraphQL subscription. Two independent write paths with merge logic that prefers local on active card. | Subscription can silently win races and overwrite edits the user hasn't finished typing. | Use optimistic local updates with a `version` counter. Reject subscription updates older than local version. |
| `layersState` | Three separate mechanisms track layers: `layersState` (V2), `manualLayerCount` (V1 numeric), `videoTrackItems[].layerIndex` (implicit). These can diverge. | `handleDeleteLayer` handles V1 and V2 separately and calls `setVideoTrackItems` twice. Divergence causes layer ordering to be undefined. | Unify to V2 only. `manualLayerCount` should be derived from `layersState.length`. |
| `activeVideoId` | Derived: `selectedItemIds.length > 0 ? selectedItemIds[0] : null`. Computed inline on every render without `useMemo`. | Creates a new `null` or string on every render — though primitives compare by value so this is safe. But the derivation happens redundantly on every render. | Fine as-is (primitives), but rename clearly or wrap in `useMemo` for explicitness. |
| `cardsRef` / `videoRef` | Manually synced via `useEffect`. Always **one render stale**. Used inside `handleUndo`/`handleRedo`. | After a fast sequence of edits, undo may restore the state before the most recent update. | Use `useCallback` with the latest state passed directly, or use a ref that is set synchronously in the same call site as `setState`. |
| `activeMedia` | Set by Timeline via `onActiveMediaChange`. Used in `handleUpdateVolume`, `handleDetachAudio`. But never cleared when `selectedItemIds` changes. | If user selects a new item, `activeVideoId` updates but `activeMedia` may still point to the old item. Volume changes apply to the wrong item. | Clear `activeMedia` whenever `setSelectedItemIds` is called. Or derive it from `selectedItemIds` instead of lifting it separately. |
| `isInitialLoad` | Single `useRef<boolean>` shared between two autosave effects. Written by timeline effect, read by voice effect. | Voice autosave guard fails because the timeline effect sets it false first. | Two refs. See Critical Issues. |
| `contextMenu` | Set via event handler with stale closure. Type detection permanently broken (see P0 critical issue above). | Context menu never shows item/block actions. | Fix stale closure with refs. |

---

## React Problems

| Component/Pattern | Issue | Impact | Fix |
|---|---|---|---|
| `StudioPageClient` — God Component | 4,000 lines, 40+ state variables, 30+ callbacks, 8+ effects. Impossible to test, impossible to split concerns. | Any state change potentially re-renders the entire tree. Cognitive overload for maintainers. | Decompose into feature modules: `useProjectLoader`, `useTimelineState`, `useCardsState`, `usePersistence`, `useExport`, `useHistory`. |
| Context menu `useEffect(fn, [])` stale closure | Handler closes over `activeVideoId` (null) and `activeCardId` (null) permanently. | Context menu never shows correct type. | Use `useRef` for these values and read `.current` inside the handler. |
| Side effects in state updaters | `handleSplit`, `handleCardsUpdate` calls `setTimeout(() => recordHistory(...))` and `setTimeout(() => toast.success(...))` inside `setState` functional updaters. | In Strict Mode: double-invocation = double toasts, double history entries. In concurrent mode: unpredictable. | Pull side effects out of updaters. Pattern: `const next = compute(prev); setState(next); doSideEffect(next);`. |
| `handleLayerReorder` — mutation + nested setState | Mutates `l.order = index` on shallow-copied array elements. Calls `setVideoTrackItems` inside `setLayersState` updater. | State mutation corrupts React's change detection. Nested setState is undefined behavior in concurrent mode. | Deep-clone layer objects. Move `setVideoTrackItems` call outside `setLayersState`. |
| Inline function props in render | `onUpdateTransform`, `onUpdateVisibility`, `onUpdateMute`, `onUpdateFade`, `onUpdateTrimStart`, `onUpdateTrimStart` are inline arrow functions in JSX. | `PropertiesPanel` re-renders on every Studio state change regardless of whether props changed. | `useCallback` for all. |
| `handleVideoClick` dep on `videoTrackItems` | Callback recreated on every clip change. Timeline receives new `onVideoClick` on every drag operation. | Timeline re-renders on every clip drag/resize, not just at the end. | Use `videoTrackItemsRef` inside the callback. Remove `videoTrackItems` from deps. |
| `confirmExport` not memoized | 480-line function recreated every render. | ExportModal re-renders on every Studio render. | `useCallback`. |
| `addCard` and `addNewBlock` are no-ops | Passed as real props to `Timeline` and `DynamicPanel`. | Creates false API contract; consumers that `useEffect` on these props will be confused. | Remove both entirely. |
| Redundant re-render from `selectedItem` useMemo | Returns a new object literal `{ id, type: "voice", ... }` every evaluation. Even if underlying data hasn't changed, `PropertiesPanel` sees a new reference. | PropertiesPanel re-renders on every `videoTrackItems` change even if the selected item's properties didn't change. | Deep-compare return value or use a stable selector pattern. |
| `typePriority` function shadowing | In `confirmExport`, there is a locally-named `typePriority` inner arrow function that shadows the outer `typePriority` function. The outer one is never called in the sort. | Confusing; the outer function is dead code in that context. | Remove the redundant outer `typePriority` function or unify them. |

---

## Timeline Investigation

### Why Timeline Loading Is Slow

1. **No parallelism in `fetchData`**: Project metadata fetch and blocks fetch are sequential:
   ```js
   const projectData = await getProjectById(projectId);   // wait
   const blocksData = await fetch(`/api/project/get-records...`); // then wait
   ```
   These can be parallelized with `Promise.all`. Current sequential design adds full RTT of the second request to load time.

2. **`structureTimelineData` / `flattenTimelineData` called synchronously on main thread during `fetchData`**: No evidence of web worker offloading. For a V2 project with 200+ clips and layer metadata, this could block the main thread for tens of milliseconds during parse.

3. **`normalizeTransform` called per-item during load**: A function call per clip with conditional property generation. Minor but O(n).

4. **`setVideoTrackItems` + `setManualLayerCount` + `setLayersState` + `setTimelineLoaded` called separately**: In React 18 these batch automatically in async transitions, but if not wrapped in `startTransition`, they may not be treated as low-priority, blocking paint.

### Why Timeline Clips Sometimes Appear Late

The autosave guard (`isInitialLoad.current`) and the `timelineLoaded` guard together mean the timeline renders with empty state first, then populates when `fetchData` resolves. The sequence is:

1. Mount → render with `videoTrackItems = []`
2. `fetchData` resolves → `setVideoTrackItems(loadedItems)` + `setTimelineLoaded(true)`
3. Re-render with clips

No skeleton state is shown for clips during fetch. The Timeline component receives an empty array, renders empty rows, then receives the real data. This is perceived as clips "appearing late."

**Fix**: Set a loading state explicitly in the Timeline. Or use React `Suspense` with a loader.

### Why Timeline Thumbnails Sometimes Render Black

Not directly visible in this file, but the code gives clues:

1. **Blob URLs from quick upload**: `handleFileChange` creates blob URLs (`URL.createObjectURL(file)`). These are set as `content` and `url` on `TimelineItem`. If the Timeline component renders thumbnails by creating `<video>` or `<img>` elements pointing to these URLs, they work only in the same tab session. After page reload, blob URLs are invalid → black thumbnails.

2. **`resolveMediaDimensions` in `handleExportClick`**: Calls `resolveMediaDimensions(url, ...)`. If `url` is a blob URL from a previous session, the call fails silently.

3. **`normalizeTransform` migration**: Items with `t.width` and `t.height` get migrated to `baseWidthPercent/baseHeightPercent`. If `projectWidth` is 0 or undefined during load, the transform is set to `DEFAULT_TRANSFORM` without dimension data. Thumbnail renderers that depend on transform dimensions may use 0×0 canvas → black frame.

4. **Race between thumbnail render and `timelineLoaded`**: Timeline may start rendering thumbnails before `fetchData` completes. If thumbnail generation depends on `sourceDuration` (set on metadata load via `handleMediaMetaUpdate`), thumbnails render at `t=0` before duration is known.

### Timeline State Recalculation Frequency

| State | Updates per second during playback | Downstream recalculations |
|---|---|---|
| `currentTime` | 60 | `activeVisualLayers`, `activeTextItems` (both useMemo) |
| `videoTrackItems` | Per drag/resize event (potentially 60fps) | `activeVisualLayers`, `activeTextItems`, `selectedItem`, `currentMenuVolume`, `handleVideoClick` |
| `selectedItemIds` | Per click | `activeVideoId` (computed), `selectedItem`, `handleVideoClick` |

During simultaneous playback + clip drag: `currentTime` and `videoTrackItems` both update at 60fps → `activeVisualLayers` computes filter+sort 120 times/sec.

---

## Preview Investigation

### Why Preview Shows "No media selected" With Clips in Timeline

The `activeVisualLayers` filter condition:

```js
currentTime >= item.start && currentTime < item.start + item.duration
```

This can return an empty array when:

1. **`item.duration` is `0` or `undefined`**: `item.start + 0 === item.start`. For `currentTime === item.start`, the condition `currentTime < item.start` is false → clip filtered out. This happens for newly added clips before `handleMediaMetaUpdate` fires with the real duration.

2. **Floating-point boundary**: `currentTime = 5.0000001` (accumulated float drift), `item.start + item.duration = 5.0`. The clip is not shown even though it "just ended." This can cause a single-frame flash to "No media" at clip boundaries.

3. **`item.visible` is `undefined`**: `(item.visible ?? true)` — the nullish coalescing handles this correctly. Not a bug here.

4. **`isPlaying` is false and `activeVideoId` fallback**: The fallback code:
   ```js
   if (layers.length === 0 && activeVideoId && !isPlaying) {
     const selected = videoTrackItems.find((i) => i.id === activeVideoId);
     if (selected && (selected.type === "video" || selected.type === "image" || ...)) {
       return [selected];
     }
   }
   ```
   This fallback only triggers when `!isPlaying`. During playback, if `currentTime` drifts past a clip's end by even one frame, the clip is removed and nothing replaces it. The preview goes blank for that frame.

5. **`activeMedia` not synced with `activeVideoId`**: Preview uses `layers` (from `activeVisualLayers`) for rendering. If `activeMedia` is stale (points to deleted item), and `activeVisualLayers` returns empty, the preview has nothing to render.

### Whether currentTime Comparisons Are Unsafe

Yes — for reasons above (floating point, zero duration). Recommended fix:

```js
const EPSILON = 0.001; // 1ms tolerance
currentTime >= item.start - EPSILON && currentTime < item.start + item.duration + EPSILON
```

Additionally, guard against `item.duration <= 0`:
```js
item.duration > 0 && currentTime >= item.start && currentTime < item.start + item.duration
```

### Preview Rendering on Incomplete Data

The flow is:
1. `fetchData` sets `videoTrackItems` with items that may have `duration: 0` (from server) or inaccurate durations.
2. `activeVisualLayers` computes immediately → filters out clips with `duration: 0`.
3. Preview sees empty layers → shows "No media selected".
4. `handleMediaMetaUpdate` fires when `<video>` element loads metadata → corrects `duration`.
5. `activeVisualLayers` recomputes → clips appear.

This is a 200–500ms window where preview is blank after timeline loads but before media metadata resolves. Perceived as a "No media selected" flash on project open.

**Fix**: Set a sensible `defaultDuration` (e.g., 5s) during load. Update when actual metadata arrives. Never allow `duration: 0` in `videoTrackItems`.

---

## State Dependency Graph

```
fetchData (effect)
  └─► setProject
  └─► setVideoTrackItems ──┐
  └─► setCards             │
  └─► setLayersState ──────┤
  └─► setTimelineLoaded    │
                           │
subscribeToBlocks (effect) │
  └─► setCards (merge)     │
                           │
currentTime (from Timeline)│
  └─► activeVisualLayers ◄─┤  (useMemo: videoTrackItems + currentTime + activeVideoId + isPlaying)
  └─► activeTextItems       │  (useMemo: videoTrackItems + currentTime)
                           │
selectedItemIds ───────────┤
  └─► activeVideoId (inline derive)
  └─► selectedItem (useMemo)
  └─► currentMenuVolume (useMemo)
  └─► handleVideoClick (useCallback) ◄─ videoTrackItems
                           │
videoTrackItems ◄──────────┘
  └─► activeVisualLayers
  └─► activeTextItems
  └─► selectedItem
  └─► currentMenuVolume
  └─► handleVideoClick
  └─► handleSplit
  └─► handleDetachAudio
  └─► handleAddSubtitles
  └─► confirmExport
  └─► saveTimeline (useCallback: activePresetId, manualLayerCount)
      └─► setLayersState (setTimeout) ──► re-triggers autosave effect ──► potential loop
```

**Risk Level**: `videoTrackItems` is the most promiscuous state atom — 10+ consumers, all recalculate on every update.

---

## Refactor Roadmap

### Phase 1 — Immediate (Fix Production Bugs, No Architecture Change)

**Timeline: 1–2 sprints**

1. **Fix context menu stale closure** — Add `activeVideoIdRef` and `activeCardIdRef`, read them inside the `handleContextMenu` handler. (P0)

2. **Remove `console.log` from `activeVisualLayers` useMemo** — Delete or gate behind `process.env.NODE_ENV !== 'production' && showDebugTools`. (P0)

3. **Register interval cleanup on unmount** — Collect all `setInterval` IDs from transcription polling and AI recovery in a `useRef<Set>`. Return a cleanup function that clears all of them.

4. **Fix side effects in state updaters** — In `handleSplit`, extract next state first, call `setState(next)`, then call `recordHistory`, `toast`, and `setSelectedItemIds` in the same synchronous block.

5. **Fix `handleLayerReorder` mutation** — Replace `l.order = index` with `newLayers.map((l, i) => ({ ...l, order: i }))`. Move `setVideoTrackItems` outside the `setLayersState` updater.

6. **Fix `handleDeleteLayer` double setState** — Combine filter and index-shift into a single `setVideoTrackItems` updater.

7. **Add AbortController to `fetchData`** — `const controller = new AbortController(); return () => controller.abort();`

8. **Add poc blob URL cleanup** — `useEffect(() => () => { if (pocBlobUrl) URL.revokeObjectURL(pocBlobUrl); }, [pocBlobUrl])`.

9. **Wire voice block deletion to history** — In `handleContextAction("delete")` for cards, call `pushHistory` properly instead of the no-op `recordHistory`.

10. **Add duration guard in `activeVisualLayers`** — `item.duration > 0 && currentTime >= item.start - 0.001 && currentTime < item.start + item.duration`.

---

### Phase 2 — High Priority (Stability and Correctness)

**Timeline: 2–4 sprints**

1. **Parallelize `fetchData` fetches**:
   ```js
   const [projectData, blocksData] = await Promise.all([
     getProjectById(projectId),
     fetch(`/api/project/get-records?...`).then(r => r.json())
   ]);
   ```

2. **Split `isInitialLoad` ref into two** — `isVoiceInitialLoad` and `isTimelineInitialLoad`.

3. **Subscription gating** — Only process subscription updates after `timelineLoaded` is true. Add a `isReadyForSubscription` ref.

4. **Memoize all callbacks passed as props** — `confirmExport`, `handleContextAction`, `handleAssetsUpdated`, all inline JSX arrow functions in the `PropertiesPanel` render block.

5. **Use a `videoTrackItemsRef` inside `handleVideoClick`** — Remove `videoTrackItems` from the callback's dep array.

6. **Remove dead code** — `addCard`, `addNewBlock`, outer `typePriority` function in export sort, `// TEMPORARY` mock comments.

7. **Add `defaultDuration` guard on load** — During `fetchData`, for any loaded item where `duration === 0 || !duration`, set `duration = 5`. Update when `handleMediaMetaUpdate` fires.

8. **Fix subscription O(n²) merge** — Pre-index `currentCards` by ID as a `Map` before the merge loop.

9. **Add `token` to `fetchData` effect deps**.

10. **Unify layer count** — Derive `manualLayerCount` from `layersState.length`. Remove it as separate state.

---

### Phase 3 — Architecture Improvements

**Timeline: 1–2 quarters**

1. **Extract custom hooks** — Decompose into:
   - `useProjectLoader(projectId, token)` → project, cards, videoTrackItems
   - `useTimelineState()` → videoTrackItems, layersState, CRUD handlers
   - `useCardsState(projectId)` → cards, CRUD handlers
   - `usePersistence(projectId)` → saveTimeline, saveVoiceBlocks, autosave effects
   - `useExportEngine()` → confirmExport, isExporting, nativeDimensions
   - `usePlaybackState()` → isPlaying, currentTime, playbackRate
   - `useSelectionState()` → selectedItemIds, activeVideoId, activeCardId
   - `useHistoryActions()` → undo, redo, canUndo, canRedo wrappers

2. **Migrate global state to Zustand** — `videoTrackItems`, `cards`, `layersState`, `selectedItemIds`, `currentTime` belong in a store. Allows Timeline and Preview to subscribe independently without prop drilling.

3. **Separate `currentTime`-dependent filters** — `activeVisualLayers` should not run filter+sort at 60fps. Precompute a sorted index of clips when `videoTrackItems` changes. At 60fps, only do the binary search `O(log n)` to find which clips are active.

4. **Introduce a worker for timeline data operations** — `structureTimelineData`, `flattenTimelineData`, `buildExportManifest`, merge logic — all belong in a Web Worker to keep the main thread free for rendering.

5. **Replace blob URL strategy for quick upload** — Quick-uploaded files should be uploaded to the asset server and given a stable URL. Blob URLs break on reload, causing black thumbnails.

---

### Phase 4 — Long-Term Scalability

**Timeline: Ongoing / 2–4 quarters**

1. **Virtualize timeline clip list** — For 500+ clips, the Timeline must virtualize its render. The current state model sends all clips to all consumers on every update. Introduce windowed rendering keyed to the visible time range.

2. **Implement a proper command pattern** — Replace the ad-hoc `recordHistory`/`pushHistory` dual system with a unified command pattern where every state mutation goes through a `Command` object with `execute()` and `undo()`. This enables reliable undo/redo for all operations including voice block deletion.

3. **Asset buffer with LRU cache** — Implement a `useAssetBuffer` hook with an LRU cache (e.g., 50 items) backed by `IndexedDB` for blob persistence. This eliminates repeated downloads and fixes black frames on revisit.

4. **Split StudioPageClient into route-level sub-components** — `StudioLayout`, `TimelinePanel`, `PreviewPanel`, `LeftPanel`, `TopBar`. Each owns its state slice and only re-renders when its slice changes.

5. **Performance budget enforcement** — Add `React.Profiler` wrapping key components during development. Set hard budget: `<10ms` for all renders triggered by `currentTime` updates.

---

*End of audit. Total confirmed production bugs requiring immediate action: 9 (P0/P1). Recommended immediate action on items 1–10 in Phase 1 before next production deployment.*
