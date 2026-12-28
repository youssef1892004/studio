---
name: asset-intelligence
description: >-
  Guides Muejam Studio's asset sourcing, stock query decomposition, Vision rubric
  verification, grounded fallback hierarchy, and provider dependency injection. Use
  when editing CreativeAssetIntelligenceService, AssetRankingEngine, PixabayProvider,
  DeepInfraVisionProvider, DeepInfraImageProvider, or SceneRequiredAsset resolution.
---

# Asset Intelligence & Product Grounding

Prevent stock rejection loops, duplicate candidate evaluations, irrelevant stock matches, and empty black scenes by separating semantic core intent from compositor-synthesized effects and enforcing a strict grounded fallback chain.

## 4-Layer Asset Intent Decomposition

When turning a `SceneRequiredAsset` (`src/lib/creative-brain/types.ts`) into search queries and Vision checks (`CreativeAssetIntelligenceService.ts`, `AssetRankingEngine.ts`):
1. **Core Semantic Subject & Action (`assetIntent.coreSubjectAction`):** Concrete literal subject/action searchable in stock libraries (e.g., `"person holding smartphone dark desk"`, `"editor hands typing"`). Drive stock queries strictly from this layer — strip compound metaphors and renderer FX words.
2. **Renderer-Synthesizable Effects (`assetIntent.synthesizableFx`):** Glows, volumetric light rays, golden ripples, particle fields, light ribbons, neon streaks. Handled by `AIMotionDirectorEngine` / `procedural-fx-canvas.ts` — NEVER required in stock queries or Vision acceptance.
3. **Composition & Framing (`assetIntent.framingAngle`):** Shot scale, orientation (`9:16` vs `16:9`), screen-facing vs back-of-device angle, and `negativeSpaceZone`. Enforced in ranking and Vision rubric.
4. **Optional Aesthetics (`assetIntent.optionalAesthetics`):** Warm/cool lighting mood and texture. Soft ranking bonus only — never a hard rejection trigger.

## Query Ladder & Deduplicated Vision Verification

- **Progressive Query Ladder:** Run Tier 1 (`coreSubject + framing`, target orientation video) -> Tier 2 (`coreSubject`, video with `orientation='all'` if portrait starved) -> Tier 3 (`coreSubject`, image) before declaring stock exhausted. Avoid premature `rawItems >= 8` cutoffs that starve later query tiers.
- **Per-Job Verdict & Rejection Cache:** Track `rejectedStockIds` and `visionAuditCache: Map<candidateId:coreSubjectHash, VisionRubricResult>` across passes and scenes so the same candidate is never downloaded or Vision-audited twice.
- **Calibrated Multi-Axis Vision Rubric (`DeepInfraVisionProvider.ts`):** Score `subjectMatch (0–10)`, `framingAngleMatch (0–10)`, `cleanlinessNoTextWatermark (0–10)`, `moodFit (0–10)`, and `hardBlockers[]`, explicitly instructing Vision NOT to reject usable footage for missing compositor-added FX/text.
- **No Silent Fail-Open:** Never blindly accept an unverified stock candidate on Vision error; either require high deterministic `coreSubject` match or advance cleanly to the next fallback tier.
- **Explainable Provenance:** Persist factor breakdown and `fallbackTier` on asset bindings/provenance for debugging and QA.

## Grounded Fallback Hierarchy

Always resolve visuals in strict priority order so scenes stay domain-authentic and never end up visually empty:
1. **User-Uploaded Media:** Auto-ground uploaded `ui_screenshot`, `product_image`, `main_footage`, and transparent `brand_logo` via Vision analysis role/tags (Pass 1).
2. **Product UI / Device Mockup Composition:** Route `ui_screen` / `product_visual` scenes to `AssetVisualSynthesizer.ts` (`browser_window` / `mobile_phone`) hosting real user screenshots or sanitized `uiShowcaseCards` — never hallucinate UI text via FLUX.2 or replace software with unrelated stock.
3. **Audited Stock Video / Image:** Clean Pixabay (and provider-agnostic `IStockMediaProvider` interface) passing rubric thresholds with zero cross-scene duplicate URLs.
4. **Brief-Authentic FLUX.2 Plate:** Text-free English prompt grounded in the brief's actual domain (zero hardcoded server-rack/infrastructure contamination; never bind a failed Vision-audited plate silently).
5. **Clean Procedural / Typography Substrate:** Domain-authentic palette + sanitized typography/cards via `AssetVisualSynthesizer.ts`.

## Offline Testing & Dependency Injection

- Support optional provider overrides (`stockProvider`, `imageProvider`, `visionProvider`) in `CreativeAssetIntelligenceService.resolveAndCompilePlan()` so automated tests run deterministically with zero paid API calls and `globalThis.fetch` hard-blocked.
- Verify no single-scene regressions with `.\node_modules\.bin\tsc.cmd --noEmit` and `npm run test:offline`.
