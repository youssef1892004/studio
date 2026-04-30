# FFmpeg WASM Multi-Threading & Performance Optimization – Walkthrough

We implemented a high-performance FFmpeg WASM export pipeline with conditional multi-threading and a fast-path renderer for small timelines.

## 🚀 Key Improvements

**Multi-thread capable runtime**: Uses `@ffmpeg/core-mt` when `crossOriginIsolated === true` (SharedArrayBuffer available). Adds `-threads 0` as an encoder/runtime hint.

**Single-Graph Fast Path**: Timelines with ≤ 15 overlays render in one pass (no chunking/concat overhead). Falls back to chunked rendering for larger/memory-heavy timelines.

**Self-hosted core**: FFmpeg core assets are served from `/public/ffmpeg` to avoid CDN CORP/COEP inconsistencies.

**Tight Text Rasterization**: Text is rasterized to minimal bounds (not full-canvas PNGs) and positioned precisely to match preview.

**Correct Scaling Semantics**: Backgrounds use fit-to-canvas behavior; overlays/logos/text use intrinsic scaling (`iw*scale`, `ih*scale`) to prevent unexpected resizing.

## 🧪 Verification Steps

### 1) Verify Cross-Origin Isolation + Multi-Thread Availability

Open DevTools Console on the `/studio` page during export:

**Expect:**
```text
[FFmpeg] Multi-threading available: true
[FFmpeg] Loading multi-threaded core from: /ffmpeg/mt
```

**Also verify:**
```javascript
crossOriginIsolated === true
typeof SharedArrayBuffer === 'function'
```

*If you see ST fallback, check COOP/COEP headers and blocked resources.*

### 2) Verify Single-Graph Fast Path

Export a project with fewer than 15 overlays:

**Expect:**
```text
[FFmpeg] Using Single-Graph Fast Path (...)
```

*You should NOT see chunk logs like “Encoding chunk …”.*

> **Note**: Single-graph mode is faster but can increase peak memory usage; large projects may fall back to chunked rendering.

### 3) Verify Text Positioning & Quality

Add text, move it to corners/edges, export.
Export output should match preview.
*If text looks soft, confirm rasterization accounts for devicePixelRatio.*

### 4) Verify Overlay Scaling

Add a logo overlay and scale down.
Export should preserve the logo’s intrinsic size behavior (no fit-to-canvas resizing).

## 📂 File Structure

- `/public/ffmpeg/mt/` – MT core files (ESM)
- `/public/ffmpeg/st/` – ST fallback core files (UMD)
- `/api/asset-proxy` – Ensures external assets are served with required headers (e.g., `Cross-Origin-Resource-Policy: cross-origin`) for COEP compatibility.

## ⚠️ Notes

- Restart dev server after changing `next.config.js`.
- Clear cache if an older FFmpeg core version is still being loaded.
- Watch for COEP resource errors in Console/Network.
    