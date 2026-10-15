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

export interface ExtractedAudioResult {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  isExtracted: boolean;
  durationMs: number;
  originalSizeBytes: number;
  extractedSizeBytes: number;
}

/**
 * Extracts lightweight 16kHz mono 64kbps MP3 audio from video/heavy media buffers.
 * Skips re-encoding if the file is already a small audio file.
 */
export async function extractAudioForProTranscription(
  inputBuffer: Buffer,
  originalFileName: string = "media.mp4",
  mimeType: string = "video/mp4"
): Promise<ExtractedAudioResult> {
  const originalSizeBytes = inputBuffer.length;
  const isAlreadySmallAudio =
    mimeType.startsWith("audio/") && originalSizeBytes < 15 * 1024 * 1024;

  if (isAlreadySmallAudio) {
    return {
      buffer: inputBuffer,
      fileName: originalFileName,
      mimeType,
      isExtracted: false,
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: originalSizeBytes,
    };
  }

  const ffmpegBinary = getFFmpegPath();
  if (!ffmpegBinary) {
    console.warn("[Transcript] FFmpeg binary not found server-side, proceeding with original buffer");
    return {
      buffer: inputBuffer,
      fileName: originalFileName,
      mimeType,
      isExtracted: false,
      durationMs: 0,
      originalSizeBytes,
      extractedSizeBytes: originalSizeBytes,
    };
  }

  const startTime = Date.now();
  const uniqueId = crypto.randomUUID();
  const tmpDir = os.tmpdir();

  const ext = path.extname(originalFileName) || ".mp4";
  const inputTempPath = path.join(tmpDir, `input_${uniqueId}${ext}`);
  const outputTempPath = path.join(tmpDir, `output_${uniqueId}.mp3`);

  console.log(`[Transcript] Pro audio extraction started input=${(originalSizeBytes / (1024 * 1024)).toFixed(2)}MB file=${originalFileName}`);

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
      let stderr = "";

      proc.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
      });

      proc.on("close", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-300)}`));
        }
      });

      proc.on("error", (err) => {
        reject(err);
      });
    });

    const extractedBuffer = await fs.promises.readFile(outputTempPath);
    const extractedSizeBytes = extractedBuffer.length;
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
      durationMs,
      originalSizeBytes,
      extractedSizeBytes,
    };
  } catch (err: any) {
    console.error(`[Transcript] Pro audio extraction failed: ${err.message || err}`);
    // Fall back to original buffer if extraction fails (no crash)
    return {
      buffer: inputBuffer,
      fileName: originalFileName,
      mimeType,
      isExtracted: false,
      durationMs: Date.now() - startTime,
      originalSizeBytes,
      extractedSizeBytes: originalSizeBytes,
    };
  } finally {
    // Always clean up temp files safely in finally block
    await Promise.all([
      fs.promises.unlink(inputTempPath).catch(() => {}),
      fs.promises.unlink(outputTempPath).catch(() => {}),
    ]);
  }
}
