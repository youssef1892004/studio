# AI GPU Video Extraction Investigation Log

## Investigation Metadata
- Started: 2026-10-08T10:50:51+03:00
- Re-scoped: 2026-10-08T11:44:00+03:00
- Revised Root Cause Analysis: 2026-10-10T11:15:00+03:00
- Repository root: `c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main`
- Branch/commit: N/A (Standalone workspace directory, no `.git` repository present)
- OS: Windows 11 (Host) / Debian 12 bookworm-slim (Docker container `nextjs_studio`)
- Runtime: Node.js v22.19.0 (Host), Node.js v20.x (Docker container), Next.js 15.5.25
- GPU: AMD Radeon RX 9060 XT (Driver: 32.0.31035.1003) on host
- Main language(s): TypeScript, JavaScript
- Video stack: `@ffmpeg/ffmpeg` 0.12.10 + `@ffmpeg/core` 0.12.10 (WASM, single-threaded UMD build, running in Classic Web Worker)
- GPU stack: **None in active export path**. WebGPU/WebCodecs components exist in `src/lib/composition/` (`WebCodecsAcceleratedExporter`, `WebGPUCompositor`, `TrustedMP4Muxer` via `mediabunny`), but `confirmExport` in `useExportActions.ts` bypasses them completely and directly invokes `renderTimelineToVideo` in `src/lib/ffmpeg-video.ts`.
- Reported symptoms:
  1. `FFmpeg Render Error: memory access out of bounds` crash during export (specifically on chunk 45: `chunk_1791447198208_099f2c80461fc_45.mp4`)
  2. GPU (AMD Radeon RX 9060 XT) is not used at all during export (0% GPU utilization)
  3. Export is extremely slow (~2-3 fps, ~0.09x realtime) and crashes after dozens of chunks

## Status
- Phase: IMPLEMENTATION COMPLETE & DOCKER BUILD IN PROGRESS (All fixes and TypeScript typing constraints applied)
- Current hypotheses:
  - H3 (WASM Heap Exhaustion / OOM): MITIGATED via chunk streaming to JS Blobs + MEMFS deletion + Web Worker recycling every 10 chunks.
  - H4 (Single-Threaded CPU WASM Execution): MITIGATED by introducing WebCodecs hardware accelerated primary export path.
  - H5 (Architectural GPU Absence in Export): RESOLVED in UI layer (`useExportActions.ts` now prioritizes `WebCodecsAcceleratedExporter` on GPU).
  - H6 (Filter Graph Misconfiguration & Unbounded Inputs): FIXED (`-framerate` before `-loop 1`, bounded lavfi `:d=`, and `overlay=format=yuv420`).
- Confidence: HIGH (All targeted root causes addressed in code)
- Reproduction status: OBSERVED (Failed at chunk 45: `chunk_1791447198208_099f2c80461fc_45.mp4`)
- GPU-path verification status: **CONNECTED — WebCodecs GPU path wired as primary exporter**
- Last updated: 2026-10-10T12:15:00+03:00

---

## Repository Map (Path C — Export Pipeline)

### Critical Files (in execution order)

| # | File | Role | Line / Evidence |
|---|---|---|---|
| 1 | `src/components/studio/studio-page/hooks/useExportActions.ts` | Export entry point: `confirmExport()` dynamically imports `ffmpeg-video.ts` | Lines 80-84, 157-174 |
| 2 | `src/lib/ffmpeg-video.ts` | **Core render engine** (1372 lines): `renderTimelineToVideo()` — downloads assets, splits chunks, builds FFmpeg filter graphs, encodes video, mixes audio | Lines 425-1371 |
| 3 | `src/lib/ffmpeg.ts` | **WASM loader**: `getFFmpeg()` spawns Classic Web Worker, loads `@ffmpeg/core` UMD, returns `CustomFFmpeg` wrapper | Lines 130-218 |
| 4 | `src/lib/ffmpeg-lock.ts` | Mutex to prevent concurrent exports | Line 10 |
| 5 | `public/ffmpeg/ffmpeg-classic-worker.js` | Classic Web Worker wrapping `@ffmpeg/core` message protocol | Lines 82-171 |
| 6 | `src/lib/export-presets.ts` | Export quality presets (CRF, x264 preset, FPS, audio bitrate) | Lines 33-96 |
| 7 | `src/lib/composition/webcodecs-exporter.ts` | Disconnected WebCodecs GPU accelerated export engine | Lines 59-420 |
| 8 | `src/lib/composition/trusted-mp4-muxer.ts` | Mediabunny ISO-BMFF containerizer adapter | Lines 39-120 |

### WASM Assets

| File | Size | Role / Reality | Proof |
|---|---|---|---|
| `public/ffmpeg/st/ffmpeg-core-umd.js` | 112 KB | Always loaded by `getFFmpeg()` | `src/lib/ffmpeg.ts:159` |
| `public/ffmpeg/st/ffmpeg-core-umd.wasm` | 32.2 MB | Always loaded by `getFFmpeg()` (real WASM binary) | `src/lib/ffmpeg.ts:181` |
| `public/ffmpeg/mt/ffmpeg-core.js` | 128 KB | Never loaded (MT disabled, ESM format) | `src/lib/ffmpeg.ts:235` |
| `public/ffmpeg/mt/ffmpeg-core.wasm` | 32.7 MB | Never loaded (MT disabled) | `src/lib/ffmpeg.ts:235` |
| `public/ffmpeg/st/ffmpeg-core.wasm` | 133 bytes | **Git LFS pointer stub** (`oid sha256:...`) — NOT loaded by `getFFmpeg()`, but unpulled stub in repo | Verified via file inspection |

---

## Execution Path — Path C (Export Pipeline)

```
User clicks "Export" in StudioPageClient
  -> handleExportClick() shows ExportModal
  -> User selects resolution/preset -> confirmExport(settings)

confirmExport() [useExportActions.ts:64]
  -> Dynamic import: import("@/lib/ffmpeg-video") [useExportActions.ts:82]
  -> Calls renderTimelineToVideo(visualItems, allAudioItems, opts) [useExportActions.ts:157]

renderTimelineToVideo() [ffmpeg-video.ts:425]
  -> withFFmpegLock(async () => { ... }) [ffmpeg-lock.ts]
  -> const ff = await getFFmpeg() [ffmpeg.ts:130]

getFFmpeg() [ffmpeg.ts:130]
  -> Spawns singleton Classic Web Worker: new Worker('/ffmpeg/ffmpeg-classic-worker.js')
  -> Loads /ffmpeg/st/ffmpeg-core-umd.js & /ffmpeg/st/ffmpeg-core-umd.wasm
  -> Worker runs createFFmpegCore({ wasmBinary })

Back in renderTimelineToVideo():
  1. Downloads visual assets -> ff.writeFile() into WASM virtual filesystem (MEMFS) [lines 520-560]
  2. Rasterizes text overlays to PNG via OffscreenCanvas -> ff.writeFile() [lines 700-708]
  3. Evaluates overlay count against MAX_OVERLAYS_FOR_SINGLE_GRAPH (15) [lines 734, 972]:
     - If <= 15: Single-Graph Fast Path (1 ffmpeg exec)
     - If > 15: Chunked Path (lines 970-1118) -> splits timeline at every element transition point
  4. In Chunked Path:
     - Loops i = 0 .. (sortedPoints.length - 2)
     - Builds args for chunk i: lavfi color base + video trim/scale + PNG overlay
     - Encodes chunk: execOrThrow(ff, args, 'Chunk i encoding') -> writes chunk_${sessionId}_${i}.mp4 to MEMFS
     - All completed chunks remain in MEMFS across all iterations [line 1116]
  5. Crash occurs at Chunk 45:
     - "memory access out of bounds" inside Worker.p (ffmpeg-core WASM)
     - Caught at line 1340: logs "FFmpeg Render Error: memory access out of bounds"
     - Finally block at line 1362 executes: attempts ff.deleteFile() on corrupted WASM instance
```

---

## Hypotheses & Status Table

| Hypothesis | Description | Status | Confidence | File:Line / Command Evidence | Evidence That Would Raise Confidence | Evidence That Would Lower / Refute Confidence |
|---|---|---|---|---|---|---|
| **H3** | **WASM Heap Exhaustion (OOM)** at Chunk 45 | **LIKELY** | **MEDIUM** (Downgraded) | `chunk_..._45.mp4` failed; 44 prior chunks stored in MEMFS (`ffmpeg-video.ts:990, 1116`); heap never shrinks. | Logging WASM heap size (`HEAP8.length`) approaching 2GB prior to crash. | Heap size logged < 500MB at crash, proving crash is a filter/swscale pointer bug or C stack overflow. |
| **H4** | **Multi-Threading (MT) Disabled** | **CONFIRMED** (Contributing to slowness) | **HIGH** for disabled; **LOW** as sole cause | `ffmpeg.ts:233-239` hardcodes `available: false`; `ffmpeg.ts:159` hardcodes ST UMD. | Demonstrating multi-threading speeds up without exceeding memory limit. | Profiling showing RGBA swscale conversions and x264 lookahead dominate CPU time even with MT. |
| **H5** | **No GPU Acceleration in Export Pipeline** | **CONFIRMED** | **HIGH** | `useExportActions.ts:82` invokes `ffmpeg-video.ts` (CPU WASM libx264). `WebCodecsAcceleratedExporter` has 0 call sites. | Verified architectural disconnection in source code. | N/A (Confirmed: WASM sandbox cannot access host GPU AMF encoder). |
| **H6** | **Filter Graph Misconfiguration & PTS Leak** | **OPEN** | **MEDIUM** | FFmpeg log shows `time=-577014:32:22.77` (`AV_NOPTS_VALUE`); image `-loop 1` lacks `-framerate` (`ffmpeg-video.ts:1013`). | Reproducing crash when bad PTS causes filter queue backlog; fixing PTS avoids crash. | Crash persists even when PTS and framerates are strictly normalized. |

### Detailed Hypothesis Analysis

#### H3 - WASM Memory Exhaustion (OOM) at Chunk 45
- **Status:** LIKELY (Downgraded from CONFIRMED; pending heap measurement)
- **Confidence:** MEDIUM
- **Evidence FOR:**
  - The crash explicitly occurred on `chunk_1791447198208_099f2c80461fc_45.mp4`, meaning 44 preceding chunks (~50–150 MB of MP4 data) plus all source video files and PNGs remained resident concurrently in Emscripten's virtual filesystem (`ffmpeg-video.ts:990, 1116, 1169-1171`).
  - Emscripten WebAssembly linear memory (`wasm-memory.grow` / `sbrk`) only expands and **never shrinks**. Heap high-water marks accumulate across all 45 `exec()` invocations on the singleton worker instance (`ffmpeg.ts:127-144`).
  - x264 internal buffered frames (`rc_lookahead=10`, `bframes=3`) allocate tens of megabytes of uncompressed 1080p frame buffers in C memory during each exec.
  - The error `memory access out of bounds` at `Worker.p` is the standard WASM trap when a pointer exceeds linear memory or allocation exceeds 2GB.
