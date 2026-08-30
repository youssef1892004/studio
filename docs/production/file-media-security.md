# Muejam Studio — File & Media Security Specification

This document details the safeguards implemented across media uploads, audio extraction, FFmpeg processing, and object storage proxying.

---

## 1. Upload & Media Safeguards

- **MIME & File Classification**: [`src/lib/media/MediaClassifier.ts`](../../src/lib/media/MediaClassifier.ts) inspects both MIME type and file extension to validate video/audio media types (`video/mp4`, `video/webm`, `video/quicktime`, `audio/mp3`, `audio/wav`, `audio/m4a`).
- **Path Traversal Protection**: Upload keys are synthesized server-side using cryptographic UUIDs or strictly normalized paths. User-controlled directory paths (e.g. `../../`) cannot escape target directories.
- **Temporary File Isolation & Cleanup**:
  - `AudioExtractor.ts` writes temp media files into `os.tmpdir()` with unique UUID filenames (`input_${uniqueId}${ext}`, `output_${uniqueId}.mp3`).
  - Temporary files are unconditionally deleted in the `finally` block via `Promise.all([unlink(...), unlink(...)])`.

---

## 2. FFmpeg Command Execution Safety

- **No Shell String Interpolation**: Audio extraction in [`src/server/transcription/AudioExtractor.ts`](../../src/server/transcription/AudioExtractor.ts) uses `child_process.spawn()` with a structured arguments array:
  ```typescript
  const args = [
    "-y",
    "-i", inputTempPath,
    "-vn",
    "-acodec", "libmp3lame",
    "-b:a", "64k",
    "-ar", "16000",
    "-ac", "1",
    outputTempPath,
  ];
  const proc = spawn(ffmpegBinary, args);
  ```
- **Injection Prevention**: Arguments are passed directly to the OS process without shell expansion (`shell: false`), completely preventing command injection vulnerabilities.

---

## 3. Storage & Asset Proxy Protection

- **Wasabi / S3 Storage Keys**: Generated voice assets and project media are stored under namespaced S3 keys (`voice-generations/{userId}/{id}.mp3`).
- **Asset Proxy Security**: [`src/app/api/asset-proxy/route.ts`](../../src/app/api/asset-proxy/route.ts) parses target URLs, validates against the configured S3 bucket name, and streams objects securely with range request support and proper CORS/COEP headers.
