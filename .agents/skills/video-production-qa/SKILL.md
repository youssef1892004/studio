---
name: video-production-qa
description: >-
  Zero-cost offline verification, visual frame capture, Video Quality Lab checks,
  model benchmark disclaimers, and regression gate discipline for Muejam Studio.
  Use when validating renderer, compiler, pacing, typography, or timeline changes,
  or running tests and quality audits.
---

# Video Production QA

Follow a strict evidence-first gate: never claim a visual, motion, or persistence fix works without running the deterministic offline suites and separating pre-existing failures from new regressions.

## Core Verification Discipline

1. **Zero Paid API Calls by Default:**
   - Never run live external LLM, TTS, stock, or image-generation runners (`run-creative-brain-test.js`, `run-v4-pro-verification.js`, `run-asset-intelligence-phase3.js`, `verify-real-*`) without explicit user approval.
   - Offline tests must hard-block `fetch` (or inject deterministic mock providers) and make `0` production DB mutations.
2. **Standard Offline Regression Gate:**
   - Type safety: `.\node_modules\.bin\tsc.cmd --noEmit` (must be `0` errors).
   - Full offline suite: `npm run test:offline` (all registered offline suites must pass `100%`).
   - Targeted feature suites:
     - `node tests/motion-graphics/run-canvas-renderer-parity-test.js`
     - `node tests/motion-graphics/run-batch1-verification.js`
     - `node tests/creative-brain/run-batch3-verification.js`
     - `node tests/creative-brain/run-p1-executable-art-direction.js`
     - `node tests/creative-brain/run-creative-brain-timeline-integration.js`
     - `node tests/persistence/run-persistence-stabilization-p0.js`
3. **Separate Pre-Existing Failures From New Regressions:**
   - Never delete, skip, or paper over pre-existing failing tests. Report their status separately with exact file/line cause:
     - `run-creative-quality-and-engine-selector.js`: intentional VO `volume: 1.0` policy assertion.
     - `run-scene-compiler-test.js`: model ID (`deepseek-flash` vs `deepseek-v4-pro`) & external fixture path.
     - `run-motion-direction-phase4.js`: external brain fixture path.
4. **Honest Renderer & Benchmark Reporting:**
   - Distinguish `SoftwareCanvas2DContext` deterministic pixel captures (which rasterize shapes, text, and procedural FX with placeholder external media) from real-browser WebCodecs / DOM rendering.
   - For `Video Quality Lab` (`Playwright` + `ffmpeg-static` + `ffprobe-static`), verify package presence before invoking; do **not** install packages without approval.
   - When reporting `run-model-benchmark.js`, explicitly state whether results are offline fixture replay vs live API calls; never recommend changing `CREATIVE_BRAIN_TARGET_MODEL` without live benchmark evidence.
5. **Visual & Scope Audit Checklist:**
   - Confirm BEFORE vs AFTER frame metrics (Scene 1 `t = 0.0s` visible focal + headline, cut-frame transitions across Layer 0 + Layer 1, S4 FX band isolation, Arabic 9:16 font scale & RTL alignment, 16:9/9:16 device mockups, compile/materialize/render `ms/frame`).
   - Audit `git status --short` to confirm zero unintended touches to `admin/`, `payments/`, `checkout/`, billing, DB migrations, VO gain `1.0`, or model selection policy.
   - Refresh AST graph with `graphify update .` after code edits.