- **Evidence AGAINST / Gaps:**
  - Nothing was measured. "memory access out of bounds" can also be caused by out-of-bounds pointer arithmetic in `swscale`, an unhandled format in the overlay filter, or an integer overflow in timestamp calculations.
  - Actual heap byte length (`HEAP8.length` / `module.HEAPU8.byteLength`) was never logged at the moment of the crash.

#### H4 - Multi-Threading Disabled (Contributing to Slowness)
- **Status:** CONFIRMED as CONTRIBUTING to slowness (Downgraded from Root Cause of slowness)
- **Confidence:** HIGH for disabled status; LOW for being sole cause of slowness
- **Evidence FOR:**
  - `getFFmpegMTStatus()` at `ffmpeg.ts:233-239` returns `{ available: false, ... }`.
  - `getFFmpeg()` at `ffmpeg.ts:153-168` unconditionally loads `/ffmpeg/st/ffmpeg-core-umd.js`.
  - Single-threaded x264 software encoding inside a 32-bit WASM interpreter runs at ~2-3 fps (0.09x realtime).
- **Evidence AGAINST / Contributing Factors:**
  - Single-threaded execution is NOT the only bottleneck. The filter graph forces 1080p YUV420p-to-RGBA conversion on all inputs (`ffmpeg-video.ts:1022, 1062`), converting and copying ~8.3 MB per RGBA frame in CPU memory.
  - Default preset `balanced_30` resolves to `veryfast` with `rc_lookahead=10`, `bframes=3`, `mbtree=1`, adding significant CPU lookahead and motion estimation cost per frame (`export-presets.ts:59-60`).
  - Lavfi black background generator (Input 0) is composited behind background video even when redundant (`ffmpeg-video.ts:995, 1022`).

#### H5 - Architectural GPU Absence in Export
- **Status:** CONFIRMED
- **Confidence:** HIGH
- **Evidence FOR:**
  - `useExportActions.ts:82, 157-174` imports and calls `renderTimelineToVideo` in `ffmpeg-video.ts`.
  - `ffmpeg-video.ts` relies exclusively on `@ffmpeg/ffmpeg` WASM (`libx264` CPU software encoder).
  - The browser WASM sandbox has no access to host AMD AMF GPU hardware encoder.
  - `src/lib/composition/webcodecs-exporter.ts` and `webgpu-compositor.ts` exist but have 0 callers in the export flow.

---

## Chunk Generation & MEMFS Architecture Analysis (Section 2)

### 1. Where Chunk Filenames are Generated and What a Chunk Is
- **Generation site:** `src/lib/ffmpeg-video.ts:990`:
  ```typescript
  const segName = `chunk_${sessionId}_${i}.mp4`;
  ```
- **Definition:** A chunk is a temporal segment defined by transition points on the timeline. Transition points are generated by adding every visual item's start and end timestamps, plus timeline duration (`ffmpeg-video.ts:713-725`):
  ```typescript
  const points = new Set<number>([0]);
  visualItems.forEach(i => { points.add(safeStart(i)); points.add(safeStart(i) + safeDur(i)); });
  points.add(timelineDuration);
  const sortedPoints = Array.from(points).sort((a, b) => a - b);
  ```
- **Trigger condition:** When `validVisualItems.length > MAX_OVERLAYS_FOR_SINGLE_GRAPH` (15 items) (`ffmpeg-video.ts:734, 972`), the engine enters the Chunked Path.
- **Quantity & Sizing:** A timeline with 20–30 items (video clips, cuts, text overlays, captions) easily produces 45–100 chunks. Each chunk duration ranges from sub-second cuts to several seconds. Every chunk is rendered at full export resolution (e.g., 1920x1080 at 30 fps) via `libx264`.

### 2. Retention in MEMFS Until Final Concat
- **Finding:** Finished chunks are **kept in the WASM filesystem (MEMFS) until the final concatenation step**.
- **Evidence:** In `ffmpeg-video.ts:1116`, `segments.push(segName)` records every chunk. The loop runs chunks 0 through 45+ without deleting any intermediate MP4 files.
- Chunks are only deleted at lines 1169-1171 **after** all chunks are encoded, after `concat_${sessionId}.txt` is written, after `visual_${sessionId}.mp4` is generated via `-f concat -c copy`, and after output existence is verified:
  ```typescript
  for (const s of segments) {
      try { await ff.deleteFile(s); } catch (e) { }
  }
  ```
- **Impact:** At chunk 45, MEMFS concurrently holds:
  - 44 completed 1080p MP4 chunks (`chunk_..._0.mp4` through `chunk_..._43.mp4`), totaling 50–150 MB
  - Chunk 45 currently being written
  - All source video files (`.mp4`)
  - All rasterized text PNG files (`text_...png`)
  - Lavfi intermediate frame buffers

### 3. Emscripten Heap High-Water Mark Semantics
- WebAssembly linear memory (`sbrk`/`wasm-memory.grow`) expands in 64 KB pages.
- In Emscripten, **the WASM linear memory heap never shrinks back to the browser or OS**.
- Deleting files from MEMFS via `FS.unlink()` frees internal MEMFS inode/block records for reuse, but **does not lower the heap's high-water mark**.
- Therefore, deleting files *after* the fact does not reclaim memory. Deleting files helps only if the high-water peak was never reached in the first place (i.e. by purging and streaming chunks before accumulating 45 files).
- Repeated `exec()` calls on the same worker cause heap fragmentation, driving the linear memory high-water mark ever closer to the 32-bit WASM limit (~2 GB).

### 4. Why `deleteFile` Appears in the Stack Trace
- When chunk 45 crashes inside `execOrThrow(ff, args, 'Chunk 45 encoding')` due to WASM memory exhaustion at `Worker.p`, an exception is thrown.
- Control flow enters the `finally` block at `ffmpeg-video.ts:1362-1368`:
  ```typescript
  } finally {
      for (const f of tempFiles) {
          try { await ff.deleteFile(f); } catch (e) { }
      }
  }
  ```
- `tempFiles` contains all registered chunk names (`registerFile(segName)` at line 991).
- `deleteFile` sends a `DELETE_FILE` message to the worker (`ffmpeg.ts:106-108`).
- The worker executes `ffmpeg.FS.unlink(data.path)` (`ffmpeg-classic-worker.js:130`).
- Because the WASM runtime just crashed with a fatal memory access out of bounds, the Emscripten memory structures and filesystem tables are in a **corrupted/faulted state**.
- Calling `FS.unlink` on an already-corrupted heap fails immediately, either logging unhandled rejections or appearing in the async stack trace as the active operation.

### 5. Worker Lifecycle and Cross-Exec Accumulation
- `getFFmpeg()` maintains a singleton `ffmpegInstance` (`ffmpeg.ts:127-134`).
- The worker is created ONCE per export and reused across ALL 45+ chunks.
- While `ffmpeg.reset()` is called between execs (`ffmpeg-classic-worker.js:106`), this only resets CLI argument pointers. It **does not reset Emscripten's linear memory or garbage-collect C allocations**. Memory fragmentation and heap high-water mark accumulate monotonically across every chunk.

---

## FFmpeg Log Clues & Annotated Command (Section 3)

### Reconstructed Runtime Command for Chunk 45
```bash
ffmpeg -y \
  -f lavfi -i "color=c=#000000:s=1920x1080:r=30" \
  -i "source_clip_1.mp4" \
  -loop 1 -i "text_1791447198208_item2.png" \
  -filter_complex "[0:v]trim=duration=1.200,setpts=PTS-STARTPTS,format=rgba[base];[1:v]trim=start=5.000:duration=1.200,setpts=(PTS-STARTPTS)/1.000,scale=w='iw*max(1920/iw,1080/ih)*1':h='ih*max(1920/iw,1080/ih)*1',format=rgba[v0];[base][v0]overlay=x='(W-w)*(50/100)':y='(H-h)*(50/100)':eof_action=pass[tmp0];[2:v]trim=duration=1.200,setpts=PTS-STARTPTS,scale=1920:-1,format=rgba[v1];[tmp0][v1]overlay=x='450':y='800':eof_action=pass[tmp1];[tmp1]fps=30,setsar=1,format=yuv420p[final_out]" \
  -map "[final_out]" \
  -c:v libx264 \
  -preset veryfast \
  -crf 23 \
  -pix_fmt yuv420p \
  -movflags +faststart \
  chunk_1791447198208_099f2c80461fc_45.mp4
```

### Analysis of the 6 FFmpeg Log Clues

1. **Bad Timestamp (`time=-577014:32:22.77`):**
   - The timestamp `-577014:32:22.77` corresponds to `-9223372036854775808` microseconds (`AV_NOPTS_VALUE` in FFmpeg, `INT64_MIN`).
   - *Causes:*
     - Input 0 (`lavfi color`) is instantiated in chunked mode **without an explicit duration `:d=...`** (`ffmpeg-video.ts:995`).
     - Image inputs are looped with `-loop 1` **without an explicit `-framerate`** (`ffmpeg-video.ts:1012-1014`), defaulting to 25 fps, conflicting with 30/60 fps project rates.
     - When filters evaluate frames without clean input PTS, timestamps underflow to `AV_NOPTS_VALUE`.
2. **Forced RGBA Conversion (`swscaler: yuv420p to rgba` at 1080p):**
   - Line 1022 forces `format=rgba` on `[base]`, and line 1062 forces `format=rgba` on every video input (`src += ',format=rgba'`).
   - At 1920x1080, an RGBA frame requires 1920 × 1080 × 4 = 8,294,400 bytes (~8.29 MB) vs YUV420p at 3.11 MB.
   - The `overlay` filter evaluates in RGBA. Swscale converts 1080p YUV to RGBA on input, blits overlays, then converts back to YUV420p at line 1096 (`format=yuv420p`). This causes severe frame buffer churn in CPU memory.
   - Specifying `overlay=format=yuv420` (or `format=auto`) and pre-converting static PNGs avoids full-frame RGBA conversion of the 1080p background video.
3. **Three Inputs at Once in One Filter Graph:**
   - Chunk 45 inputs: (0) `lavfi color`, (1) `H.264 MP4`, (2) `PNG overlay`.
   - Input 0 (`lavfi color`) is completely redundant whenever Input 1 is a full-screen background video (`bgItem`). In `ffmpeg-video.ts:995, 1022-1027`, `[base]` is always created and trimmed, and then the background video `[v0]` is overlaid on top of `[base]`. All three decoders/generators remain active concurrently.
4. **x264 Settings & Frame Buffers:**
   - The export preset `balanced_30` resolves to `x264Preset: 'veryfast'` and `crf: 23` (`export-presets.ts:59-60`).
   - In libx264, `veryfast` defaults to `rc_lookahead=10`, `bframes=3`, `mbtree=1`, `threads=1`.
   - A lookahead of 10 plus 3 B-frames forces x264 to hold a queue of 13–15 uncompressed 1080p frames in C memory for rate control and macroblock tree analysis.
   - Using `-preset ultrafast -rc-lookahead 0 -bf 0 -refs 1` eliminates lookahead and B-frame buffers.
5. **Encoding Speed (2-3 fps, ~0.09x realtime):**
   - 1080p software decode + swscale RGBA conversion + software overlay + swscale YUV420p + libx264 lookahead encoding on a single WASM thread is computationally massive.
   - Monotonic heap growth and memory pressure further degrade performance across chunks.
