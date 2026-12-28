# Muejam Studio — Export Architecture & Logic Reference

> This document is the single technical reference for how **Muejam Studio** exports videos end-to-end: architecture, data flow, encoding math, performance optimizations, device scaling (weak laptop → RTX desktop), and safety invariants.

---

## 1. End-to-End Pipeline

1. **UI & Presets** (`src/components/studio/ExportModal.tsx`, `src/lib/export-presets.ts`)
   - Supports `720p`, `1080p`, `2k`, `4k` (`3840×2160`), FPS `24–60`, quality `fast` / `balanced` / `pro`, codec `H.264` / `HEVC (H.265)` / `VP9`, audio bitrate `128k–192k`.
   - Even dimensions computed by `resolveExportDimensions` in `src/components/studio/studio-page/utils/exportPlan.ts`.
2. **Orchestrator Hook** (`src/components/studio/studio-page/hooks/useExportActions.ts`)
   - Enforces readiness gate, brand consistency guard, and watermark/outro entitlements (`canUserRemoveWatermark`).
   - Probes `ExportAccelerationDetector.detectCapabilities()` to pick WebCodecs (`HIGH_PERFORMANCE` / `BALANCED`) or FFmpeg WASM (`COMPATIBILITY`).
   - Strictly handles `EXPORT_CANCELLED` (`gpuError?.details?.code ?? gpuError?.code`) without triggering FFmpeg fallback.
3. **Keep-Alive Engine** (`src/lib/composition/export-keepalive.ts`)
   - Requests **Screen Wake Lock** (`navigator.wakeLock.request('screen')`) and re-acquires on `visibilitychange`.
   - Provides an **inline Blob Web Worker timer** so hidden tabs do not throttle backpressure sleeps to 1000ms.
   - Plays an inaudible Web Audio keep-alive (`gain = 0.00001`) to prevent tab throttling/discard.
4. **Accelerated Exporter** (`src/lib/composition/webcodecs-exporter.ts`)
   - **Smart Perceptual VBR Bitrate**: `base1080p30 * clamp(pow(areaRatio, 0.78), 0.45, 3.5) * (fps > 45 ? 1.25 : 1.0) * (isHevc ? 0.62 : 1.0)` with `bitrateMode: 'variable'` (graceful retry without `bitrateMode` if driver rejects VBR).
   - **HEVC (H.265) with automatic H.264 fallback**: Probes `hvc1`/`hev1` candidates matching resolution level; transparently falls back to `avc1` when unsupported.
   - **Device-Adaptive Queue**: `maxEncodeQueue = 12` (strong GPU), `6` (WebCodecs without WebGPU), `3` (software encoder / weak CPU).
   - **Event-driven backpressure**: Wakes on `encoder.ondequeue` or unthrottled Worker timer; checks cancellation, encoder state, and a **15s stall watchdog**.
   - **Streaming Muxing**: Starts `TrustedMP4Muxer` before the frame loop and streams every `EncodedVideoChunk` via `enqueueVideoChunk()` instead of buffering all chunks in RAM.
5. **Compositor & Text Caching** (`src/lib/composition/webgpu-compositor.ts`)
   - Draws video (`VideoLayerStreamManager`), images (`ImageBitmap`), motion graphics, transitions, camera rigs, text/subtitles, and watermark/outro onto `OffscreenCanvas`.
   - **`textRasterCache`**: Static text/subtitle layers (no word-sync animation) are rasterized once onto a padded `OffscreenCanvas` and blitted with `drawImage` on subsequent frames; expired entries evicted lazily.
6. **Video Stream Manager** (`src/lib/composition/video-stream-manager.ts`)
   - Reuses Mediabunny `samplesAtTimestamps` decoder per clip with 1-frame lookahead.
   - Enforces a **15s per-frame decode timeout** and closes all pending/late `VideoSample`s on timeout, close, or disposal.
7. **Streaming MP4 Muxer** (`src/lib/composition/trusted-mp4-muxer.ts`)
   - Supports both `avc` (H.264) and `hevc` (H.265) tracks + `aac` audio using Mediabunny.
   - Ordered write chain (`enqueueVideoChunk` / `drainVideoQueue`) guarantees strict chunk order.
8. **Audio & Validation** (`audio-pipeline.ts`, `export-output-validator.ts`)
   - Mixes placed audio tracks, encodes AAC-LC, finalizes MP4, and validates container structure before download.

---

## 2. Bitrate & File Size Comparison (8-min 2K 60fps `pro`)

| Strategy | Target Bitrate | Est. Size |
| :--- | :--- | :--- |
| Old flat H.264 | `~17.8 Mbps` | `~1,068 MB` |
| New smart VBR H.264 | `~10.2 Mbps` | `~610 MB` (~43% smaller) |
| New smart VBR HEVC (H.265) | `~6.3 Mbps` | `~380 MB` (~64% smaller) |

---

## 3. Future High-Leverage Improvements

- **Disk-backed Streaming (`StreamTarget` / File System Access API / OPFS)** for near-zero RAM on 10GB+ 4K exports.
- **Parallel Audio Mixing** concurrently with video frame rendering.
- **Dedicated Export Web Worker** to move the entire render/encode loop off the UI main thread.
- **Optional Post-Export Audit Skip** for very large files (>300MB) when instant download is preferred.
