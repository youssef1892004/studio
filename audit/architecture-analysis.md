# Architecture Analysis: StudioPageClient.tsx

## 1. State Ownership Graph
The component defines over 40 individual `useState` hooks. They can be broadly categorized into the following domains:

### Project & Metadata
- `project`, `projectTitle`, `projectDescription`
- `activePresetId`
- `isExporting`, `exportProgress`, `nativeDimensions`

### Timeline & Media
- `videoTrackItems` (Primary Truth for all visual/audio/text elements)
- `layersState`, `manualLayerCount` (Secondary Truth for z-indexing)
- `activeVideoId`, `selectedItemIds`, `activeMedia` (Selection State)
- `cards` (Voice blocks)

### Player State
- `isPlaying`, `currentTime`, `playbackRate`

### UI & Transient
- `currentMenuVolume`
- `showShortcuts`
- `contextMenu`
- `pocBlobUrl` (Memory Leak identified)
- `timelineLoaded`, `isCriticalLoading`, `loadingProgress`
- `dynamicPanelType`

## 2. Render Graph (Top-Level)
`StudioPageClient` directly mounts:
- `PropertiesPanel` (receives inline callbacks, re-renders heavily)
- `DynamicPanel` (receives `videoTrackItems`, `cards`)
- `PreviewPlayer` (receives `activeVisualLayers`)
- `Timeline` (receives `videoTrackItems`, `cards`, `layersState`)
- `TopBar` / `ShortcutsModal` / `ExportModal` / `StudioContextMenu`

## 3. Dependency & Event Flow Graph

### Initialization Flow
`useEffect([projectId])` → `fetchData()`
  ↳ Sets `isCriticalLoading`, `loadingProgress`
  ↳ Fetches Project Data & Blocks from API
  ↳ Parsed locally synchronously (blocks main thread)
  ↳ Calls `setProject`, `setVideoTrackItems`, `setCards`, `setLayersState`
  ↳ Completes with `setTimelineLoaded(true)`

### Real-Time Updates
`useEffect([projectId])` → `subscribeToBlocks()`
  ↳ Listens to Hasura WebSocket
  ↳ Calls `setCards` (Merge operation - O(n²) risk)

### Playback Flow
`Timeline` fires `onTimeUpdate` → `currentTime` updates (60fps)
  ↳ Triggers `useMemo(() => activeVisualLayers)`
  ↳ Triggers `useMemo(() => activeTextItems)`
  ↳ Both trigger heavy array `.filter` and `.sort` on `videoTrackItems`
  ↳ Passes filtered arrays to `PreviewPlayer`

### Autosave Flow
User edits media → `setVideoTrackItems`
  ↳ Triggers `useDebounce(videoTrackItems, 2000)`
  ↳ Triggers `saveTimeline` Effect
  ↳ Calls `saveTimeline()` API
  ↳ Executes `setLayersState` synchronously (potential loop if IDs change)

User edits voice blocks → `setCards`
  ↳ Triggers `useDebounce(cards, 2000)`
  ↳ Triggers `saveBlocks` Effect
  ↳ Calls `saveVoiceBlocks()` API

### History Flow
`recordHistory(newCards, newVideoTrackItems)`
  ↳ Pushes to `historyRef.current`
  ↳ Increments `historyIndexRef.current`
  ↳ Side effects (Undo/Redo) read from refs but apply via `setCards`/`setVideoTrackItems`

## 4. Critical Bottlenecks Found
1. **The God State (`videoTrackItems`)**: Every interaction (drag, trim, delete, layer move) mutates the same large array, causing cascaded re-renders across the entire editor.
2. **60fps GC Churn**: `activeVisualLayers` executes `O(N)` mapping and `.sort()` on every `currentTime` update.
3. **Mount/Unmount Race Conditions**: `fetchData` fetches sequentially without `AbortController`.
4. **Memory Leaks**: Polling intervals and Blob URLs (`URL.createObjectURL`) are missing cleanup (`URL.revokeObjectURL` / `clearInterval`).