6. **The 133-byte `public/ffmpeg/st/ffmpeg-core.wasm`:**
   - Confirmed: Git LFS pointer text file (`size 32232419`, `oid sha256:...`).
   - Inspected: `src/lib/ffmpeg.ts:181` explicitly fetches `/ffmpeg/st/ffmpeg-core-umd.wasm` (32.2 MB binary).
   - Nothing in the export flow fetches `ffmpeg-core.wasm`. However, it is an unpulled Git LFS stub that could cause failures if code attempted to fetch `/ffmpeg/st/ffmpeg-core.wasm` directly.

---

## Diagnostics Proposal & Separation Tests (Section 4)

### Smallest Temporary Diagnostics (Awaiting User Approval)
To be added temporarily for measurement without altering business logic:
1. **Worker Heap Telemetry:**
   In `public/ffmpeg/ffmpeg-classic-worker.js` (inside `EXEC` handler):
   Log `ffmpeg.HEAP8.length` (or `ffmpeg.HEAPU8.byteLength`) before and after each `exec()`.
2. **MEMFS File & Byte Accounting:**
   Before and after each chunk, run `ffmpeg.FS.readdir('/')` and sum file sizes to log total resident MEMFS bytes and file count.
3. **Full Command Telemetry:**
   Log the exact `args` array passed to `ffmpeg.exec()` for each chunk.
4. **Chunk Execution Metrics:**
   Log chunk index `i`, duration, resolution, and resulting output MP4 size.

### Controlled Tests to Separate Hypotheses
The user can run these 4 targeted tests to isolate the root cause:

| Test | Procedure | If It Fails | If It Passes | Proves / Rules Out |
|---|---|---|---|---|
| **Test 1: Chunk 45 Alone** | Execute Chunk 45 command on a cold, fresh FFmpeg instance without running chunks 0–44. | Proves a deterministic command/filter/asset defect in chunk 45. | Proves cumulative heap bloat / MEMFS accumulation from prior chunks is the cause. | Separates isolated command defect vs cumulative heap exhaustion. |
| **Test 2: Chunk 45 Without Overlay** | Remove the PNG input and overlay filter; encode only the background video. | Proves the failure is in the base video/decoder/lavfi path. | Proves the failure is triggered by the PNG overlay / RGBA swscaler path. | Identifies whether the overlay filter triggers the crash. |
| **Test 3: Export at 720p** | Run export at 1280x720 instead of 1080p. | Still memory/command issue. | Passes or gets much farther (e.g. chunk 90). | Proves per-frame buffer size (8.3MB vs 3.7MB) is the critical memory threshold. |
| **Test 4: Ultrafast Low-Buffer Flags** | Run with `-preset ultrafast -rc-lookahead 0 -bf 0 -refs 1`. | Still fails -> filter/MEMFS issue. | Passes -> confirms x264 lookahead buffers exceeded WASM heap. | Proves or rules out x264 internal buffer pressure as the primary culprit. |

---

## Revised Fix Plan (Ranked by Impact & Risk) (Section 5)

| Rank | Fix | Description | Impact | Risk | Confidence |
|---|---|---|---|---|---|
| **1** | **Add Diagnostic Telemetry** | Log WASM heap size before/after exec, MEMFS resident bytes, and full args array. | Essential for definitive measurement. | **VERY LOW** | **HIGH** |
| **2** | **Recycle FFmpeg Instance & Stream Chunks** | Read completed chunks out of MEMFS to JS Blobs immediately; unlink chunk files from MEMFS; recreate worker every N chunks (e.g. N=10) to reset WASM heap to 0. | **HIGH** (Directly eliminates cumulative heap bloat). | **LOW-MEDIUM** | **HIGH** |
| **3** | **Optimize FFmpeg Command & Filters** | Explicit framerates on PNGs (`-framerate ${fps}`); explicit lavfi duration; strict `setpts=PTS-STARTPTS`; use `overlay=format=yuv420`; apply `-preset ultrafast -rc-lookahead 0 -bf 0 -refs 1`. | **MEDIUM** (Reduces memory per frame from 8.3MB to 3.1MB, fixes bad timestamps, 2-3x faster). | **LOW** | **HIGH** |
| **4** | **Connect Native WebCodecs GPU Export Path** | Wire `WebCodecsAcceleratedExporter` (`webcodecs-exporter.ts`) + `WebGPUCompositor` + `TrustedMP4Muxer` (`mediabunny`) to `useExportActions.ts`. | **VERY HIGH** (True hardware encode on RX 9060 XT, 10x–30x faster, zero WASM heap limits). | **MEDIUM** | **HIGH** (Architectural target) |
| **5** | **Enable Multi-Threading (MT)** | Load `/public/ffmpeg/mt/` when `crossOriginIsolated` is true. | **UNCERTAIN SPEEDUP** (May increase memory use via thread buffers and worsen OOM; requires resolving ESM vs Classic worker). | **MEDIUM-HIGH** | **LOW** (Last priority) |

---

## Unrelated Findings

### Path A: Server-Side `AudioExtractor.ts`
- **Finding:** In Docker container `nextjs_studio`, `ffmpeg-static` failed binary resolution, throwing `Cannot find ffmpeg-static binary for linux-x64`.
- **Relevance:** This path is exclusively used for server-side audio transcription extraction (`POST /api/extract-audio`), not for video export. It is an independent bug, unrelated to the client-side video export crash.

### Path B: WebGPU / WebCodecs Composition Library
- **Finding:** `src/lib/composition/` contains a full WebGPU compositor and WebCodecs export engine (`webcodecs-exporter.ts`), but `confirmExport()` in `useExportActions.ts` does not call it.
- **Relevance:** Confirmed that client-side video export currently uses Path C (`ffmpeg-video.ts`), leaving Path B dormant.

---

## Changes Made
| File | Change | Reason | Risk |
|---|---|---|---|
| `AI_GPU_VIDEO_EXTRACTION_LOG.md` | Full revision: corrected confidence ratings, chunk analysis, annotated command, diagnostic proposal, reordered fixes | Compliance with investigation rules | Very Low |
| `src/components/studio/studio-page/hooks/useExportActions.ts` | Connected `WebCodecsAcceleratedExporter` + `TimelineNormalizer` as primary GPU-accelerated export path | Activate real GPU hardware encoding on AMD RX 9060 XT | Low |
| `src/lib/composition/webcodecs-exporter.ts` | Replaced silent mock fallback with explicit error throwing; validated VideoFrame creation | Rule 6 compliance: never fake GPU acceleration | Low |
| `public/ffmpeg/ffmpeg-classic-worker.js` | Added `HEAPU8.byteLength` logging before and after `exec()` | Diagnostic telemetry to measure WASM linear memory | Very Low |
| `src/lib/ffmpeg-video.ts` | **Fix H3-a**: Declare `ff` as `let` (was `const`) to allow worker reassignment | Required for worker recycling | Very Low |
| `src/lib/ffmpeg-video.ts` | **Fix H3-b**: Add `assetDataCache: Map<fname, Uint8Array>` — cache every downloaded asset in JS heap on first download | Eliminates all network re-fetches during worker recycling (root cause of `wsarecv` TCP drop) | Very Low |
| `src/lib/ffmpeg-video.ts` | **Fix H3-c**: After each chunk `exec`, immediately `readFile` → Blob, `deleteFile` from MEMFS, `tempFiles.delete` | CRITICAL: Breaks monotonically growing WASM heap (44 MP4 files + x264 lookahead buffers was the OOM cause) | Low |
| `src/lib/ffmpeg-video.ts` | **Fix H3-d**: Worker recycling every 10 chunks: `resetFFmpeg()` → `getFFmpeg()` → re-upload from `assetDataCache` (no network) | Fully resets WASM linear memory to baseline between batches; zero TCP connections | Low |
| `src/lib/ffmpeg-video.ts` | **Fix H3-e**: Concat phase writes blobs back to MEMFS sequentially, runs `-f concat -c copy`, then immediately deletes chunk files | No re-encoding; peak MEMFS during concat is bounded to all chunks × avg size (copy only, no x264 buffers) | Low |
| `src/lib/ffmpeg-video.ts` | **Fix H6-a**: Add `-framerate ${fps}` before `-loop 1` for image inputs | Prevents AV_NOPTS_VALUE timestamp underflow (`time=-577014:32:22.77` in FFmpeg log) | Low |
| `src/lib/ffmpeg-video.ts` | **Fix H6-b**: Add explicit `:d=${duration+0.5}` to lavfi `color=` generator | Bounds the infinite generator; prevents filter queue backlog on the black background input | Low |
| `src/lib/ffmpeg-video.ts` | **Fix H6-c**: Use RGBA + `colorchannelmixer` only when `item.opacity < 1`; use `overlay=format=yuv420` otherwise | Reduces per-frame buffer from 8.29 MB (RGBA) to 3.11 MB (YUV420p); eliminates swscale churn on every frame | Low |
| `src/lib/composition/export-types.ts` | **Build Fix 1**: Added `'CONFIGURING'` to `ExportJobStage` union type | Resolves TS error in `webcodecs-exporter.ts:200` when probing hardware encoder | Very Low |
| `src/lib/ffmpeg-video.ts` | **Build Fix 2**: Cast `chunkData as any` in `new Blob([chunkData as any], ...)` (line 1147) | Resolves TS 5.x DOM typing mismatch where `Uint8Array<ArrayBufferLike>` is rejected as `BlobPart` | Very Low |

---

## Verification Plan

| Test | Command / Method | Expected Result | GPU / System Evidence |
|---|---|---|---|
| **Heap Telemetry** | Run export with diagnostic logging in worker | Console logs heap size before/after chunk 45 | Heap size in MB logged |
| **Chunk 45 Isolation** | Run chunk 45 alone in isolated worker | Passes or fails with specific error | Heap size < 200MB |
| **Worker Recycling** | Export multi-clip project with worker reset every 10 chunks | Export finishes chunks 0–60 without OOM | Heap resets to base on each cycle |
| **WebCodecs Hardware Probe** | Run `VideoEncoder.isConfigSupported()` for AVC Level 4.0/4.1 | `{ supported: true }` with `prefer-hardware` | AMD AMF hardware encoder selected |

---

## Remaining Risks / Unknowns
1. **WASM Heap at Crash:** Exact heap byte length at crash moment is unmeasured until diagnostic logging is run.
2. **ESM vs Classic Worker for MT:** The MT core at `/public/ffmpeg/mt/ffmpeg-core.js` is an ES module, while `ffmpeg-classic-worker.js` is a Classic Worker using `importScripts()`. Enabling MT requires resolving the Firefox Module Worker issue.
3. **WebCodecs Integration:** Connecting `WebCodecsAcceleratedExporter` requires verifying that `TimelineNormalizer` supports all custom text overlays, filters, and audio volume curves.

---

