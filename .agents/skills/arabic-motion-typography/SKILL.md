---
name: arabic-motion-typography
description: >-
  Guides Muejam Studio's Arabic/RTL Canvas text rendering, bidi isolation, font
  preflighting, responsive 9:16/16:9 typography layout, display-copy sanitization,
  and editable product/device mockup compositions. Use when editing canvas-renderer,
  typography-director, copy-sanitizer, font-preflight, TimingAndMotionMapper, or
  AssetVisualSynthesizer.
---

# Arabic Motion Typography & Product UI Showcase

Guarantee crisp, broadcast-legible Arabic RTL, English LTR, and mixed-bidi typography plus individually editable product showcase mockups across both Preview and Export on the Canvas 2D renderer.

## Arabic / RTL Canvas Rendering Invariants

In `src/lib/motion-graphics/canvas-renderer.ts` (`renderText`) and `src/lib/motion-graphics/font-preflight.ts`:
- **Direction & Alignment:** Set `ctx.direction = element.direction` (`'rtl'` whenever Arabic characters `[\u0600-\u06FF]` are present or plan direction is `'rtl'`), and right-align non-center RTL text.
- **Zero Letter Spacing on Arabic:** Always enforce `letterSpacing = 0` on Arabic runs — positive letter-spacing breaks cursive glyph joining in Canvas 2D.
- **Bidi Isolation:** Wrap embedded Latin/numeric tokens (`Muejam V3`, `380ms`, URLs, metrics) in Unicode directional isolates (`\u2066...\u2069` / LRI–PDI) so mixed Arabic+English lines preserve natural reading order.
- **Font Preflight Parity:** Preload required Google Fonts (`Cairo`, `IBM Plex Sans Arabic`, `Inter`, `JetBrains Mono`, `Space Grotesk`) via `ensureDocumentFontsReady()` before both Canvas Preview (`MotionGraphicsLayerRenderer.tsx`, `MotionGraphicsPreviewFrame.tsx`) and Export (`webcodecs-exporter.ts`), quoting multi-word font families cleanly in `compiler.ts`.
- **Zero-Jump Word/Typewriter Reveal:** Compute full wrapped line layout from the complete target string first, then slice revealed word tokens (never mid-word character slicing for Arabic) so line 1 never jumps vertically as subsequent lines wrap.
- **`highlightWords` & Overflow Guard:** Render targeted pill highlights strictly on matching `highlightWords` tokens (never full-line washes), shrink-to-fit font size when wrapped text exceeds box height, and clip inside the element's bounds (`ctx.clip()`) so zero pixels spill outside cards.

## Copy Sanitization (Zero Metadata Leaks)

In `src/lib/creative-brain/compiler/copy-sanitizer.ts`:
- Pass ALL user-visible copy (`headline`, `supportingCopy`, `callout`, `uiShowcaseCards`, `brand_wordmark`) through `sanitizeDisplayCopy()`.
- Strictly forbid internal planning fields from rendering onscreen: never inject `timingBeats[].target`, `timingBeats[].action`, raw `scene.objective`, `progressionBeats[].cognitiveGoal`, `callout.purpose` instructions, or hardcoded English fallback strings (`"Beat 01"`, `"Tap & Trigger"`) into rendered text elements.

## Responsive Typography Director & Safe Zones

In `src/lib/creative-brain/compiler/typography-director.ts` and `TimingAndMotionMapper.ts`:
- Scale fonts via `computeResponsiveFontScale(canvasW, canvasH)` anchored to `min(canvasW, canvasH) / 1080` so 9:16 portrait headlines render at `62–82px` (subtext `28–36px`) instead of shrinking by `canvasW / 1920`.
- Enforce platform safe margins via `computeSafeMargins()` (9:16: top `10%`, bottom `14%`, sides `7%`; 16:9: `6%` all sides) and emit a contrast `backingScrim` pill whenever text sits over media backdrops.
- Keep `resolvePlacementBox` direction-aware (`direction?: 'rtl' | 'ltr'`) and aspect-ratio-safe so portrait text never collides with canvas edges.

## Editable Product & Device Mockup Compositions

In `src/lib/creative-brain/compiler/AssetVisualSynthesizer.ts`:
- Emit ONLY `SUPPORTED_MOTION_ELEMENT_TYPES` (`card`, `shape`, `image`, `video`, `text`, `badge`, `progress_bar`, `divider`, `waveform`) linked with `parentId` + `motionGroup` so every bezel, screenshot, spotlight ring, and callout pin stays individually editable on the Native Timeline.
- Choose `browser_window` for 16:9 / landscape `boundProductAsset` and `mobile_phone` (with dynamic island & home indicator) for 9:16 / portrait `boundProductAsset`; fall back to sanitized `uiShowcaseCards` when no screenshot is uploaded.
- Reserve `occupiedTextBoxes` via `resolveFocalRegionAvoidingOccupied()` so device frames never collide with headlines or subtext.

## Verification

Run `.\node_modules\.bin\tsc.cmd --noEmit`, `node tests/motion-graphics/run-batch1-verification.js`, and `node tests/creative-brain/run-batch3-verification.js`.
