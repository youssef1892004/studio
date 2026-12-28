import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";
import { spawn } from "child_process";

function getFFmpegPath(): string | null {
  // 1. Explicit env var
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }

  // 2. Common Linux/Container system locations (where apt-get install -y ffmpeg puts it)
  const systemPaths = [
    "/usr/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
  ];
  for (const sysPath of systemPaths) {
    if (fs.existsSync(sysPath)) {
      return sysPath;
    }
  }

  // 3. ffmpeg-static require
  try {
    const staticPath = require("ffmpeg-static");
    if (typeof staticPath === "string" && fs.existsSync(staticPath)) {
      return staticPath;
    }
  } catch (e) {
    // Fallback search in node_modules if require fails
  }

  // 4. Local node_modules fallback
  const localExe = path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  if (fs.existsSync(localExe)) {
    return localExe;
  }

  // 5. Check if 'ffmpeg' is globally accessible in PATH
  try {
    const { execSync } = require("child_process");
    const checkCmd = process.platform === "win32" ? "where ffmpeg" : "which ffmpeg";
    const found = execSync(checkCmd, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split(/[\r\n]+/)[0].trim();
    if (found && fs.existsSync(found)) {
      return found;
    }
  } catch {}

  return null;
}

export type AudioExtractionStatus =
  | "extracted"
  | "passthrough_audio"
  | "no_audio_stream"
  | "ffmpeg_unavailable"
  | "extraction_failed";

export type AudioExtractionErrorCode =
  | "NO_AUDIO_STREAM"
  | "FFMPEG_UNAVAILABLE"
  | "AUDIO_EXTRACTION_FAILED";

export interface ExtractedAudioResult {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  isExtracted: boolean;
  inputKind: "audio" | "video";
  status: AudioExtractionStatus;
  errorCode?: AudioExtractionErrorCode;
  errorMessage?: string;
  durationMs: number;
  originalSizeBytes: number;
  extractedSizeBytes: number;
}

export interface ExtractedAudioFileResult {
  audioFilePath: string;
  fileName: string;
  mimeType: string;
  isExtracted: boolean;
  inputKind: "audio" | "video";
  status: AudioExtractionStatus;
  errorCode?: AudioExtractionErrorCode;
  errorMessage?: string;
  durationMs: number;
  originalSizeBytes: number;
  extractedSizeBytes: number;
}

const MAX_EXTRACTED_AUDIO_BYTES = 50 * 1024 * 1024; // 50MB hard bound on audio sent to provider
const FFMPEG_EXTRACTION_TIMEOUT_MS = 240_000; // 4-minute guard per extraction job

function sanitizeMultipartAudioFileName(originalName: string, fallbackExt: string): string {
  const rawBase = path.basename(originalName || "media", path.extname(originalName || ""));
  const cleanBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_").slice(0, 64) || "audio";
  const cleanExt = fallbackExt.startsWith(".") ? fallbackExt : `.${fallbackExt}`;
  return `${cleanBase}${cleanExt}`;
}

const AUDIO_EXT_MIME_MAP: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".opus": "audio/opus",
};

function isConfirmedMissingAudioStream(stderr: string): boolean {
  if (!stderr) return false;
  const parsedContainer = /Input #0,/i.test(stderr);
  const hasAudioStream = /Stream #\d+:\d+[^\r\n]*:\s*Audio:/i.test(stderr);
  const noMappedAudioOutput = /does not contain any stream|matches no streams/i.test(stderr);
  return parsedContainer && !hasAudioStream && noMappedAudioOutput;
}

/**
 * Extracts lightweight 16kHz mono 64kbps MP3 audio from video/heavy media buffers.
 * Skips re-encoding if the file is already a small audio file.
 * Never returns a raw video buffer on failure.
 */
