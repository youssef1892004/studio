# Project Rules & Reference Guide

This file serves as the primary reference for the project's architecture, key implementations, and coding standards. Consult this before making significant changes.

## 1. Tech Stack
- **Framework**: Next.js 15 (App Router)
- **Language**: TypeScript
- **Styling**: TailwindCSS
- **State**: React Hooks & Context
- **Deployment**: Vercel (assumed standard for Next.js)

## 2. Directory Structure
- `src/app`: App Router pages and layouts.
- `src/components`: UI components.
  - `studio/`: Components specific to the video editor studio.
- `src/lib`: Utilities, helpers, and configurations (e.g., FFmpeg, presets).
- `public/`: Static assets.
  - `ffmpeg/st/`: Local Single-Threaded FFmpeg files.

## 3. Critical Implementations
                            
### FFmpeg WASM (Video Export)
**Status**: Custom Local Single-Threaded Implementation.
**Reason**: CORS/COEP headers and CDN 404s prevent standard loading in the current dev environment.

**Rules for FFmpeg:**
1.  **Do NOT** use `@ffmpeg/ffmpeg` default CDN loading.
2.  **Do NOT** use Multi-Threaded (MT) version (requires `crossOriginIsolated`).
3.  **Source**: Always load `core`, `wasm`, and `worker` from local paths:
    ```typescript
    const baseURL = window.location.origin + '/ffmpeg/st';
    // coreURL: `${baseURL}/ffmpeg-core.js`
    // wasmURL: `${baseURL}/ffmpeg-core.wasm`
    // workerURL: `${baseURL}/ffmpeg-core.worker.js`
    ```
4.  **Worker**: The worker file (`ffmpeg-core.worker.js`) is manually bundled in `public/ffmpeg/st/` to fix upstream issues. **Do not overwrite it** unless necessary.

### Export Presets
- Defined in `src/lib/export-presets.ts`.
- Maps generic presets (Fast, Balanced, Pro) to FFmpeg parameters (`crf`, `preset`, `bitrate`).

## 4. Coding Standards
- **Components**: Functional components with strict TypeScript interfaces.
- **Imports**: Use absolute imports `@/` where possible.
- **Styling**: Use utility classes (Tailwind). Avoid inline styles unless dynamic.
- **Async/Await**: Prefer async/await over chains.

## 5. Environment
- Local Dev Server: `npm run dev` (usually ports 3000 or 3001).
- Browser: CORS restrictions apply. Use local proxies or local resources if network requests fail.
