# Timeline Drag & Drop Failure Postmortem

## Issue ID
TIMELINE-DRAG-001

## Severity
P1 - Core Editing Workflow Broken

## Date Discovered
2026-06

## Symptoms
The user was unable to:
- Move clips horizontally on the timeline.
- Move clips between tracks.
- Reorder clips.
- Successfully complete drag-and-drop operations.

Observed logs:
```text
[TimelineItem] onDragStart FIRED
[useTimelineDrag] handleDragOver
[TimelineItem] onDragEnd FIRED - Drag Cancelled or Finished
```

Expected logs never appeared:
```text
[useTimelineDrag] handleDrop TRIGGERED
[DROP ZONE] onDrop FIRED
```

This initially suggested a drag-and-drop failure.

## Initial False Leads
Several hypotheses were investigated and ultimately rejected:

### Hypothesis 1
**dnd-kit was intercepting native HTML5 drag events.**
- **Result**: False.
- **Evidence**: Drag events reached timeline drop zones successfully.

### Hypothesis 2
**Autosave caused component remounts during drag.**
- **Result**: False.
- **Evidence**: Drag cancellation occurred even when autosave was inactive.

### Hypothesis 3
**activeVisualLayers became empty and destroyed MediaLayer.**
- **Result**: Partially related to preview behavior but not root cause of drag failure.

## Root Cause
The real issue originated from thumbnail-cover modifications.

A previous feature introduced a "video cover image" system.
During drag/drop creation logic, some assets were incorrectly classified as:
```json
type: "image"
```
instead of:
```json
type: "video"
```

As a result:
- Timeline items were created with incorrect media type.
- Timeline drag handlers processed them inconsistently.
- Browser native drag behavior became unreliable.
- Timeline interactions appeared broken.

## Secondary Architecture Problem
Timeline V2 persistence architecture relies on:
```json
layerId
```
and intentionally removes:
```json
layerIndex
```
during save.

Example:
```javascript
items.map(i => ({
  ...i,
  layerIndex: undefined
}))
```

New clips created by drag/drop were initially receiving:
```json
layerIndex
```
without:
```json
layerId
```

Consequences:
- Clip temporarily appeared valid.
- After autosave it lost track association.
- Moving between tracks became unreliable.
- Some clips became effectively orphaned.

## Fix Applied

### Fix 1
**Restore correct media type detection.**
Changed:
```json
type: "image"
```
Back to:
```json
type: "video"
```
for uploaded videos with generated thumbnails.

### Fix 2
**Inject valid `layerId` during clip creation.**
Example:
```javascript
const targetLayer = layers[targetLayerIndex];
newItem.layerId = targetLayer.id;
```

### Fix 3
**Update move logic to maintain layerId when moving between tracks.**

## Verification Evidence
Successful logs observed:
```text
[useTimelineDrag] handleDrop TRIGGERED
[Timeline] handleValidDrop TRIGGERED
```

Clip start times updated correctly:
```text
start: 0
start: 2.98
start: 4.40
```

State remained intact:
```javascript
videoTrackItems.length = 1
```

Drag-and-drop functionality restored.

## Lessons Learned
1. Never infer media type from thumbnail existence.
2. Video thumbnails must be metadata only.
3. Timeline architecture must rely exclusively on `layerId`.
4. `layerIndex` should be treated as UI-only derived state.
5. Every timeline mutation should preserve `layerId`.
6. Drag/drop diagnostics should remain available behind a debug flag.

## Prevention Checklist
Before merging timeline changes:
- [ ] Verify `type === video` for video assets.
- [ ] Verify `layerId` exists on every TimelineItem.
- [ ] Verify drag/drop logs reach `handleDrop`.
- [ ] Verify autosave preserves layer references.
- [ ] Verify clip survives page refresh.
- [ ] Verify clip can move across tracks.

**Status**: RESOLVED
