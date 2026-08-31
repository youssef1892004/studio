# Muejam Studio: Canonical Composition Engine Architecture (Phase 1)

## 1. Overview & Objective

The **Composition Engine** establishes the canonical, deterministic source of truth for the Muejam Studio video rendering architecture.

In Phase 1, the existing **Timeline** remains the primary mutable editing state. The Composition Engine acts as a **pure mathematical interpreter and normalizer**, transforming timeline items into an immutable, viewport-independent **Canonical Composition Snapshot** consumed equally by future Preview and Export renderers.

---

## 2. Core Architecture & Boundary

```
[User Interactions / Studio Page]
                │
                ▼
      [Mutable Timeline State]  <── (The Single Authoritative Editing Source)
                │
                ▼ (Pure Function: TimelineNormalizer.normalize)
   [Canonical Composition Snapshot] <── (Immutable, Viewport-Independent, Deterministic)
                │
                ├── [FrameEvaluator.evaluate(frame)] (Playhead Temporal Slicing)
                │
       ┌────────┴────────┐
       ▼                 ▼
[Future Preview]   [Future Export]
 (WebGL/WebGPU)   (FFmpeg/WebCodecs)
```

---

## 3. The 3 Coordinate & Timing Spaces

| Space | Coordinate System | Timing Unit | Responsibility |
| :--- | :--- | :--- | :--- |
| **1. Timeline Space** | Mutable User Edits | Floating-point Seconds | User-facing timeline tracks, drag & drop, trims, and splits. |
| **2. Composition Space (Canonical)** | Absolute Pixel Canvas (`width × height`) | Integer Frames (`0, 1, 2...`) | The single source of truth for all spatial positions, scaling, and z-index ordering. Completely decoupled from browser window or viewport size. |
| **3. Viewport Space (Display)** | Scaled DOM/Canvas CSS Pixels | Browser Display Refresh Rate | Presentation layer only. Scales the composition canvas to fit the user's screen without altering canonical coordinates. |

---

## 4. Canonical Contracts

### A. Coordinate & Transform Convention
- **Origin `(0, 0)`**: Top-left corner of the Composition Canvas.
- **Position `(x, y)`**: Pixel coordinates where the layer's anchor point is placed.
- **Anchor `(anchorX, anchorY)`**: Normalized `[0.0, 1.0]` where `(0.5, 0.5)` is the center of the layer.
- **Scale `(scaleX, scaleY)`**: Scaling factor (1.0 = 100%).
- **Rotation `rotation`**: Clockwise degrees (`0` to `360`).
- **Opacity `opacity`**: Clamped `[0.0, 1.0]`.

### B. Frame Time & Rounding Policy
- Frames are the authoritative atomic unit of time.
- Standard conversion: $\text{frame} = \text{round}(\text{seconds} \times \text{fps})$.
- Available explicit policies:
  - `ROUND_NEAREST`: Standard mathematical rounding with floating-point epsilon.
  - `ROUND_FLOOR`: Safe for start boundaries.
  - `ROUND_CEIL`: Safe for total frame duration allocation.

### C. Layer Identity & Type Preservation
The normalization layer enforces strict semantic preservation for all supported types:
- `video`, `scene` $\rightarrow$ `video` / `scene`
- `image` $\rightarrow$ `image`
- `text` $\rightarrow$ `text`
- `subtitle` $\rightarrow$ `subtitle`
- `voice` $\rightarrow$ `voice`
- `music` $\rightarrow$ `music`
- `audio` $\rightarrow$ `audio`
*No silent type drift is allowed.*

---

## 5. Timeline → Composition Normalization Adapter

`TimelineNormalizer.normalize({ projectId, timelineItems, voiceBlocks, preset, fps })` executes pure, deterministic transformations:
1. Resolves canvas dimensions from the project preset (e.g. `720×1280` TikTok, `1920×1080` YouTube).
2. Converts legacy `(50%, 50%)` percentage coordinates into composition pixels (`width * 0.5, height * 0.5`).
3. Converts floating-point seconds into integer frames.
4. Preserves layer stacking order (`zIndex`).
5. Freezes the resulting snapshot (`Object.freeze`), guaranteeing immutability.

---

## 6. Runtime Validation & Invariants

The `CompositionValidator` validates all snapshots against strict constraints:
- `width > 0` and `height > 0` (integers)
- `fps > 0` (positive finite number)
- `durationFrames >= 0` (integer)
- `endFrame >= startFrame` (no inverted frame ranges)
- `durationFrames === endFrame - startFrame`
- All transform numeric fields are finite (no `NaN`, no `Infinity`).

---

## 7. Future Preview & Export Parity

Because both the future Preview and Export engines will consume the exact same `CanonicalComposition` and `FrameEvaluator` outputs:
- A text layer at `x = 540, y = 1574.4` will render identically in the WebGL live preview and in the final 1080p MP4 export.
- Aspect ratio, typography line-wraps, safe zones, and audio fade curves will have **100% mathematical parity**.