export async function extractAudioForProTranscription(
  inputBuffer: Buffer,
  originalFileName: string = "media.mp4",
  mimeType: string = "video/mp4"
): Promise<ExtractedAudioResult> {
  const originalSizeBytes = inputBuffer.length;
  const normalizedMime = (mimeType || "").trim().toLowerCase();
  const rawExt = path.extname(originalFileName || "").toLowerCase();
  const inferredAudioMime = AUDIO_EXT_MIME_MAP[rawExt];
  const isAudioInput =
    normalizedMime.startsWith("audio/") ||
    ((!normalizedMime || normalizedMime === "application/octet-stream") && Boolean(inferredAudioMime));
  const effectiveAudioMime = normalizedMime.startsWith("audio/")
    ? normalizedMime
    : inferredAudioMime || mimeType;
  const inputKind: "audio" | "video" = isAudioInput ? "audio" : "video";

  const isAlreadySmallAudio =
    isAudioInput && originalSizeBytes < 15 * 1024 * 1024;

  if (isAlreadySmallAudio) {
    return {
      buffer: inputBuffer,
      fileName: originalFileName,
      mimeType: effectiveAudioMime,
      isExtracted: false,
      inputKind: "audio",
      status: "passthrough_audio",
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: originalSizeBytes,
    };
  }

  const ffmpegBinary = getFFmpegPath();
  if (!ffmpegBinary) {
    if (isAudioInput) {
      console.warn("[Transcript] FFmpeg binary not found server-side, passing through supported audio buffer");
      return {
        buffer: inputBuffer,
        fileName: originalFileName,
        mimeType: effectiveAudioMime,
        isExtracted: false,
        inputKind: "audio",
        status: "passthrough_audio",
        durationMs: 0,
        originalSizeBytes,
        extractedSizeBytes: originalSizeBytes,
      };
    }

    console.error("[Transcript] FFmpeg binary not found server-side; refusing to forward raw video buffer");
    return {
      buffer: Buffer.alloc(0),
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind: "video",
      status: "ffmpeg_unavailable",
      errorCode: "FFMPEG_UNAVAILABLE",
      errorMessage: "FFmpeg binary is not available on the server to extract audio from video.",
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  }

  const startTime = Date.now();
  const uniqueId = crypto.randomUUID();
  const tmpDir = os.tmpdir();

  const ext = rawExt || ".mp4";
  const inputTempPath = path.join(tmpDir, `input_${uniqueId}${ext}`);
  const outputTempPath = path.join(tmpDir, `output_${uniqueId}.mp3`);

  console.log(`[Transcript] Pro audio extraction started input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB file=${originalFileName}`);

  let capturedStderr = "";

  try {
    await fs.promises.writeFile(inputTempPath, inputBuffer);

    await new Promise<void>((resolve, reject) => {
      const args = [
        "-y",
        "-i", inputTempPath,
        "-vn",                  // Disable video stream
        "-acodec", "libmp3lame",// Encode to MP3
        "-b:a", "64k",          // 64kbps bitrate
        "-ar", "16000",         // 16kHz sampling rate
        "-ac", "1",             // Mono channel
        outputTempPath,
      ];

      const proc = spawn(ffmpegBinary, args);
      let stderrHead = "";
      let stderrTail = "";

      proc.stderr?.on("data", (chunk) => {
        const text = chunk.toString();
        if (stderrHead.length < 32768) {
          stderrHead += text.slice(0, 32768 - stderrHead.length);
        }
        stderrTail = (stderrTail + text).slice(-32768);
        capturedStderr = stderrHead.length < 32768 ? stderrHead : `${stderrHead}\n${stderrTail}`;
      });

      proc.on("close", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail.slice(-300)}`));
        }
      });

      proc.on("error", (err) => {
        reject(err);
      });
    });

    const extractedBuffer = await fs.promises.readFile(outputTempPath);
    const extractedSizeBytes = extractedBuffer.length;
    if (extractedSizeBytes === 0) {
      throw new Error("FFmpeg produced an empty audio output file.");
    }
    const durationMs = Date.now() - startTime;

    const baseName = path.basename(originalFileName, ext);
    const safeAudioFileName = `${baseName}_16k.mp3`;

    console.log(
      `[Transcript] Pro audio extraction completed input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB output=${(extractedSizeBytes / (1024 * 1024)).toFixed(2)}MB duration=${durationMs}ms`
    );

    return {
      buffer: extractedBuffer,
      fileName: safeAudioFileName,
      mimeType: "audio/mp3",
      isExtracted: true,
      inputKind,
      status: "extracted",
      durationMs,
      originalSizeBytes,
      extractedSizeBytes,
    };
  } catch (err: any) {
    const confirmedNoAudio = isConfirmedMissingAudioStream(capturedStderr);
    const errorCode: AudioExtractionErrorCode = confirmedNoAudio
      ? "NO_AUDIO_STREAM"
      : "AUDIO_EXTRACTION_FAILED";
    const errorMessage = confirmedNoAudio
      ? "Uploaded media contains no audio stream."
      : err?.message || "FFmpeg audio extraction failed.";

    console.error(`[Transcript] Pro audio extraction failed (${errorCode}): ${errorMessage}`);

    return {
      buffer: Buffer.alloc(0),
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind,
      status: confirmedNoAudio ? "no_audio_stream" : "extraction_failed",
      errorCode,
      errorMessage,
      durationMs: Date.now() - startTime,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  } finally {
    // Always clean up temp files safely in finally block
    await Promise.all([
      fs.promises.unlink(inputTempPath).catch(() => {}),
      fs.promises.unlink(outputTempPath).catch(() => {}),
    ]);
  }
}

/**
 * Disk-to-disk 16kHz mono 64kbps MP3 audio extraction for memory-safe transcription.
 * Operates strictly on caller-owned isolated temporary file paths without reading either
 * the source video or the extracted MP3 into a Node.js Buffer.
 * Never returns the source video path on failure or when no audio stream exists.
 */
/**
 * Streams source audio/video directly from a short-lived presigned HTTP(S) URL
 * via FFmpeg and writes only the compact 16kHz mono 64kbps MP3 to `outputFilePath`.
 * Avoids downloading multi-hundred-MB videos to container `/tmp`.
 */
export async function extractAudioFromUrlForProTranscription(params: {
  sourceUrl: string;
  outputFilePath: string;
  originalFileName: string;
  mimeType: string;
  sourceSizeBytes: number;
  signal?: AbortSignal;
}): Promise<ExtractedAudioFileResult> {
  const originalFileName = params.originalFileName || "media.mp4";
  const mimeLower = (params.mimeType || "").toLowerCase();
  const rawExt = path.extname(originalFileName).toLowerCase();
  const isAudioInput =
    mimeLower.startsWith("audio/") ||
    Boolean(rawExt && Object.prototype.hasOwnProperty.call(AUDIO_EXT_MIME_MAP, rawExt));
  const inputKind: "audio" | "video" = isAudioInput ? "audio" : "video";
  const originalSizeBytes = Math.max(0, params.sourceSizeBytes || 0);

  const ffmpegBinary = getFFmpegPath();
  if (!ffmpegBinary) {
    return {
      audioFilePath: "",
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind,
      status: "ffmpeg_unavailable",
      errorCode: "FFMPEG_UNAVAILABLE",
      errorMessage: "FFmpeg binary is not available on the server to stream-extract audio.",
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  }

  const startTime = Date.now();
  let capturedStderr = "";

  console.log(
    `[Transcript] Direct-stream Pro audio extraction started input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB kind=${inputKind}`
  );

  try {
    if (params.signal?.aborted) {
      const abortErr = new Error("Audio extraction aborted by caller.");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    await new Promise<void>((resolve, reject) => {
      const args = [
        "-y",
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-reconnect_delay_max",
        "5",
        "-i",
        params.sourceUrl,
        "-vn",
        "-acodec",
        "libmp3lame",
        "-b:a",
        "64k",
        "-ar",
        "16000",
        "-ac",
        "1",
        params.outputFilePath,
      ];

      const proc = spawn(ffmpegBinary, args, { stdio: ["ignore", "ignore", "pipe"] });
      let stderrHead = "";
      let stderrTail = "";
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        if (params.signal) {
          params.signal.removeEventListener("abort", onAbort);
        }
        if (err) reject(err);
        else resolve();
      };

      const onAbort = () => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        const abortErr = new Error("Audio extraction aborted by caller.");
        abortErr.name = "AbortError";
        finish(abortErr);
      };

      if (params.signal) {
        params.signal.addEventListener("abort", onAbort, { once: true });
      }

      const timeoutHandle = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        finish(new Error(`FFmpeg stream audio extraction timed out after ${FFMPEG_EXTRACTION_TIMEOUT_MS}ms.`));
      }, FFMPEG_EXTRACTION_TIMEOUT_MS);

      proc.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        if (stderrHead.length < 4096) {
          stderrHead = (stderrHead + text).slice(0, 4096);
        }
        stderrTail = (stderrTail + text).slice(-12288);
        capturedStderr = `${stderrHead}\n${stderrTail}`;
      });

      proc.on("error", (err) => finish(err));
      proc.on("close", (code) => {
        if (code === 0) finish();
        else finish(new Error(`FFmpeg stream extraction exited with code ${code}`));
      });
    });

    const outStat = await fs.promises.stat(params.outputFilePath);
    if (!outStat.size) {
      throw new Error("FFmpeg produced an empty audio file.");
    }
    if (outStat.size > MAX_EXTRACTED_AUDIO_BYTES) {
      throw new Error(`Extracted audio exceeds ${Math.round(MAX_EXTRACTED_AUDIO_BYTES / (1024 * 1024))}MB limit.`);
    }

    const durationMs = Date.now() - startTime;
    console.log(
      `[Transcript] Direct-stream Pro audio extraction completed output=${(outStat.size / (1024 * 1024)).toFixed(2)}MB in ${durationMs}ms`
    );

    return {
      audioFilePath: params.outputFilePath,
      fileName: sanitizeMultipartAudioFileName(originalFileName, ".mp3"),
      mimeType: "audio/mpeg",
      isExtracted: true,
      inputKind,
      status: "extracted",
      durationMs,
      originalSizeBytes,
      extractedSizeBytes: outStat.size,
    };
  } catch (err: any) {
    await fs.promises.unlink(params.outputFilePath).catch(() => {});
    if (err?.name === "AbortError" || params.signal?.aborted) {
      throw err;
    }
    if (isConfirmedMissingAudioStream(capturedStderr)) {
      return {
        audioFilePath: "",
        fileName: originalFileName,
        mimeType: "",
        isExtracted: false,
        inputKind,
        status: "no_audio_stream",
        errorCode: "NO_AUDIO_STREAM",
        errorMessage: "Uploaded media does not contain an audio stream.",
        durationMs: Date.now() - startTime,
        originalSizeBytes,
        extractedSizeBytes: 0,
      };
    }
    console.warn("[Transcript] Direct-stream extraction failed; caller may fall back to temp download:", err?.message || err);
    return {
      audioFilePath: "",
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind,
      status: "extraction_failed",
      errorCode: "AUDIO_EXTRACTION_FAILED",
      errorMessage: err?.message || "Direct-stream audio extraction failed.",
      durationMs: Date.now() - startTime,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  }
}

export async function extractAudioFileForProTranscription(params: {
  inputFilePath: string;
  outputFilePath: string;
  originalFileName?: string;
  mimeType?: string;
  sourceSizeBytes?: number;
  signal?: AbortSignal;
}): Promise<ExtractedAudioFileResult> {
  const originalFileName = params.originalFileName || "media.mp4";
  const mimeType = params.mimeType || "video/mp4";
  const stat = await fs.promises.stat(params.inputFilePath);
  const originalSizeBytes =
    typeof params.sourceSizeBytes === "number" && params.sourceSizeBytes > 0
      ? params.sourceSizeBytes
      : stat.size;

  const normalizedMime = mimeType.trim().toLowerCase();
  const rawExt = path.extname(originalFileName).toLowerCase();
  const inferredAudioMime = AUDIO_EXT_MIME_MAP[rawExt];
  const isAudioInput =
    normalizedMime.startsWith("audio/") ||
    ((!normalizedMime || normalizedMime === "application/octet-stream") && Boolean(inferredAudioMime));
  const effectiveAudioMime = normalizedMime.startsWith("audio/")
    ? normalizedMime
    : inferredAudioMime || "audio/mpeg";
  const inputKind: "audio" | "video" = isAudioInput ? "audio" : "video";

  // Small verified audio (<15MB): pass file path directly on disk without re-encoding or RAM buffering
  if (isAudioInput && originalSizeBytes > 0 && originalSizeBytes < 15 * 1024 * 1024) {
    return {
      audioFilePath: params.inputFilePath,
      fileName: sanitizeMultipartAudioFileName(originalFileName, rawExt || ".mp3"),
      mimeType: effectiveAudioMime,
      isExtracted: false,
      inputKind: "audio",
      status: "passthrough_audio",
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: stat.size,
    };
  }

  const ffmpegBinary = getFFmpegPath();
  if (!ffmpegBinary) {
    if (isAudioInput && stat.size > 0 && stat.size <= MAX_EXTRACTED_AUDIO_BYTES) {
      console.warn("[Transcript] FFmpeg binary not found server-side; passing through verified audio file path");
      return {
        audioFilePath: params.inputFilePath,
        fileName: sanitizeMultipartAudioFileName(originalFileName, rawExt || ".mp3"),
        mimeType: effectiveAudioMime,
        isExtracted: false,
        inputKind: "audio",
        status: "passthrough_audio",
        durationMs: 0,
        originalSizeBytes,
        extractedSizeBytes: stat.size,
      };
    }

    console.error("[Transcript] FFmpeg binary not found server-side; refusing to forward raw video file");
    return {
      audioFilePath: "",
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind: "video",
      status: "ffmpeg_unavailable",
      errorCode: "FFMPEG_UNAVAILABLE",
      errorMessage: "FFmpeg binary is not available on the server to extract audio from video.",
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  }

  const startTime = Date.now();
  let capturedStderr = "";

  console.log(
    `[Transcript] File-based Pro audio extraction started input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB kind=${inputKind}`
  );

  try {
    if (params.signal?.aborted) {
      const abortErr = new Error("Audio extraction aborted by caller.");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    await new Promise<void>((resolve, reject) => {
      const args = [
        "-y",
        "-i",
        params.inputFilePath,
        "-vn",
        "-acodec",
        "libmp3lame",
        "-b:a",
        "64k",
        "-ar",
        "16000",
        "-ac",
        "1",
        params.outputFilePath,
      ];

      const proc = spawn(ffmpegBinary, args, { stdio: ["ignore", "ignore", "pipe"] });
      let stderrHead = "";
      let stderrTail = "";
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        if (params.signal) {
          params.signal.removeEventListener("abort", onAbort);
        }
        if (err) reject(err);
        else resolve();
      };

      const onAbort = () => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        const abortErr = new Error("Audio extraction aborted by caller.");
        abortErr.name = "AbortError";
        finish(abortErr);
      };

      if (params.signal) {
        params.signal.addEventListener("abort", onAbort, { once: true });
      }

      const timeoutHandle = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        finish(new Error(`FFmpeg audio extraction timed out after ${FFMPEG_EXTRACTION_TIMEOUT_MS}ms.`));
      }, FFMPEG_EXTRACTION_TIMEOUT_MS);

      proc.stderr?.on("data", (chunk) => {
        const text = chunk.toString();
        if (stderrHead.length < 32768) {
          stderrHead += text.slice(0, 32768 - stderrHead.length);
        }
        stderrTail = (stderrTail + text).slice(-32768);
        capturedStderr = stderrHead.length < 32768 ? stderrHead : `${stderrHead}\n${stderrTail}`;
      });

      proc.on("close", (code) => {
        if (code === 0) {
          finish();
        } else {
          finish(new Error(`FFmpeg exited with code ${code}: ${stderrTail.slice(-300)}`));
        }
      });

      proc.on("error", (err) => {
        finish(err);
      });
    });

    const outputStat = await fs.promises.stat(params.outputFilePath);
    if (!outputStat.isFile() || outputStat.size <= 0) {
      throw new Error("FFmpeg produced an empty audio output file.");
    }
    if (outputStat.size > MAX_EXTRACTED_AUDIO_BYTES) {
      throw new Error(
        `Extracted audio file (${(outputStat.size / (1024 * 1024)).toFixed(1)}MB) exceeds 50MB provider limit.`
      );
    }

    // Reclaim the large temporary source file on disk immediately before provider submission
    if (params.inputFilePath !== params.outputFilePath) {
      await fs.promises.unlink(params.inputFilePath).catch(() => {});
    }

    const durationMs = Date.now() - startTime;
    const safeAudioFileName = sanitizeMultipartAudioFileName(originalFileName, "_16k.mp3");

    console.log(
      `[Transcript] File-based Pro audio extraction completed input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB output=${(outputStat.size / (1024 * 1024)).toFixed(2)}MB duration=${durationMs}ms`
    );

    return {
      audioFilePath: params.outputFilePath,
      fileName: safeAudioFileName,
      mimeType: "audio/mp3",
      isExtracted: true,
      inputKind,
      status: "extracted",
      durationMs,
      originalSizeBytes,
      extractedSizeBytes: outputStat.size,
    };
  } catch (err: any) {
    await fs.promises.unlink(params.outputFilePath).catch(() => {});

    if (err?.name === "AbortError" || params.signal?.aborted) {
      throw err;
    }

    if (
      err?.code === "ENOSPC" ||
      /ENOSPC|no space left on device/i.test(String(err?.message || "")) ||
      /No space left on device/i.test(capturedStderr)
    ) {
      const noSpaceErr: NodeJS.ErrnoException = new Error(
        "Temporary storage exhausted during FFmpeg audio extraction (ENOSPC)."
      );
      noSpaceErr.code = "ENOSPC";
      throw noSpaceErr;
    }

    const confirmedNoAudio = isConfirmedMissingAudioStream(capturedStderr);
    const errorCode: AudioExtractionErrorCode = confirmedNoAudio
      ? "NO_AUDIO_STREAM"
      : "AUDIO_EXTRACTION_FAILED";
    const errorMessage = confirmedNoAudio
      ? "Uploaded media contains no audio stream."
      : err?.message || "FFmpeg audio extraction failed.";

    console.error(`[Transcript] File-based Pro audio extraction failed (${errorCode}): ${errorMessage}`);

    return {
      audioFilePath: "",
      fileName: originalFileName,
      mimeType: "",
      isExtracted: false,
      inputKind,
      status: confirmedNoAudio ? "no_audio_stream" : "extraction_failed",
      errorCode,
      errorMessage,
      durationMs: Date.now() - startTime,
      originalSizeBytes,
      extractedSizeBytes: 0,
    };
  }
}
