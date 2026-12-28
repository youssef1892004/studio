---
name: canvas-motion-engine
description: >-
  Deterministic Canvas 2D motion choreography, easing/spring physics, parent-child
  transform inheritance, camera rigs, and unified Preview/Export transition parity
  for Muejam Studio. Use when editing evaluator.ts, canvas-renderer.ts,
  transition-evaluator.ts, AIMotionDirectorEngine.ts, LayerRenderer.tsx,
  WebGPUCompositor, or WebCodecsExporter.
---

# Canvas Motion Engine

Muejam Studio renders every AI-directed and user-edited motion scene through a single deterministic Canvas 2D engine (`DeterministicMotionGraphicsCanvasRenderer`). Do **not** introduce Remotion or a second renderer.

## Core Invariants

1. **Pure Time-Based Evaluation (`src/lib/motion-graphics/evaluator.ts`):**
   - `evaluateMotionSceneAtTime(doc, timeSec, width, height)` must be a pure function of `(doc, timeSec)`. Never depend on wall-clock time, `requestAnimationFrame` deltas, or mutable render-frame state.
   - Frame parity between live Preview (`LayerRenderer.tsx`) and final Export (`webgpu-compositor.ts` / `webcodecs-exporter.ts`) relies on both paths calling the same evaluator and renderer with exact timestamps.
2. **Damped Spring & Curve Physics:**
   - Use `evaluateSpring(progress, config)` (`stiffness`, `damping`, `mass`, `velocity`) and `easeOutExpo` for kinetic entrances/exits.
   - Never jump elements from off-screen or teleport opacity; slides travel continuous pixel trajectories and respect `initialOpacity` (e.g., `0.94–1.0` for Scene 1 opening hook).
3. **Non-Clobbering Keyframes (`composeMode: 'delta'`):**
   - Beat pulses and accent keyframes (`brand_logo_hero`, `proofBeat`, `elasticBeat`, `glitchBeat`) must set `composeMode: 'delta'` with `scaleMultiplier` / `opacityMultiplier` so they multiply onto entrance/exit curves instead of overwriting them.
   - Respect `kf.timeSpace`: `'local'` keyframes evaluate relative to `element.startTime`; document-space keyframes shift when `timeline-materializer.ts` normalizes clip offsets.
4. **Coordinated Group & Parent-Child Motion (`parentId` + `motionGroup`):**
   - Children linked via `parentId` inherit parent translation, scale, rotation, and opacity (including parent exits). Never attach duplicate `animation.exit` to a `parentId` child.
   - Use `motionGroup` (`id`, `staggerDelaySec`) for coordinated device frames (`exec_browser_window_*`, `exec_mobile_phone_*`) and telemetry callout cards (`callout_card_*` -> `callout_counter_*`, `callout_caption_*`).
5. **Unified Transition Parity (`src/lib/composition/transition-evaluator.ts`):**
   - Both Preview (`LayerRenderer.tsx`) and Export (`webgpu-compositor.ts`) must evaluate `transitionIn` and `transitionOut` through `evaluateLayerTransition(...)` (supporting `cross_dissolve`, `fade_black`, `wipe_left/right/up/down`, `slide_*`, `zoom_*`).
   - Suppress redundant full-screen `fx_trans_*` overlays on standalone materialized Native Timeline scenes so paired clip transitions own every cut cleanly.
6. **Camera Rig & Parallax Overscan:**
   - `evaluateCameraRigAtTime` and `computeLayerCameraTransform2D` drive unified scale/pan/tilt on Layer 0 media and Layer 1 motion overlays.
   - Maintain overscan (`scale >= 1.0 + |pan|`) so camera drift never exposes black canvas edges.
7. **Scene 1 Opening & Ambient FX Legibility (`AIMotionDirectorEngine.ts`):**
   - Scene 1 (`sceneNumber === 1`) must present visible focal elements and hook headline at `t = 0.0s` (`startTime = 0`, `initialOpacity >= 0.94`, no `fade_in` from `0`).
   - Confine ambient `procedural_fx` (`data_streams`, `volumetric_light_rays`, `network_expansion`) outside headline/subtext vertical bands (`computeProceduralFxBand`) with `zIndex <= 6` (or cap opacity `<= 0.18` if full-bleed).
   - Every Canvas 2D draw path must remain compatible with `SoftwareCanvas2DContext` (`tests/motion-graphics/software-canvas-2d.ts`) for deterministic offline pixel verification.

## Verification Checklist

- Run `.\node_modules\.bin\tsc.cmd --noEmit` (0 errors).
- Run `node tests/motion-graphics/run-canvas-renderer-parity-test.js` and `node tests/motion-graphics/run-batch1-verification.js`.
- Verify S1 `t = 0.0s` visibility, zero duplicate child exits, and paired Layer 0 + Layer 1 transition parity at cut frames.