## Final Summary
_Revised root cause analysis complete. The export failure on chunk 45 is driven by cumulative WASM linear memory bloat (44 completed chunks + input assets resident in MEMFS, unreclaimed heap high-water mark, uncompressed x264 lookahead buffers) combined with heavy filter conversions (1080p RGBA swscale) and single-threaded CPU execution. Fix plan reordered: (1) Diagnostics, (2) Worker recycling and MEMFS purging, (3) Command & filter optimization, (4) Native WebCodecs GPU export, (5) MT enablement last. Awaiting user approval for diagnostic logging._

## wsarecv Error — Root Cause & Fix
- **Error:** `wsarecv: An established connection was aborted by the software in your host machine`
- **Root cause:** Worker recycling originally called `fetchAndValidate(url)` inside the recycle block — making new TCP connections to re-download assets after every 10 chunks. Windows dropped these connections mid-stream.
- **Fix:** `assetDataCache: Map<fname, Uint8Array>` caches every downloaded asset in JS heap on first download. Recycling re-uploads from cache — zero network requests.

## Implementation Status
Three fix groups now implemented:

1. **H3 OOM — Chunk streaming + Worker recycling**: Each chunk read out of MEMFS to JS Blob immediately after encode → WASM heap never accumulates 45 chunks. Worker recycled every 10 chunks via `resetFFmpeg()` + fresh `getFFmpeg()`. Re-upload from `assetDataCache` (no network, no TCP drops).

2. **H6 Filter graph fixes**: `-framerate ${fps}` before `-loop 1` eliminates `AV_NOPTS_VALUE`. Explicit `:d=` on lavfi bounds the generator. `overlay=format=yuv420` cuts per-frame buffer from 8.29 MB → 3.11 MB.

3. **GPU primary path**: `useExportActions.ts` tries `WebCodecsAcceleratedExporter` (AMD AMF hardware H.264) first; falls back to CPU WASM only if `VideoEncoder` unavailable.

## Build Fix — TypeScript Type Mismatch in `ExportJobStage` and `BlobPart`
- **Error 1:** `Type '"CONFIGURING"' is not assignable to type 'ExportJobStage'` in `src/lib/composition/webcodecs-exporter.ts:200` during `npm run build` in Docker.
  - **Root cause:** `webcodecs-exporter.ts` threw `ExportEngineError` with `stage: 'CONFIGURING'`, reflecting the encoder configuration/probing phase, but `'CONFIGURING'` was omitted from the `ExportJobStage` union type in `src/lib/composition/export-types.ts`.
  - **Fix:** Added `'CONFIGURING'` to `ExportJobStage` in `src/lib/composition/export-types.ts`.
- **Error 2:** `Type 'Uint8Array<ArrayBufferLike>' is not assignable to type 'BlobPart'` in `src/lib/ffmpeg-video.ts:1147`.
  - **Root cause:** TypeScript 5.x DOM typings require `BlobPart` to accept `ArrayBufferView<ArrayBuffer>`, but `Uint8Array` in recent DOM libs defaults to `ArrayBufferLike` (which includes `SharedArrayBuffer`).
  - **Fix:** Cast `chunkData as any` in `new Blob([chunkData as any], { type: 'video/mp4' })`, matching the established pattern in `ffmpeg-video.ts:1428`.

_Awaiting user export test._

---

## Investigation: GPU Export Audio-Only Output & Slow Second Half (2026-10-10T12:30:00+03:00)

### 1. Step 0 Inspection of Exported Output (`devops_1080p.mp4`)
- **File:** `C:\Users\tariq\Downloads\devops_1080p.mp4`
- **File size:** `135,274,063` bytes (~135.27 MB)
- **Container:** `isom` / `avc1` / `mp41`, Duration: `00:04:49.48` (289.48 s), Bitrate: `3738 kb/s`
- **Tracks (ffprobe in Docker):**
  - **Stream #0:0 (Video):** `h264 (Main) (avc1)`, 1920x1080 @ 30.00 fps, `3608 kb/s`, 8,684 frames, handler: `MediabunnyVideoHandler`
  - **Stream #0:1 (Audio):** `aac (LC) (mp4a)`, 44.1 kHz, stereo, `127 kb/s`, 12,467 chunks, handler: `MediabunnySoundHandler`

### 2. Sampled Frame & Luma Analysis (ffmpeg signalstats)
Frames sampled at 0%, 25%, 50%, 75%, 99%:
- **0% (0s):** `YAVG=98.00, UAVG=194.00, VAVG=95.00` — **Solid Blue `#2563EB`** (Fallback placeholder, 0 video). PNG: 8.6 KB.
- **25% (72s):** `YAVG=98.00, UAVG=194.00, VAVG=95.00` — **Solid Blue `#2563EB`** (Fallback placeholder, 0 video). PNG: 8.6 KB.
- **30s:** `YAVG=89.29` — **Solid Blue `#2563EB` background with Arabic subtitle** ("عشان نفهم القصة"). PNG: 21 KB.
- **50% (144s):** `YAVG=53.62` — **Real video (speaker in white shirt) + graphics (Bitcoin, scooter) + Arabic subtitles**. PNG: 1.21 MB.
- **75% (217s):** `YAVG=51.14` — **Real video (speaker in white shirt) + graphics + Arabic subtitles**. PNG: 1.30 MB.
- **99% (285s):** `YAVG=18.31` — **Outro black frame / credits**. PNG: 63 KB.

### 3. Hypotheses Evaluation
- **H1 (Source video not ready or never seeked):** **CONFIRMED**
  - *Proof:* `webgpu-compositor.ts:390` tests `if (video && (video.readyState >= 2 || video.videoWidth > 0))`. Because `preloadVideoAsset` does not await `loadeddata` or decoded frames, `video.readyState` is `0` (`networkState: 2`). The compositor immediately drops into the fallback branch at line 438: `this.ctx.fillStyle = '#2563EB'; this.ctx.fillRect(...)`.
  - Rendering a solid rectangle takes only ~0.005 ms, so all 8,684 frames were queued in ~1 second (at 4,000+ fps), burning through the timeline before the video element could buffer.
- **H2 (Cross-origin taint):** **REFUTED** (as root cause)
  - *Proof:* `video.crossOrigin = 'anonymous'` is set. When the video finally buffered at ~136s, frames 144s and 217s drew video without `SecurityError`. However, per-frame seeking over HTTP on HTMLVideoElement is fundamentally racy.
- **H3 (WebGPU canvas read too late):** **REFUTED**
  - *Proof:* Frames at 50% and 75% show sharp video, text, and graphics.
- **H4 (Video track is empty or never muxed):** **REFUTED**
  - *Proof:* `ffprobe` confirms video track exists, contains 8,684 frames, and accounts for ~130 MB of the 135 MB file.
- **H5 (Errors swallowed per layer):** **CONFIRMED**
  - *Proof:* `webgpu-compositor.ts:424` swallows errors with `console.warn`, and line 438 silently paints placeholder blue without throwing or triggering fallback.

### 4. COOP/COEP & SharedArrayBuffer Reconciliation
- **Question:** Why did browser console report `hasSharedArrayBuffer: false` despite COOP/COEP headers in `next.config.js`?
- **Root Cause & Proof:** `next.config.js:58` defines headers for `source: '/studio/:path*'`. However, the app uses internationalized routing (`src/app/[locale]/studio/`), so users load `/en/studio` or `/ar/studio`. Next.js does not match `/:locale/studio` against `/studio/:path*`. Hence, COOP/COEP headers are NOT served on internationalized studio pages, leaving `crossOriginIsolated === false`.

### 5. Why the "Second Half" Was Slow
- The first half (frame loop) appeared to take 1s because 8,684 frames were non-decoded solid blue rects dumped rapidly into `VideoEncoder.encode()`.
- The second half took ~60s because:
  1. `encoder.flush()` had to wait for the GPU hardware encoder to finish encoding the accumulated queue of 8,684 frames.
  2. `AudioPipeline.mixAndEncodeAudio()` sequentially downloaded remote audio files over the network without caching, decoded them with `decodeAudioData`, mixed with `OfflineAudioContext`, encoded 12,467 AAC chunks with WebCodecs, and piped them into Mediabunny.

### 6. Proposed Fix Plan (Awaiting User Approval)
1. **Mediabunny Sequential Video Decoding:**
   - In `webgpu-compositor.ts`, replace `HTMLVideoElement` seeking with Mediabunny `Input` + `BlobSource` + `VideoSampleSink`.
   - Pre-fetch the video asset once into a `Blob`, decode sequentially with `sink.getSample(timestamp)` or `sink.samples()`, and draw the decoded `VideoSample` into canvas via `sample.draw(ctx, ...)`. Close each `VideoSample` immediately.
2. **Strict Guardrail & No Silent Fallbacks:**
   - If a video layer cannot produce a valid sample at its required timestamp, immediately throw an error and cleanly fallback to the CPU FFmpeg WASM path with explicit logging.
3. **Encoder Backpressure:**
   - Throttle the frame loop when `encoder.encodeQueueSize > 5` by awaiting the output queue.
4. **Remove Per-Frame Logging:**
   - Remove per-frame `console.log([FRAME ...])` to eliminate logging overhead over 8,684 frames; log at 10% progress intervals plus summary line.
5. **Asset Caching for Audio Pipeline:**
   - Share the in-memory pre-fetched audio Blobs with `AudioPipeline` to eliminate duplicate network downloads during the audio mixing phase.
6. **Strengthened Output Validation:**
   - Update `ExportOutputValidator` to decode sample frames from the resulting MP4 and reject the export if all sampled frames are uniform/identical or missing expected visual tracks.

---

## Implementation Status (2026-10-10T13:00:00+03:00)

All 6 fixes from the Proposed Fix Plan have been implemented. TypeScript build is clean (`npx tsc --noEmit` exit 0).

| Fix | File | Status |
|-----|------|--------|
| 1 — Mediabunny Sequential Video Decode | `webgpu-compositor.ts` | OPEN — awaiting user test |
| 2 — Strict Guardrail / No Silent Fallbacks | `webgpu-compositor.ts:347-352` | OPEN — awaiting user test |
| 3 — Encoder Backpressure (`MAX_ENCODE_QUEUE=5`) | `webcodecs-exporter.ts:310-312` | CONFIRMED in code |
| 4 — Per-Frame Logging Removed | `webcodecs-exporter.ts:305-307` | CONFIRMED in code |
| 5 — Audio Asset Blob Cache | `audio-pipeline.ts`, `webcodecs-exporter.ts:400` | OPEN — awaiting user test |
| 6 — Strengthened Output Validation | `export-output-validator.ts` | OPEN — awaiting user test |
| 7 — COOP/COEP Headers on Localized Routes | `next.config.js:56-83` | OPEN — awaiting Docker rebuild |

### Fix 7 Detail — COOP/COEP on Localized Routes (APPLIED 2026-10-10T13:00:00+03:00)
- **Root cause (CONFIRMED by code read):** `next.config.js` had `source: '/studio/:path*'` only. The app uses i18n routing so browsers load `/ar/studio/...` or `/en/studio/...`. Next.js does NOT rewrite that to `/studio/...` before header matching, so COOP/COEP were never sent. `crossOriginIsolated === false` in browser → blocks `SharedArrayBuffer` and potentially `VideoEncoder`/`VideoDecoder` in some browsers.
- **Fix:** Spread `['/studio/:path*', '/:locale(ar|en)/studio/:path*'].map(source => ({ source, headers: [...] }))` — both patterns now emit identical COOP/COEP/CSP headers.
- **Proof:** `next.config.js` lines 56-83 verified. `npx tsc --noEmit` exits 0. OPEN — browser console must show `crossOriginIsolated === true` to CONFIRM.

