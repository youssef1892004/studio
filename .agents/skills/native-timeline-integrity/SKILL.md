---
name: native-timeline-integrity
description: >-
  Native Editable Timeline materialization, canonical layer normalization, audio
  ducking/looping parity, undo/redo history, metadata compaction lockstep, and
  CAS persistence invariants for Muejam Studio. Use when editing
  timeline-materializer.ts, normalizer.ts, AudioCurveEngine, Timeline.tsx,
  audio-pipeline.ts, useEditorHistory.ts, or creative-metadata-compactor.ts.
---

# Native Timeline Integrity

Every AI-generated production must land on Muejam Studio's Native Editable Timeline as standard, independently editable items—never flattened videos or opaque HTML blobs.

## Core Invariants

1. **Preserve Individual Element Editability:**
   - Keep every scene's `MotionGraphicsDocument.elements` (`MotionElement[]`) intact with `SUPPORTED_MOTION_ELEMENT_TYPES` so users can select, move, restyle, or retime any headline, card, counter, or device-frame sub-element.
   - Never extract `parentId`-linked or device-framed elements (`exec_product_media_*`, `exec_*`) out of Layer 1 onto Layer 0 in `resolvePrimaryExternalVisualElement`.
   - Do **not** compile or persist `compiledHtml` / `compiledCss` / `compiledJs` blobs on materialized Native Timeline `scene` items.
2. **Paired Transitions & Camera Rig Propagation (`timeline-materializer.ts` + `normalizer.ts`):**
   - Emit paired `transitionOut` (Scene N) and `transitionIn` (Scene N+1) with matching `fromClipId` / `toClipId` on **both** Layer 0 (`visualItem`) and Layer 1 (`motionSceneItem`).
   - Propagate scene `cameraRig` (shifted by `-normalizeShift`) onto Layer 0 (`visualItem.metadata.cameraRig`, `motionVidItem.metadata.cameraRig`) and Layer 1 (`overlayDoc.metadata.cameraRig`, `motionSceneItem.metadata.cameraRig`).
   - `TimelineNormalizer.normalize` (`src/lib/composition/normalizer.ts`) must copy `cameraRig` onto `CanonicalLayer.cameraRig` and map `transitions.in` / `transitions.out` faithfully.
   - Whenever `normalizeShift > 0`, shift `el.startTime`, non-local `el.keyframes[].time`, `beatTimesSec`, and `cameraRig` segments back to `0`-relative clip time.
3. **Preview & Export Audio Parity (`AudioCurveEngine`):**
   - Live Preview (`Timeline.tsx`) and final Export (`audio-pipeline.ts`) must evaluate music ducking under voiceover and background music looping via the same `AudioCurveEngine` math.
   - Preserve voiceover default gain at `1.0` in `SceneCompiler.ts` unless explicitly changed by an approved audio spec; snap transition SFX cues near scene end to `effectiveDurationSec - transitionDur * 0.5`.
4. **Undo/Redo & Persistence Compaction Lockstep:**
   - `useEditorHistory` `pushState` must preserve `aiMetadata` and scene `metadata` across undo/redo transitions.
   - `SceneCompiler.compileProductionPlan` builds `masterDocument` via `stitchMasterDocumentFromCompiledScenes` (`src/lib/persistence/creative-metadata-compactor.ts`) so compaction strips redundant master copies only when `areMasterDocumentsEquivalent` is exact.
   - `shiftElementToMasterOffset` must prefix `id`, `parentId`, and `motionGroup.id` with `idPrefix`, and avoid attaching duplicate exits to `parentId` children.
   - Maintain CAS (`version` / HTTP `409`) conflict reconciliation and non-silent save failure recovery.
5. **Backward Compatibility:**
   - Legacy saved plans (`tests/fixtures/cp_v1_mxcr30by_6fa6fe4f.json`) and pre-Batch 3 projects must compile, materialize, compact, and hydrate without throwing or losing scenes.

## Verification Checklist

- Run `node tests/creative-brain/run-creative-brain-timeline-integration.js`.
- Run `node tests/persistence/run-persistence-stabilization-p0.js`.
- Run `node tests/creative-brain/run-p1-executable-art-direction.js` and `node tests/creative-brain/run-batch3-verification.js`.
