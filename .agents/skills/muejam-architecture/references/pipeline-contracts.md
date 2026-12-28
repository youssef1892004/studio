# Muejam Studio Pipeline Module Contracts

Reference map of canonical data contracts across the Creative Brain, Asset Intelligence, Scene Compiler, and Native Timeline layers.

## 1. Brief Intake -> Creative Brain (`CreativeBriefInput`)

- **Defined in:** `src/lib/creative-brain/types.ts`
- **Built by:** `src/lib/creation-chat/chat-helpers.ts` (`buildCreativeBriefFromChat`) and merged unconditionally in `src/server/creation-chat/CreationJobRunner.ts` (`runCreativeAnalysisJob`).
- **Key fields:**
  - `brief`, `targetAudience`, `videoPurpose`, `creativeIntent?`, `language`, `durationSec`, `platform`, `targetPlatform?`, `aspectRatio`
  - `brandIdentity?`: `{ brandName, websiteUrl, tagline, toneOfVoice, primaryColor, secondaryColor, accentColor, logoUrl, mustInclude, avoid }`
  - `availableAssets?`: pre-uploaded user media with vision-inferred roles (`brand_logo`, `ui_screenshot`, `product_image`, `main_footage`, etc.)

## 2. Stage 1 Macro -> Pacing Engine -> Stage 2 (`Stage1SceneBeatSeed`)

- **Defined in:** `src/server/ai/creative-brain/CreativeBrainPromptBuilder.ts`
- **Continuity anchors per beat:**
  - `sceneNumber`, `title`, `narrativeRole`, `objective`, `durationSec`, `durationRationale?`, `visualSeed`
  - `intensityLevel?` (`1..10`), `compositionRole?`, `focalAnchor?` (`'left' | 'right' | 'center' | 'top' | 'bottom'`), `shotContinuity?` (`'continuous' | 'new_visual' | 'transition'`)
  - `paletteMood?`: `{ backgroundMood, primaryHex?, accentHex?, contrastMode? }`
  - `incomingBridge?`, `outgoingBridge?`, `copyIntent?`: `{ headlineRole, keyMessage }`, `assetIntentHint?`
- **Pacing handoff (`src/lib/creative-brain/pacing-engine.ts`):**
  - `allocateSceneDurations(beats, { totalDurationSec, aspectRatio, platform, creativeIntent, language, hasVoiceover })` -> `{ durationsSec, rationales, ctaMaxSec, uniformSlabPrevented }`
  - `redistributeDurationSlack(currentDurationsSec, roles, targetTotalSec, config?)` -> distributes surplus across core narrative/demo/proof beats, never dumping onto CTA/last scene.

## 3. Stage 2 Scene Plan -> Normalization (`CreativeScenePlan` & `CreativePlanContract`)

- **Defined in:** `src/lib/creative-brain/types.ts`, hydrated in `CreativeBrainService.ts` (`hydrateCompactStage2Scene`), validated in `src/lib/creative-brain/validator.ts`, normalized in `src/lib/creative-plan-contract.ts` (`normalizeCreativeBrainPlan`).
- **Canonical executable fields (strictly required on new Stage 2 outputs, optional on legacy plans):**
  - `scenePalette`: `{ background, surface, primary, secondary, textPrimary, accent?, textMuted? }`
  - `visualExecutionMode`: `'typographic_hero' | 'editorial_ui_showcase' | 'ai_art_plate_with_typography' | 'data_story_cards' | 'stock_footage_broll' | 'brand_lockup_reveal'`
  - `layoutArchetype`: `'centered_hero' | 'split_editorial' | 'layered_glass_cards' | 'product_showcase' | 'kinetic_type' | 'brand_lockup'`
  - `typography`: `{ headline?, supportingCopy?, highlightWords?, hierarchy, entryAnimation, placement }` (deterministically mirrored into `textAndTypography` when Stage 2 omits duplicate fields)
  - `continuityBridge?`: `{ incomingBridge?, outgoingBridge?, focalAnchor?, intensityLevel?, relationshipToPrevious?, relationshipToNext?, shotContinuity? }`
  - `uiShowcaseCards?`: `Array<{ title: string; subtitle?: string; badge?: string }>` (audience-facing product copy)
  - `requiredAssets[].assetIntent?`: `{ coreSubjectAction, synthesizableFx?, framingAngle?, optionalAesthetics? }`
  - `animationInstructions.motionPrimitives[].intensity`: normalized to `[0.1, 1.0]` (`normalizeMotionPrimitiveIntensity`)

## 4. Executable Art Direction -> Typography & Visual Synthesis -> SceneCompiler

- **`executable-art-direction.ts`:**
  - `resolveExecutablePlanArtDirection(plan, options?)` -> `Map<sceneId, ExecutableSceneArtDirection>` containing `scenePalette`, `resolvedPalette`, `contrastMode`, `visualExecutionMode`, `layoutArchetype`, `typography`, `neighborContinuity`.
  - `deriveScenePaletteFromContinuity(...)` (brand-agnostic HSL progression), `resolveSceneSurfaceColors(..., contrastMode?)`, `ensureReadableTextContrast(fg, bg, minRatio)`.
- **`typography-director.ts`:**
  - `computeResponsiveFontScale(canvasW, canvasH)` (`min(W, H) / 1080`), `computeSafeMargins(canvasW, canvasH)`, `planSceneTypography(input)` -> `{ headline?, supporting?, safeMargins, occupiedBoxes }` with `copy-sanitizer.ts` enforcement and media `backingScrim`.
- **`AssetVisualSynthesizer.ts`:**
  - `synthesizeExecutableLayoutElements({ ..., boundProductAsset?, occupiedTextBoxes })` -> individually editable `MotionElement[]` (`browser_window`, `mobile_phone`, `layered_glass_cards`, `split_editorial`, `centered_hero`) linked via `parentId` + `motionGroup`.
- **`AIMotionDirectorEngine.ts` & `SceneCompiler.ts`:**
  - `compileProductionPlan` compiles each scene once with `(prevScene, currScene, nextScene, isFinalScene)` continuity and stitches `masterDocument` via `stitchMasterDocumentFromCompiledScenes` (matching `creative-metadata-compactor.ts` bit-for-bit).

## 5. Timeline Materialization -> Preview / Export

- **`timeline-materializer.ts`:** Splits each compiled scene into Layer 0 media (`visualItem`), optional Layer 1 video overlay, Layer 1 editable `scene` item (`motionGraphics`, zero `compiledHtml`/`Css`/`Js` persistence bloat), and Layer 2+ audio (`voice`, `sfx`, `music`), emitting paired `transitionOut`/`transitionIn` and propagating `cameraRig` across both Layer 0 and Layer 1.
- **`normalizer.ts` -> `transition-evaluator.ts` + `evaluator.ts` + `canvas-renderer.ts`:** Single deterministic frame evaluation shared by Preview (`LayerRenderer.tsx`, `MotionGraphicsLayerRenderer.tsx`) and Export (`webgpu-compositor.ts`, `webcodecs-exporter.ts`), paired with `AudioCurveEngine` (`audio-curves.ts`) shared by `Timeline.tsx` and `audio-pipeline.ts`.