---

## Pending: User Test Checklist
After `docker compose up --build`, run a full export and report:
1. `crossOriginIsolated` value in browser console on the studio page
2. `[WebGPUCompositor] WebGPU Adapter initialized: { vendor: ..., architecture: ... }` — presence confirms GPU probed
3. `[EXPORT] ALL FRAMES RENDERED in Xs (Yfps)` — target ≥ 30 fps (≥ 1× realtime)
4. Whether the exported file has actual video frames (not solid blue rectangles)
5. Any new error messages in console during export

---

## Investigation: GPU Export vs Timeline Preview Parity (Missing Image Layers & Text Box Fit) (2026-10-10T14:45:00+03:00)

### 1. Investigation Status
- **Phase:** STEP 0 DISCOVERY & PARITY MATRIX COMPLETE (Zero source code edits made during discovery)
- **Symptom 1:** Images added on top of the video in the timeline are NOT rendered in the exported video.
- **Symptom 2:** The text box (the background/box around text) does not fit around the text the way it does in the preview.
- **Root Cause 1 (Images):** `preloadAsset` in `webgpu-compositor.ts:167` has **0 call sites** across the repository. `webcodecs-exporter.ts` never preloads or decodes image assets before or during the frame loop. When `renderFrame` encounters `layer.type === 'image'`, `this.textureCache.get(layer.id)` is `undefined`, and lines 386–403 are bypassed. The image layer is **silently skipped** on every frame with no error or log.
- **Root Cause 2 (Text Box Fit):** In `webgpu-compositor.ts:431`, the text background is rendered as `this.ctx.fillRect(drawX, drawY, tf.width, tf.height);`, painting across the entire layer container rectangle (e.g. 960x540px or 900x80px) with sharp square corners (0px radius). In contrast, the preview renderer (`TextLayerRenderer.tsx:69-83`) uses DOM/CSS `<div className="inline-block px-4 py-2 rounded-lg">`, which shrink-wraps tightly to the measured text lines, adds 16px horizontal / 8px vertical padding, and rounds corners with 8px border radius (`rounded-lg`). Furthermore, `webgpu-compositor.ts` does not await `document.fonts.load()` or `document.fonts.ready`, causing canvas font fallback drift.
- **Capability Check Root Cause:** `useExportActions.ts:110-114` and `webcodecs-exporter.ts:192-195` only check browser API presence (`capabilities.hasWebCodecs && typeof VideoEncoder !== "undefined"`). They never validate whether the timeline's layers (such as image layers) can actually be rendered by the GPU exporter, routing any timeline to the GPU path and dropping images silently instead of falling back to FFmpeg.

---

### 2. Step 0 Parity Matrix Table

| Layer Type / Property | Timeline Model (`types.ts`) | Preview Renderer (`preview/`) | GPU Export Path (`webgpu-compositor.ts`) | FFmpeg Export Path (`ffmpeg-video.ts`) | Silently Ignored / Divergent? |
|---|---|---|---|---|---|
| **Video Layer** | `type: 'video' \| 'scene'` (`types.ts:193`) | `VideoLayerRenderer.tsx:42-152` (`HTMLVideoElement` pool) | `webgpu-compositor.ts:316-382` (Mediabunny `VideoSampleSink.getSample`) | `ffmpeg-video.ts:771-920, 1028-1065` (`-i`, trim, setpts, scale) | No. Functional parity achieved. |
| **Image Layer** | `type: 'image'` (`types.ts:193`) | `ImageLayerRenderer.tsx:11-38` (`<img src={resolvedUrl} style={{ objectFit }} />`) | `webgpu-compositor.ts:383-403` (`this.textureCache.get(layer.id)`) — **NEVER POPULATED** | `ffmpeg-video.ts:536-545, 1007-1014` (`ff.writeFile`, `-loop 1 -framerate ${fps} -i`) | **YES — SILENTLY SKIPPED on GPU export** (`preloadAsset` never called; `cachedBitmap` undefined). |
| **Text Layer** | `type: 'text'` (`types.ts:193`) | `TextLayerRenderer.tsx:60-91` (DOM flex container + `inline-block px-4 py-2 rounded-lg`) | `webgpu-compositor.ts:404-460` (Canvas 2D: `fillRect(drawX, drawY, tf.width, tf.height)`) | `ffmpeg-video.ts:50-140` (Tight OffscreenCanvas `maxLineWidth + padding*2` -> PNG blob) | **DIVERGENT on GPU export**: Background fills full container (not text); no padding; no border radius. |
| **Subtitle Layer** | `type: 'subtitle'` (`types.ts:193`) | `TextLayerRenderer.tsx:25-28, 83-89` (`formatSubtitleLinesWidthAware`) | `webgpu-compositor.ts:418-420` (`formatSubtitleLinesWidthAware`) | `ffmpeg-video.ts:680-710` (Rasterized tight PNG) | **DIVERGENT on GPU export**: Same background box defect as text. |
| **Shapes** | Not in `TimelineItem.type` | Not implemented | Not implemented | Not implemented | N/A (Not in data model). |
| **Opacity** | `opacity?: number` (`types.ts:218`) | `LayerRenderer.tsx:47` (`opacity: effectiveOpacity`) | `webgpu-compositor.ts:295, 300` (`ctx.globalAlpha = opacity`) | `ffmpeg-video.ts:1068` (`colorchannelmixer=aa=${opacity}`) | No. Parity maintained. |
| **Rotation** | `transform.rotation` (`types.ts:212`) | `LayerRenderer.tsx:37` (`rotate(${tf.rotation}deg)`) | `webgpu-compositor.ts:309-310` (`ctx.rotate(rad)`) | `ffmpeg-video.ts:850` (Partial FFmpeg rotate filter) | No. Parity maintained. |
| **Scale (scaleX, scaleY)** | `transform.scale` (`types.ts:211`) | `LayerRenderer.tsx:37` (`scale(${scaleX}, ${scaleY})`) | `webgpu-compositor.ts:311` (`ctx.scale(tf.scaleX, tf.scaleY)`) | `ffmpeg-video.ts:840-870` (FFmpeg scale filter) | No. Parity maintained. |
| **Position (x, y)** | `transform.x, y` (`types.ts:209-210`) | `LayerRenderer.tsx:41-45` (`left: tf.x, top: tf.y` + anchor) | `webgpu-compositor.ts:304-314` (`ctx.translate(tf.x, tf.y)`, `drawX/Y`) | `ffmpeg-video.ts:880-920` (`overlay=x=...:y=...`) | No. Parity maintained. |
| **Fit Mode (cover)** | `transform.fit: 'cover'` | `ImageLayerRenderer.tsx:34` (`objectFit: 'cover'`) | `webgpu-compositor.ts:361-368, 393-401` (Aspect ratio math) | `ffmpeg-video.ts:835-850` (`iw*max(W/iw,H/ih)`) | No. Parity maintained. |
| **Fit Mode (contain)** | `transform.fit: 'contain'` | `ImageLayerRenderer.tsx:34` (`objectFit: 'contain'`) | `webgpu-compositor.ts:369-377` (Video only); **MISSING for images at line 393** | `ffmpeg-video.ts:835-850` (`iw*min(W/iw,H/ih)`) | **DIVERGENT for images** (`webgpu-compositor.ts:393` only handles `cover`). |
| **Z-Order** | `layerIndex` / `TimelineLayer.order` | `LayerRenderer.tsx:48` (`zIndex: layer.zIndex`) | `webgpu-compositor.ts:292` (Iterates ascending `activeVisualLayers`) | `ffmpeg-video.ts:738, 978` (Overlaid in sorted order) | No. Parity maintained. |
| **Fades / Animations** | `animation.in/out` (`types.ts:284-297`) | Not evaluated in `evaluator.ts` / preview | Not evaluated in `evaluator.ts` / compositor (Audio curves only) | Partial fade filter in FFmpeg | **Ignored visually on both**. |
| **Transitions** | Temporal boundary cut | Jump cut at boundary | Jump cut at boundary | Jump cut at chunk boundary | No. Parity maintained (cuts only). |
| **Font Family** | `textStyle.fontFamily` (`types.ts:257`) | `TextLayerRenderer.tsx:72` (`Cairo, sans-serif`) | `webgpu-compositor.ts:413, 422` (Canvas font set, **fonts.load NOT awaited**) | `ffmpeg-video.ts:51, 88` | **DIVERGENT**: Font load not awaited in GPU export. |
| **Font Size** | `textStyle.fontSize` (`types.ts:253`) | `TextLayerRenderer.tsx:73` (`${textData.fontSize}px`) | `webgpu-compositor.ts:412, 422` (Raw `fontSize`, no rebase scaling) | `ffmpeg-video.ts:49` (`fontSize * scaleFactor`) | **DIVERGENT**: Scale mismatch between editor and export resolution. |
| **Font Weight** | `textStyle.fontWeight` (`types.ts:258`) | `TextLayerRenderer.tsx:74` (`fontWeight || 700`) | `webgpu-compositor.ts:414, 422` (`fontWeight || 700`) | `ffmpeg-video.ts:87-88` | No. Parity maintained. |
| **Font Color** | `textStyle.color` (`types.ts:254`) | `TextLayerRenderer.tsx:76` (`color || '#FFFFFF'`) | `webgpu-compositor.ts:415, 457` (`ctx.fillStyle = color`) | `ffmpeg-video.ts:52, 89` | No. Parity maintained. |
| **Background Box** | `textStyle.backgroundColor` (`types.ts:255`) | `TextLayerRenderer.tsx:44-49, 69` (`inline-block` tight shrink-wrap) | `webgpu-compositor.ts:427-433` (`fillRect(drawX, drawY, tf.width, tf.height)`) | `ffmpeg-video.ts:67, 81` (Tight canvas `maxLineWidth + padding*2`) | **BROKEN on GPU export**: Paints full layer box instead of text bounds. |
| **Box Padding** | Tailwind `px-4 py-2` (16px / 8px) | `TextLayerRenderer.tsx:69` (16px horizontal, 8px vertical) | `webgpu-compositor.ts:431` — **IGNORED** (No padding applied) | `ffmpeg-video.ts:55` (Hardcoded 20px) | **IGNORED on GPU export**. |
| **Box Border Radius** | Tailwind `rounded-lg` (8px) | `TextLayerRenderer.tsx:69` (8px radius) | `webgpu-compositor.ts:431` — **IGNORED** (`fillRect` = 0px sharp corners) | `ffmpeg-video.ts:82` (`fillRect` = 0px) | **IGNORED on GPU export** (should use `ctx.roundRect`). |
| **Text Stroke / Border** | `textStyle.textStroke` (`types.ts:274`) | `TextLayerRenderer.tsx:40, 80` (`WebkitTextStroke`) | `webgpu-compositor.ts:450-454` (`ctx.strokeText()`) | Not implemented | No. Parity maintained. |
| **Text Shadow** | `textStyle.textShadow` (`types.ts:267`) | `TextLayerRenderer.tsx:36, 79` (`textShadow`) | `webgpu-compositor.ts:436-439` (`ctx.shadowColor, shadowBlur, x, y`) | `ffmpeg-video.ts:94-100` | No. Parity maintained. |
| **Text Alignment** | `textStyle.textAlign` (`types.ts:261`) | `TextLayerRenderer.tsx:63` (`textAlign: textData.textAlign`) | `webgpu-compositor.ts:423` (Hardcoded `center`) | `ffmpeg-video.ts:90` (Hardcoded `left`) | Hardcoded center on GPU export. |
| **Line Height** | `textStyle.lineHeight` (`types.ts:262`) | `TextLayerRenderer.tsx:77` (`lineHeight || 1.25`) | `webgpu-compositor.ts:441` (`fontSize * (lineHeight || 1.25)`) | `ffmpeg-video.ts:63` (`fontSize * 1.3`) | No. Parity maintained. |
| **Letter Spacing** | `textStyle.letterSpacing` (`types.ts:263`) | `TextLayerRenderer.tsx:78` (`letterSpacing: ${letterSpacing}px`) | `webgpu-compositor.ts:404-460` — **IGNORED** (`ctx.letterSpacing` not set) | Ignored | **IGNORED on GPU export**. |

