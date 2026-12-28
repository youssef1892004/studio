---
name: muejam-architecture
description: >-
  Maps Muejam Studio's end-to-end AI video production pipeline, non-negotiable
  architectural boundaries, protected paths, and Graphify-first navigation rules.
  Use when orienting on how briefs become compiled Canvas scenes and editable Native
  Timeline items, or before making cross-module architectural changes.
---

# Muejam Studio Architecture

Muejam Studio transforms a user brief into an editable, broadcast-grade video using a deterministic Canvas 2D renderer and Native Editable Timeline — never a black-box template engine or separate Remotion export renderer.

## Pipeline Stages

1. **Brief & Asset Intake:** `src/lib/creation-chat/chat-helpers.ts` (`buildCreativeBriefFromChat`) -> `src/server/creation-chat/CreationJobRunner.ts` (enriches `brandIdentity`, `availableAssets`, `aspectRatio`, `targetPlatform`, `creativeIntent`).
2. **Stage 1 Macro Direction:** `CreativeBrainPromptBuilder.buildMacroPlanningMessages` -> `CreativeBrainService.generateProductionPlan` emits global concept, color strategy, audio direction, and continuity-linked `sceneBeatSeeds[]`.
3. **Configurable Pacing:** `src/lib/creative-brain/pacing-engine.ts` (`allocateSceneDurations`, `redistributeDurationSlack`) sizes beats by format, platform, intent, and voiceover without uniform slabs or CTA slack dumping.
4. **Stage 2 Parallel Scene Design:** `CreativeBrainService` expands batches of 3 scenes in parallel (`Promise.allSettled`) with Stage 1 neighbor continuity windows, strict executable validation, and isolated partial-failure recovery.
5. **Asset Intelligence:** `src/server/ai/creative-brain/CreativeAssetIntelligenceService.ts` resolves user uploads, product visuals, audited stock, FLUX.2 plates, voiceover, music, and SFX.
6. **Art Direction & Scene Compilation:** `executable-art-direction.ts` + `typography-director.ts` + `AssetVisualSynthesizer.ts` + `AIMotionDirectorEngine.ts` -> `SceneCompiler.ts` builds editable `MotionGraphicsDocument` scenes and a single-pass stitched `masterDocument`.
7. **Native Timeline & Preview/Export:** `timeline-materializer.ts` -> `TimelineNormalizer` (`src/lib/composition/normalizer.ts`) -> Canvas Preview (`MotionGraphicsLayerRenderer.tsx` / `MotionGraphicsPreviewFrame.tsx`) and WebGPU/WebCodecs Export (`webgpu-compositor.ts`, `webcodecs-exporter.ts`) share `DeterministicMotionGraphicsCanvasRenderer`.
8. **QA & Critic:** `validator.ts`, `CompositionValidator.ts`, `PreRenderSceneReviewer.ts`, `AudioExportQualityGate.ts`, `PostRenderVisualReviewer.ts`, and `TargetedSceneCorrector.ts`.

For exact TypeScript interfaces and cross-module handoffs, read [pipeline-contracts.md](./references/pipeline-contracts.md).

## Non-Negotiable Constraints

- **Single Renderer & Editability:** Keep Canvas 2D (`DeterministicMotionGraphicsCanvasRenderer`) as the single source of truth across live Preview and Export, and keep every timeline element individually editable (`MotionElement[]`). Do not replace Canvas with Remotion or introduce a second renderer.
- **No Static Preset Catalog:** Never collapse AI direction into fixed layout templates or fixture-specific regex hacks.
- **Backward Compatibility:** New fields on `CreativeProductionPlan`, `CreativeScenePlan`, `MotionGraphicsDocument`, and `CanonicalLayer` MUST be optional so legacy saved plans (e.g. `tests/fixtures/cp_v1_mxcr30by_6fa6fe4f.json`) validate, compile, and render cleanly.
- **Model & Audio Policies:** Do NOT change `CREATIVE_BRAIN_TARGET_MODEL` / `resolveCreativeBrainModel()` defaults without an approved live benchmark; keep voiceover default gain at `1.0` in `SceneCompiler.ts`.
- **Zero Paid Calls in Tests:** Automated verification must run 100% offline with `globalThis.fetch` hard-blocked unless the user explicitly approves a live smoke run.
- **Protected Paths (DO NOT TOUCH unless explicitly requested):** `src/app/*/admin/`, `src/app/api/admin/`, `src/app/api/payments/`, `src/server/payments/`, `src/components/payments/`, `src/app/[locale]/checkout/`, `src/app/[locale]/payment-success/`, billing rules, and DB migrations/schemas.

## Code Navigation (Graphify First)

- Check `graphify-out/graph.json` before broad raw searches: use `graphify def NAME`, `graphify callers NAME`, `graphify importers FILE`, or `graphify query "<topic>"`.
- Run `graphify update .` (AST-only, zero API cost) after modifying code files.

## Verification

- TypeScript gate: `.\node_modules\.bin\tsc.cmd --noEmit` (0 errors).
- Full offline regression suite: `npm run test:offline`.
- Sibling skills cover deep implementation details: `creative-direction`, `asset-intelligence`, `arabic-motion-typography`, `canvas-motion-engine`, `native-timeline-integrity`, and `video-production-qa`.
