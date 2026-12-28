---
name: creative-direction
description: >-
  Guides Muejam Studio's Stage 1 narrative planning, parallel Stage 2 scene design,
  cross-scene continuity contracts, brand-agnostic HSL color progression, configurable
  pacing, and repetition validation. Use when editing CreativeBrainPromptBuilder,
  CreativeBrainService, executable-art-direction, pacing-engine, validator, or
  creative-plan-contract.
---

# Creative Direction & Storytelling

Prevent generated videos from degenerating into disconnected slides by enforcing explicit cross-scene continuity, brand-grounded color progression, format-aware pacing, and compact Stage 2 outputs.

## Stage 1 Narrative & Continuity Anchors

In `src/server/ai/creative-brain/CreativeBrainPromptBuilder.ts` (`Stage1SceneBeatSeed`):
- Every beat carries `{ sceneNumber, title, narrativeRole, objective, durationSec, durationRationale, intensityLevel (1-10), paletteMood, compositionRole, focalAnchor, shotContinuity, incomingBridge, outgoingBridge, copyIntent, assetIntentHint, visualSeed }`.
- Prompt Stage 1 for non-uniform, role-appropriate durations and continuous visual/motion bridges between adjacent beats.
- Keep prompts domain-authentic: gate hardware/infrastructure primitives (`server_rack_lights`, `heat_stress_pulse`) strictly behind `isInfrastructureOrHardwareBrief(input)`.
- Always propagate inferred `brandIdentity`, `availableAssets`, `aspectRatio`, `targetPlatform`, and `creativeIntent` from `CreationJobRunner.ts` before invoking `CreativeBrainService`.

## Parallel Stage 2 & Compact Schema

In `src/server/ai/creative-brain/CreativeBrainService.ts` & `CreativeBrainPromptBuilder.ts`:
- Inject `BRAND IDENTITY` and each beat's neighbor continuity window (`prevBeat` + `nextBeat` + Stage 1 anchors via `allTimedBeats`) into `buildSceneBatchMessages` (and `reviseSingleScene`).
- Execute Stage 2 batches concurrently (`Promise.allSettled`) with isolated per-batch `UsageAccumulator`s, deterministic ascending `sceneNumber` assembly, and partial-failure recovery that checkpoints completed scenes and retries only failed batches.
- Keep Stage 2 JSON compact (`~3.7–4.3 KB/scene`): treat `typography` as canonical, let `hydrateCompactStage2Scene()` mirror `typography` -> `textAndTypography` and synthesize minimal `layeringAndDepth` from `spatialZones` when omitted, and omit `generationPrompt` on `sfx`/`music_stem`/`texture_overlay` assets.
- Validate new Stage 2 outputs with `{ strictExecutableArtDirection: true, strictMotionIntensity: true }` while keeping `validateCreativeProductionPlan` default non-strict for legacy plans.
- Keep `CREATIVE_BRAIN_TARGET_MODEL` and `resolveCreativeBrainModel()` defaults untouched; use `options.modelOverride` only for controlled benchmarking.

## Brand-Agnostic HSL Palette Progression

In `src/lib/creative-brain/compiler/executable-art-direction.ts`:
- Derive per-scene palettes via `deriveScenePaletteFromContinuity()` (pure RGB↔HSL math grounded in `globalPalette`, `brandIdentity`, `contrastMode`, `intensityLevel`, `narrativeRole`, general color-wheel mood cues, and `prevResolvedPalette` hue separation).
- Never add fixture-overfitted regexes or hardcoded single-brand hex tables.
- Preserve `ensureReadableTextContrast(textPrimary, bg, 7)` (`>= 4.5` for `textMuted`) and respect `contrastMode` (`light` vs `dark` vs `mixed_dynamic`) in `resolveSceneSurfaceColors()`.
- Guarantee Scene 1 always has a crisp, sanitized opening hook headline (`deriveOpeningHookHeadline`) and immediate punchy entrance (`pop_in` or `slide_in_up`), even when voiceover is enabled.

## Configurable Pacing & Repetition Guardrails

- Use `allocateSceneDurations()` and `redistributeDurationSlack()` from `src/lib/creative-brain/pacing-engine.ts` — scale hook/body/CTA bounds by `totalDurationSec`, `aspectRatio`, `platform`, `creativeIntent`, and measured voiceover duration (never impose short-form social CTA caps universally, never emit uniform slabs, and never dump surplus slack onto CTA/final scenes).
- Run `detectCrossSceneRepetition(scenes, 0.65)` in `src/lib/creative-brain/validator.ts` to catch near-duplicate `title`, `headline`, `spokenScript`, or `visualConcept` across scenes.
- Populate `durationRationale`, `shotContinuity`, `continuityBridge`, `targetAudience`, and `visualDiversityStrategy` in `src/lib/creative-plan-contract.ts` (`normalizeCreativeBrainPlan`).

## Verification

Run `.\node_modules\.bin\tsc.cmd --noEmit`, `node tests/director/run-creative-plan-contract-test.js`, `node tests/creative-brain/run-p1-executable-art-direction.js`, and `node tests/creative-brain/run-batch2-verification.js`.