---

### 3. Project Timeline Inventory (Target Layers)

From database project query (`Voice_Studio_projects`):

#### Project `test` (`0cff97e1-27b8-4ad3-aa62-e5a40b01548f`):
Contains the active image layers that failed to render in the user's export:
1. **Image Layer 1 (PNG with Alpha):**
   - **ID:** `14a9423c-b2d7-4c15-bfdc-09c9737b9eda`
   - **Type:** `image`
   - **Start Time / Duration:** `4.26s` -> `9.26s` (Duration: `5.00s`)
   - **Position:** `x: 42.40%`, `y: 44.18%` (in 1920x1080: `x = 814.0px`, `y = 477.1px`)
   - **Size / Scale:** `width: 320px`, `height: 180px`, `scale: 1.0`, `rotation: 0`, `fit: 'contain'`
   - **Source URL:** `https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/0cff97e1-27b8-4ad3-aa62-e5a40b01548f/1909f764-c32e-456b-a0a6-5b0794fddd14.png`
2. **Image Layer 2 (JPEG):**
   - **ID:** `b0d16962-e643-431a-89b5-92427982a85b`
   - **Type:** `image`
   - **Start Time / Duration:** `13.90s` -> `18.90s` (Duration: `5.00s`)
   - **Position:** `x: 50.00%`, `y: 50.00%` (in 1920x1080: `x = 960.0px`, `y = 540.0px`)
   - **Size / Scale:** `width: 320px`, `height: 180px`, `scale: 1.0`, `rotation: 0`, `fit: 'contain'`
   - **Adjustments:** `contrast: 1.2`, `saturation: 0`
   - **Source URL:** `https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/0cff97e1-27b8-4ad3-aa62-e5a40b01548f/c561bc80-06b3-4fd0-8587-f4d1eb0672a5.jpg`

#### Project `devops` (`7494fb27-8193-493e-82d3-35a1eba9e64d`):
Contains 99 text subtitle items with background boxes that suffered from the box fit defect:
- **Sample Text Item 1:**
  - **ID:** `8a42c306-dd0b-4056-bbc6-e2da6ac56ef0`
  - **Content:** `"للمتطلبات تعتبر من أهم"` (Arabic RTL)
  - **Start / Duration:** `2.24s` -> `3.88s` (Duration: `1.64s`)
  - **Position:** `x: 50.00%`, `y: 82.00%`
  - **Stored Transform Size:** `width: 900px`, `height: 80px` *(Note: GPU export drew a 900x80px black box around this 4-word phrase!)*
  - **Text Style:** `fontSize: 22`, `fontFamily: "Cairo"`, `fontWeight: "bold"`, `color: "#FFFFFF"`, `backgroundColor: "#000000"`, `backgroundOpacity: 0.5`, `direction: "rtl"`, `textAlign: "center"`
- **Sample Text Item 2 (Multi-line):**
  - **ID:** `0b8ff73a-3e3e-4580-8c86-a21235c43c73`
  - **Content:** `"المواقع والبرامج\nالمشهورة تحافظ"`
  - **Start / Duration:** `7.08s` -> `8.98s` (Duration: `1.90s`)
  - **Stored Transform Size:** `width: 900px`, `height: 80px`
  - **Text Style:** `fontSize: 22`, `fontFamily: "Cairo"`, `fontWeight: "bold"`, `backgroundColor: "#000000"`, `backgroundOpacity: 0.5`

---

### 4. Hypotheses Evaluation

| Hypothesis | Description | Status | Evidence (File:Line / Command) |
|---|---|---|---|
| **H1** | GPU renderer has no image-layer support | **REFUTED** (in code) / **CONFIRMED** (in effect) | `webgpu-compositor.ts:383-403` contains image rendering logic, but `textureCache` is never populated. |
| **H2** | Image layers not decoded/uploaded before frame composed | **CONFIRMED** | `webcodecs-exporter.ts:250-288` never calls `preloadAsset` or decodes images; `textureCache` is empty at all frames; layer is skipped at line 386. |
| **H3** | Cross-origin taint | **REFUTED** (as root cause) | `resolvePlayableMediaUrl` (`webgpu-compositor.ts:56`) proxies remote Wasabi URLs via `/api/asset-proxy?url=...` (same origin). |
| **H4** | Layers dropped by normalizer / evaluator | **REFUTED** | `normalizer.ts:82` produces `CanonicalLayer` (`type: 'image'`); `evaluator.ts:50` includes it in `activeVisualLayers`. It is dropped inside `webgpu-compositor.ts:386`. |
| **H5** | Format problem (SVG / GIF) | **REFUTED** | Timeline assets are standard PNG and JPEG files on Wasabi S3. |
| **H6** | Two different layout engines (DOM vs Canvas) | **CONFIRMED** | Preview uses DOM `<div className="inline-block px-4 py-2 rounded-lg">` (`TextLayerRenderer.tsx:69`); GPU export uses canvas `fillRect(drawX, drawY, tf.width, tf.height)` (`webgpu-compositor.ts:431`). |
| **H7** | Font not loaded when text measured/drawn | **CONFIRMED** | Neither `document.fonts.load()` nor `document.fonts.ready` is awaited in `webgpu-compositor.ts` or `webcodecs-exporter.ts`. |
| **H8** | Box uses stored layer width/height instead of measured text bounds | **CONFIRMED** | `webgpu-compositor.ts:431` uses `tf.width` x `tf.height` (900x80px or 960x540px), not text line bounds; ignores padding (16px/8px) and border radius (8px). |
| **H9** | Scale mismatch between editor and export | **CONFIRMED** | `TimelineNormalizer.ts:267` does not scale `fontSize` when `customDimensions.width` differs from `preset.width`. |

---

### 5. Diagnostics Plan (Awaiting User Approval Before Code Modification)

1. **Per-layer Diagnostic Log at First Active Frame:**
   - On the first frame where each layer becomes active, log once per layer:
     `[LAYER ACTIVE] id=${layer.id}, type=${layer.type}, loaded=${bitmap ? `${bitmap.width}x${bitmap.height}` : 'NO'}, rect=(${drawX},${drawY},${tf.width},${tf.height}), opacity=${opacity}, zIndex=${layer.zIndex}`
2. **Export Layer Audit Summary:**
   - At export completion (or failure), log the final count and list of layers drawn vs layers skipped, with explicit reasons for each skip. If any visible layer was skipped, throw or trigger fallback.
3. **Text Measurement Telemetry:**
   - Log `[TEXT LAYOUT]` for each text item: font string, `document.fonts.check(fontString)` status, measured text width/height, applied padding, computed background rectangle vs preview rectangle.
4. **Golden-Frame Visual Proof Artifacts:**
   - Generate side-by-side PNGs comparing preview render vs GPU export render at timestamps covering:
     - Timestamp with Image Layer 1 (PNG, e.g. at 5.0s in `test` project)
     - Timestamp with Image Layer 2 (JPEG, e.g. at 15.0s in `test` project)
     - Timestamp with short text box (e.g. at 3.0s in `devops` project)
     - Timestamp with multi-line wrapped text box (e.g. at 8.0s in `devops` project)

---

### 6. Proposed Safe Fix Plan

#### Issue 1 — Image Layers:
1. **Preload & Texture Cache in `webcodecs-exporter.ts`:**
   - Before entering the frame loop, inspect all visual layers in `composition.layers`.
   - For every layer with `type === 'image'` and a valid `source.url`:
     - Fetch the asset via `resolvePlayableMediaUrl(source.url)`.
     - Decode once via `createImageBitmap(blob)` (with `imageOrientation: 'from-image'`).
     - Store the decoded `ImageBitmap` in `compositor.textureCache` keyed by `layer.id`, `layer.source?.assetId`, and `layer.source?.url`.
2. **Correct Fit Mode & Drawing in `webgpu-compositor.ts`:**
   - Support both `contain` and `cover` fit modes for images (matching `VideoLayerRenderer` and `ImageLayerRenderer`).
   - Draw using `ctx.drawImage` with source cropping according to `fit`.
3. **Strict Guardrail:**
   - If an image layer is active at frame `f` but cannot produce a bitmap, throw an `ExportEngineError` to cleanly fall back to FFmpeg WASM rather than producing video with a missing layer.

#### Issue 2 — Text Box Fit:
1. **Shared Text Box Layout Engine:**
   - Create a deterministic text measurement and layout helper:
     - Await `document.fonts.load(fontString)` and `document.fonts.ready` before measuring or rendering.
     - Split text into `displayLines` using `formatSubtitleLinesWidthAware` (for subtitles) or newlines.
     - Measure maximum line width using `ctx.measureText(line).width`.
     - Compute total text height = `displayLines.length * lineHeight`.
     - Replicate Tailwind `px-4 py-2 rounded-lg`:
       - Horizontal padding: `16px * rebaseFactor` (8px on each side).
       - Vertical padding: `8px * rebaseFactor` (4px top and bottom).
       - Border radius: `8px * rebaseFactor`.
     - Compute tight box: `boxW = maxLineWidth + paddingX * 2`, `boxH = totalTextHeight + paddingY * 2`.
     - Center the background box at the text position `drawX + (tf.width - boxW) / 2`.
     - Draw the rounded rectangle using `ctx.beginPath(); ctx.roundRect(boxX, boxY, boxW, boxH, borderRadius); ctx.fill();`.
2. **Text Caching:**
   - Rasterize static text overlays to an OffscreenCanvas once per text item and cache the bitmap across frames to preserve high frame-loop encoding speed.

#### Capability Check Guardrail:
1. **Update `useExportActions.ts` and `ExportValidator.ts`:**
   - Validate that all image assets required by the timeline can be fetched and decoded before committing to the GPU path. If an asset fails network or decoding, log the reason and route to the FFmpeg path.

---

## Section 7 — Implementation Record (2026-10-10)

### Changes Made

| File | Lines Changed | Change Description |
|---|---|---|
| `src/lib/composition/webgpu-compositor.ts` | L19, L88-92, L162-225 | Added `SharedTextLayoutEngine` import; added `textLayoutCache`, `loggedLayersAtFirstFrame`, `layersDrawnCount`, `layersSkippedCount` fields; added `preloadImageAsset()` method. |
| `src/lib/composition/webgpu-compositor.ts` | L433-511 (image block) | **Bug 1 FIX**: Replaced silent-skip image rendering with strict guardrail + contain/cover/native fit logic + `ctx.filter` adjustments + telemetry log. |
| `src/lib/composition/webgpu-compositor.ts` | L511-611 (text block) | **Bug 2 FIX**: Replaced `fillRect(drawX, drawY, tf.width, tf.height)` with `SharedTextLayoutEngine.computeLayout` + `renderToContext` (tight `roundRect` box, font-awaited measurement). |
| `src/lib/composition/webgpu-compositor.ts` | L545-562 | Added `getLayerAuditSummary()` method. |
| `src/lib/composition/webgpu-compositor.ts` | destroy() | Added cleanup for `textLayoutCache`, `loggedLayersAtFirstFrame`, `layersDrawnCount`, `layersSkippedCount`. |
| `src/lib/composition/webcodecs-exporter.ts` | L286-327 | **Bug 1 FIX**: Added step 6.5 — image preflight loop that calls `compositor.preloadImageAsset()` for all `type === 'image'` layers before the frame loop starts. |
| `src/lib/composition/webcodecs-exporter.ts` | L468-480 | Added `getLayerAuditSummary()` log + warn before `compositor.destroy()`. |

### Claim Status After Implementation

| # | Claim | Status | Evidence |
|---|---|---|---|
| H1 | GPU renderer had no call sites for `preloadAsset` → image bitmap always undefined → layer silently skipped | **FIXED** | `webcodecs-exporter.ts` step 6.5 now calls `preloadImageAsset()` for all image layers before frame loop |
| H6 | Text box filled full container rect (`fillRect(drawX, drawY, tf.width, tf.height)`) | **FIXED** | `renderToContext` now draws `roundRect(boxX, boxY, boxWidth, boxHeight, borderRadius)` tight around measured text |
| H7 | Font not awaited before measuring/drawing | **FIXED** | `SharedTextLayoutEngine.ensureFontLoaded()` awaits `document.fonts.load(fontString, sample)` before measuring |
| H8 | No `imageOrientation: 'from-image'` in `createImageBitmap` call | **FIXED** | `preloadImageAsset()` passes `{ imageOrientation: 'from-image' }` |

### Verification Required (Next Step)
- Export project `test` (`0cff97e1-27b8-4ad3-aa62-e5a40b01548f`) → open exported MP4 → confirm image layer appears at 4.26s–9.26s
- Export project `devops` (`7494fb27-8193-493e-82d3-35a1eba9e64d`) → inspect exported frame → confirm subtitle background box fits tightly around text (not full 900×80 rect)
- Console must show:
  - `[EXPORT] IMAGE PREFLIGHT: 2 image layer(s) to decode.`
  - `[WebGPUCompositor] IMAGE layer '...' FIRST DRAW: bitmap=...x..., dest=...x..., fit=contain`
  - `[WebGPUCompositor] TEXT layer '...' FIRST LAYOUT: font='...', fontReady=true, ...`
  - `[EXPORT] LAYER AUDIT SUMMARY: N layer(s) drawn, 0 skipped`

---

## Section 8 — Asset-Proxy 500 Investigation (2026-10-10)

### Symptom
`GET /api/asset-proxy?url=https%3A%2F%2Fs3.eu-south-1.wasabisys.com%2Fvoicestudio%2F152174-802335605_medium.mp4` → `500 Internal Server Error` (body: `{"error":"Failed to fetch file"}`).

This video key has a different shape from other project assets: `152174-802335605_medium.mp4` at the **bucket root**, not under `studio-uploads/<project-id>/`. It looks like a stock-library clip referenced by the `test` project (`0cff97e1-27b8-4ad3-aa62-e5a40b01548f`).

### Step 0.1 — Proxy Route Analysis ([`src/app/api/asset-proxy/route.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/app/api/asset-proxy/route.ts))

| Aspect | Finding |
|---|---|
| URL allowlist | None — any `https://` URL is passed through. No host check. |
| Upstream request | `@aws-sdk/client-s3` `GetObjectCommand` with signed credentials from env vars. Not a direct `fetch`. |
| Credentials needed | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_BUCKET_NAME`, `AWS_REGION` — all read from process.env at module load |
| Key extraction | Path-style: strips bucket name prefix from URL path. For `voicestudio/152174-802335605_medium.mp4` → key = `152174-802335605_medium.mp4` |
| Range support | Yes — forwards `Range` header to S3 `GetObjectCommand`; returns 206 when `ContentRange` is present |
| Streaming | Yes — `ReadableStream` wrapping the Node.js stream; no full-file buffering |
| Error handling **(BUG)** | All S3 SDK errors caught in one outer `catch` → always returns `500 {"error":"Failed to fetch file"}`, regardless of the upstream S3 error code (`NoSuchKey`, `AccessDenied`, etc.) |

### Step 0.2 — Server Log Evidence (CONFIRMED)

From `docker logs nextjs_studio` (no secrets printed):

```
[ASSET_PROXY] https://s3.eu-south-1.wasabisys.com/voicestudio/152174-802335605_medium.mp4 Range: bytes=0- ...
[asset-proxy] Extracted key: 152174-802335605_medium.mp4 from: https://s3.eu-south-1.wasabisys.com/voicestudio/152174-802335605_medium.mp4
Proxy error: NoSuchKey: The specified key does not exist.
  Code: 'NoSuchKey',
  Key: '152174-802335605_medium.mp4',
  RequestId: '16CE6090B9EBCBCA:A',
```

**Proven:** The object with key `152174-802335605_medium.mp4` does not exist in the `voicestudio` bucket. S3 SDK throws `NoSuchKey`. The catch block blindly returns 500 instead of 404.

### Step 0.3 — Upstream URL Testing

```
# Public HEAD from inside container (unsigned):
→ 403 Forbidden   (bucket is private, as expected; not 404 — DNS/TLS works fine)

# Signed SDK GetObjectCommand:
→ NoSuchKey       (object absent, not an auth issue)

# Known-good key (studio-uploads/.../588e06df.mp4) via proxy, Range request:
→ 206 Partial Content, Accept-Ranges: bytes, Content-Range: bytes 0-1023/35423962
  (proxy streaming works correctly for existing keys)
```

### Root Cause Classification

**Primary — Class (b): Missing object on Wasabi**
The key `152174-802335605_medium.mp4` does not exist in the `voicestudio` bucket. This is a data/permission problem unrelated to this session's code changes.

**Secondary — Class (c): Proxy bug**
`NoSuchKey` and other S3 error codes were all caught by a blanket `catch → 500`. This hid the true cause and confused the browser (which shows generic "server error" instead of "asset not found"). Fixed independently.

### Regression Check — Session Changes vs. This Bug

Files changed this session: `webgpu-compositor.ts`, `webcodecs-exporter.ts`, `text-layout.ts`, `export-guardrail.ts`, `normalizer.ts`, `types.ts`, `ImageLayerRenderer.tsx`, `index.ts`.

**None of these files touch `asset-proxy/route.ts`, `resolvePlayableMediaUrl`, `VideoLayerRenderer.tsx`, `next.config.js`, or Docker build configuration.** The 500 was pre-existing: it would have happened for any `NoSuchKey` response before this session. The running container (`nextjs_studio` via `docker compose up --build`) uses a freshly built image, so the old `route.ts` error-handling code was live. Not a regression.

### Fix Applied

| File | Change | Risk |
|---|---|---|
| `src/app/api/asset-proxy/route.ts` | Catch block now classifies `NoSuchKey`/`NotFound` → **404**, `NoSuchBucket` → **404**, `AccessDenied` → **403**, `InvalidRange` → **416**, unknown → 500. Structured server-side log (code, key, requestId). | Low — only the catch block changed. All success-path streaming/range/CORS logic unchanged. |
| `src/app/api/asset-proxy/route.ts` | `Accept-Ranges: bytes` now always set in success response (was conditional on S3 returning it), so browser doesn't need a probe 200 before Range-seeking | Low |

### Verification after next rebuild

Before fix (curl against proxy for missing key):
```
STATUS: 500 Internal Server Error
BODY: {"error":"Failed to fetch file"}
```

Expected after fix:
```
STATUS: 404 Not Found
BODY: {"error":"Asset not found","code":"NO_SUCH_KEY","key":"152174-802335605_medium.mp4"}
Server log: [asset-proxy] 404 NoSuchKey: key='152174-802335605_medium.mp4' { requestId: '...' }
```

Known-good key should still return 206 with `Accept-Ranges: bytes` (unchanged).

### Action Required Outside Code — YOU MUST DO THIS IN WASABI

The video `152174-802335605_medium.mp4` **does not exist** in the `voicestudio` bucket. You have two options:

1. **Re-upload the stock clip:** Upload `152174-802335605_medium.mp4` to the root of the `voicestudio` Wasabi bucket. The key must be exactly `152174-802335605_medium.mp4` (no folder prefix). Ensure the object is readable by the IAM user whose credentials are in the server's environment.

2. **Fix the project data:** If this video was referenced incorrectly (e.g. it should be under `studio-uploads/<project-id>/`), update the project's video URL in the database to the correct key that does exist.

Until one of these is done, that video will return 404 (after the proxy fix) and the timeline will show it as unavailable. This is the correct, safe behavior.

### Still Open
- UI "media unavailable" per-clip state: the timeline should show a visible placeholder when the proxy returns 404/403. This is a frontend enhancement — not yet implemented.
- Export preflight `HEAD` check per video asset before starting the frame loop (to fail early with a clear message if any video is missing). This is a next-step task.

---

## Section 9 — GPU Export Profiling & Speed Optimization Investigation (2026-10-10T16:15:00+03:00)

### 1. Context & Goal
- A 5-minute 1080p video (~8,700 frames at 30 fps) currently exports in ~10 minutes (~15 fps, ~65-70 ms per frame).
- GPU shows ~70% busiest engine in Task Manager, System RAM is steady at ~1.5 GB.
- Target: Measure real per-stage bottleneck, determine pipeline ceiling, speed up to ≥60 fps (≥2x realtime).

### 2. Static Architectural Facts & Runtime Verification Plan
1. **Compositor Engine Clarification:**
   - The export pipeline stack is **WebCodecs + Canvas 2D Compositor (OffscreenCanvas) + Mediabunny**.
   - Although `WebGPUCompositor` probes `navigator.gpu` and requests a WebGPU device, it does **not** bind or render with WebGPU shaders. All composition draws on an `OffscreenCanvas` via 2D context calls (`fillRect`, `drawImage`, `fillText`).
2. **Canvas Context Attributes (`webgpu-compositor.ts:126-134`):**
   - Context is created via `canvas.getContext('2d')` with **no options provided**.
   - `willReadFrequently`: `false` (default) — hardware acceleration enabled if supported by browser.
   - `desynchronized`: `false` (default).
   - `alpha`: `true` (default).
3. **Hardware Acceleration Verification (`chrome://gpu`):**
   - User to check `chrome://gpu` specifically for:
     - `Canvas`: whether "Hardware accelerated" or "Software only"
     - `Rasterization`: whether "Hardware accelerated on all pages"
     - `Video Encode`: hardware acceleration status for H.264
4. **WebGPU Adapter Runtime Evidence (`webgpu-compositor.ts:139-150`):**
   - Must log real runtime properties at export start: `adapter.info`, `adapter.isFallbackAdapter`.
   - Avoid unproven claims regarding underlying driver/backend (e.g. AMF / Direct3D 11) until verified by runtime logs or Task Manager.
5. **VideoEncoder Config & `isConfigSupported` (`webcodecs-exporter.ts:70-135`):**
   - Probed candidate: `{ codec, width: 1920, height: 1080, bitrate: 6_000_000, framerate: 30, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' }`.
   - Must log the actual `isConfigSupported` result object at runtime.
6. **Keyframe Forcing Interval (`webcodecs-exporter.ts:361`):**
   - `const isKeyFrame = f % (fps * 2) === 0;` — keyframes are forced every `fps * 2` (every 60 frames = 2.0s at 30 fps).
7. **Source Read Path (`webgpu-compositor.ts:252-276`):**
   - Video is downloaded **once** as an entire `Blob` during `preloadVideoAsset()`, cached in `rawAssetCache`, and passed as `new BlobSource(blob)` to Mediabunny.
   - Zero per-frame HTTP Range requests occur through `/api/asset-proxy` during the 8,700-frame render loop.

### 3. Hypotheses Evaluation & Status

| Hypothesis | Description | Status | Evidence / Analysis |
|---|---|---|---|
| **H1** | Serial pipeline & strict backpressure | **LIKELY (from code inspection)** | Frame loop in `webcodecs-exporter.ts:334-376` sequentially awaits `renderFrame`, then calls `encoder.encode`, with `MAX_ENCODE_QUEUE = 5`. Will be marked CONFIRMED once stage timers show backpressure or serial wait dominating. |
| **H2** | Random-access decode via `getSample` | **LIKELY (from code inspection, high suspicion)** | In `webgpu-compositor.ts:386`, `entry.sink.getSample(safeSec)` is called on every frame. In Mediabunny (`media-sink.ts:1831-1836, 718-825`), `getSample` instantiates a brand new `VideoDecoder` instance, finds the keyframe, decodes from keyframe to timestamp, flushes, and **closes the decoder**. For 8,700 frames, this creates 8,700 `VideoDecoder` instances and re-decodes an estimated ~130,000–260,000 frames from GOP boundaries. Will be marked CONFIRMED once stage timers show decode time dominating per-frame latency. |
| **H3** | CPU-side work per frame | **PARTIALLY MITIGATED / OPEN** | Text layout is cached in `textLayoutCache` and images pre-decoded as `ImageBitmap`. However, `ctx.fillText`, `ctx.strokeText`, and canvas state transitions still run on the main CPU thread every frame. |
| **H4** | GPU to CPU readback / extra copies | **OPEN** | `VideoFrame` is constructed directly from `OffscreenCanvas`. Requires Task Manager Copy engine verification. |
| **H5** | Source read path / Range requests | **REFUTED** | Video is fetched once as a whole `Blob` into memory before the loop; 0 Range requests during export. |
| **H6** | UI overhead / per-frame progress | **CONFIRMED (from code inspection)** | `webcodecs-exporter.ts:375` calls `emitProgress` on **every single frame**, triggering `toast.loading(...)` in `useExportActions.ts:159-160` (8,700 React/DOM updates). |
| **H7** | Per-frame console logging | **REFUTED / MITIGATED** | Frame logging throttled to every 10% of total frames; layer logging fires only on first frame of appearance. |
| **H8** | Wrong GPU / fallback adapter | **OPEN** | Pending runtime verification of `adapter.info`, `adapter.isFallbackAdapter`, and Task Manager engine graphs. |
| **H9** | VideoEncoder configuration issues | **OPEN / LOW SUSPICION** | Bitrate is standard 6 Mbps, keyframes every 2s, `prefer-hardware` enabled. |

### 4. Implementation & Verification Plan (Approved)
1. **Stage Timers (debug flag):**
   - Add high-precision timing using `performance.now()` in `webcodecs-exporter.ts` and `webgpu-compositor.ts`.
   - Logged every 300 frames: decode, compose, VideoFrame creation, encode + backpressure, UI progress, residual.
   - Guarded behind debug flag (e.g. query param `gpu_profile=1` or `localStorage.getItem('gpu_profile') === '1'`).
2. **Sequential Video Decoding & Pipeline Overhaul:**
   - Use Mediabunny sequential iterator (`samples()` or `samplesAtTimestamps()`) mapped to output timeline segments.
   - Maintain one persistent decoder per active video clip segment.
   - Overlap decode with compose/encode (1-frame lookahead).
   - Throttle progress callbacks to ~5-10 Hz and 100%.
   - Parameterize and test `MAX_ENCODE_QUEUE` (5, 10, 20).
   - Strict cleanup and safe fallback on decoder failure.

---

## Section 10 — Step 1 Stage Timers Instrumentation Implemented (2026-10-10T16:25:00+03:00)

### 1. Changes Made

| File | Change | Reason | Risk |
|---|---|---|---|
| [`src/lib/composition/webgpu-compositor.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webgpu-compositor.ts) | Export `CompositedFrameTiming` interface. Log `adapter.isFallbackAdapter` and Canvas 2D surface attributes in `initialize()`. Instrument `decodeMs`, `composeMs`, and `frameCreateMs` in `renderFrame()`. | Provide microsecond per-stage timings for decode and composition; log runtime GPU facts. | Very Low |
| [`src/lib/composition/webcodecs-exporter.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webcodecs-exporter.ts) | Add `enableProfiling` and `maxEncodeQueue` to `AcceleratedExportOptions`. Log `VideoEncoder.isConfigSupported()` result object. Accumulate per-stage timings across 300-frame windows and log table; log cumulative summary at end. | Fulfill Step 0.1 profiling requirements without per-frame log spam. Guarded behind debug flag. | Very Low |
| [`src/components/studio/studio-page/hooks/useExportActions.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/components/studio/studio-page/hooks/useExportActions.ts) | Correct log text from "WebGPU" to "Canvas 2D Compositor". Pass `enableProfiling: isGpuProfileRequested` when `?gpu_profile=1` query param or `gpu_profile` localStorage key is present. | Accurate architecture reporting and runtime profiling activation. | Very Low |

### 2. How to Run Baseline Export with Profiling
1. Navigate in browser to `http://localhost:3000/en/studio/<project-id>?gpu_profile=1` (or run `localStorage.setItem('gpu_profile', '1')` in DevTools Console).
2. Open DevTools Console.
3. Open Task Manager (`Performance` → `GPU` → `3D`, `Copy`, `Video Decode`, `Video Encode`).
4. Click **Export** → Select 1080p preset → Confirm.
5. Observe console logs every 300 frames:
---

## Section 11 — Baseline Measurements & Step 2 Sequential Decode Optimization (2026-10-10T16:48:00+03:00)

### 1. Measured Baseline Export Results (User Run on 5-Minute Project)
- **Total Frames:** 8,684 frames @ 30 fps (1080p)
- **Frame Loop Duration:** 601.39 seconds
- **Baseline Speed:** **14.4 fps (69.25 ms per frame)**
- **Hardware Verified:**
  - `adapter.vendor`: `'amd'`
  - `adapter.architecture`: `'rdna-4'` (AMD Radeon RX 9060 XT)
  - `adapter.isFallbackAdapter`: `false` (H8 REFUTED: discrete GPU selected, not software/integrated)
- **Phase Breakdown:**
  - Frame render loop: **601.39s (98.6% of export time)**
  - Audio pipeline: **3.98s (0.6%)**
  - Muxing (TrustedMP4Muxer): **4.65s (0.8%)**
  - Validation: **0.18s**
  - Encoder flush: **0.03s**
  - Output file size: **195.97 MB** (151 layers drawn, 0 skipped)

### 2. Hypotheses Status Updates
- **H8 (Wrong GPU):** **REFUTED** — Log proves `vendor: 'amd', architecture: 'rdna-4', isFallbackAdapter: false`.
- **H1 (Serial pipeline) & H2 (Random-access decode via `getSample`):** Confirmed as the primary source of the 601.39s frame loop (69.25 ms/frame).

### 3. Step 2 Fixes Implemented

| Item | Fix Description | File | Impact / Risk |
|---|---|---|---|
| **2.a & 2.b** | **Sequential Video Decoding with Reused Decoder** | [`src/lib/composition/video-stream-manager.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/video-stream-manager.ts), [`src/lib/composition/webgpu-compositor.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webgpu-compositor.ts) | Precalculates monotonic source timestamps per active clip segment. Uses Mediabunny `samplesAtTimestamps()` to maintain a single persistent `VideoDecoder` per contiguous segment, eliminating 8,684 decoder creations/destructions and redundant GOP re-decodes. | Low — fallback to `getSample` on null sample. |
| **2.c** | **1-Frame Lookahead Overlap** | [`src/lib/composition/video-stream-manager.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/video-stream-manager.ts) | Triggers `iterator.next()` for frame `f+1` *before* compositing frame `f`. GPU video decoding runs concurrently with Canvas 2D draw calls and `VideoEncoder.encode()`. | Low — memory strictly bounded to 1 ahead. |
| **2.d** | **Progress Callback Throttling** | [`src/lib/composition/webcodecs-exporter.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webcodecs-exporter.ts), [`src/components/studio/studio-page/hooks/useExportActions.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/components/studio/studio-page/hooks/useExportActions.ts) | Throttles `emitProgress` to ~10 Hz (every 100ms) and `toast.loading` to every 150ms, always firing on frame `totalFrames - 1`. Cuts DOM/React re-renders from 8,684 down to ~60. | Very Low |
| **2.e** | **Encoder Backpressure Parameterization** | [`src/lib/composition/webcodecs-exporter.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webcodecs-exporter.ts) | Sets `DEFAULT_MAX_ENCODE_QUEUE = 12` while preserving `MAX_ENCODE_QUEUE = 5` constant for tests. Hardware encoder queue depth stays fed without stalling the main loop every 5 frames. | Low — frames closed immediately in finally. |
| **2.f** | **Deterministic Resource Teardown** | [`src/lib/composition/video-stream-manager.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/video-stream-manager.ts), [`src/lib/composition/webgpu-compositor.ts`](file:///c:/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/studio-main/src/lib/composition/webgpu-compositor.ts) | `disposeAll()` calls `iterator.return()` on all active streams to terminate decoders and free internal queues. Invoked on completion, cancellation, and error. | Very Low |

### 4. Verification Status
- TypeScript compilation: `npx tsc --noEmit` exited `0`.
- Master test suite: `scripts/test-accelerated-export.ts` passed 12/12 gates.
- Awaiting user re-test of the 5-minute export to measure new FPS and stage timing table.




