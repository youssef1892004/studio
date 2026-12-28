/**
 * Pure import/export utilities for Muejam Studio transcripts & subtitles.
 * Supports:
 * - Export: .srt (universal), .json (lossless with word-level timestamps), .txt (plain text)
 * - Import: .srt, .vtt, .json (Muejam Studio format or array of segments), .txt
 */

export interface TranscriptWordTiming {
  word: string;
  start: number;
  end: number;
  probability?: number;
}

export interface TranscriptSegmentIO {
  start: number;
  end: number;
  text: string;
  words?: TranscriptWordTiming[];
}

export interface TranscriptExportPayload {
  format: "muejam-transcript-v1";
  fileName: string;
  language?: string;
  exportedAt: string;
  text: string;
  segments: TranscriptSegmentIO[];
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, "0");
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

export function buildSrtContent(segments: TranscriptSegmentIO[]): string {
  return segments
    .filter((s) => s.text && s.text.trim().length > 0)
    .map((seg, idx) => {
      const start = formatSrtTimestamp(seg.start);
      const end = formatSrtTimestamp(Math.max(seg.end, seg.start + 0.1));
      return `${idx + 1}\n${start} --> ${end}\n${seg.text.trim()}`;
    })
    .join("\n\n");
}

export function buildTranscriptJsonContent(payload: {
  fileName: string;
  language?: string;
  text: string;
  segments: TranscriptSegmentIO[];
}): string {
  const data: TranscriptExportPayload = {
    format: "muejam-transcript-v1",
    fileName: payload.fileName,
    language: payload.language,
    exportedAt: new Date().toISOString(),
    text: payload.text,
    segments: payload.segments,
  };
  return JSON.stringify(data, null, 2);
}

export function triggerTextDownload(
  content: string,
  fileName: string,
  mimeType: string,
): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseTimecodeToSeconds(raw: string): number {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":");
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if ([h, m, s].every(Number.isFinite)) return h * 3600 + m * 60 + s;
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if ([m, s].every(Number.isFinite)) return m * 60 + s;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function parseSrtOrVtt(rawText: string): TranscriptSegmentIO[] {
  const normalized = rawText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^WEBVTT[^\n]*\n+/i, "");

  const blocks = normalized.split(/\n{2,}/);
  const segments: TranscriptSegmentIO[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx === -1) continue;

    const timingParts = lines[timingIdx].split("-->");
    if (timingParts.length < 2) continue;

    const start = parseTimecodeToSeconds(timingParts[0]);
    const endRaw = timingParts[1].trim().split(/\s+/)[0];
    const end = Math.max(start + 0.1, parseTimecodeToSeconds(endRaw));
    const text = lines.slice(timingIdx + 1).join(" ").trim();

    if (text) {
      segments.push({ start, end, text });
    }
  }

  return segments;
}

export function parseImportedTranscript(
  rawText: string,
  fileName: string = "imported-transcript.txt",
): { text: string; segments: TranscriptSegmentIO[]; language?: string } {
  const trimmed = rawText.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    throw new Error("ملف التفريغ فارغ.");
  }

  const lowerName = fileName.toLowerCase();

  // 1. JSON format (Muejam lossless export or generic array of segments)
  if (lowerName.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawSegments = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.segments)
          ? parsed.segments
          : Array.isArray(parsed?.transcriptSegments)
            ? parsed.transcriptSegments
            : [];

      const segments: TranscriptSegmentIO[] = rawSegments
        .filter((s: any) => s && typeof s.text === "string" && s.text.trim().length > 0)
        .map((s: any, idx: number) => {
          const start = Number.isFinite(Number(s.start)) ? Number(s.start) : idx * 3;
          const end = Number.isFinite(Number(s.end))
            ? Math.max(start + 0.1, Number(s.end))
            : start + 3;
          const words = Array.isArray(s.words)
            ? s.words
                .filter((w: any) => w && typeof w.word === "string")
                .map((w: any) => ({
                  word: w.word,
                  start: Number(w.start) || start,
                  end: Number(w.end) || end,
                  ...(typeof w.probability === "number" ? { probability: w.probability } : {}),
                }))
            : undefined;
          return {
            start,
            end,
            text: s.text.trim(),
            ...(words && words.length > 0 ? { words } : {}),
          };
        });

      if (segments.length > 0) {
        const text =
          typeof parsed?.text === "string" && parsed.text.trim().length > 0
            ? parsed.text.trim()
            : segments.map((s) => s.text).join(" ");
        return {
          text,
          segments,
          language: typeof parsed?.language === "string" ? parsed.language : undefined,
        };
      }
    } catch {
      if (lowerName.endsWith(".json")) {
        throw new Error("ملف JSON غير صالح أو تالف.");
      }
    }
  }

  // 2. SRT / VTT format
  if (
    lowerName.endsWith(".srt") ||
    lowerName.endsWith(".vtt") ||
    trimmed.includes("-->")
  ) {
    const segments = parseSrtOrVtt(trimmed);
    if (segments.length === 0) {
      throw new Error("لم يتم العثور على توقيتات SRT/VTT صالحة في الملف.");
    }
    return {
      text: segments.map((s) => s.text).join(" "),
      segments,
    };
  }

  // 3. Plain text fallback (split into readable ~3s chunks)
  const sentences = trimmed
    .split(/\n+|(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let cursor = 0;
  const segments: TranscriptSegmentIO[] = sentences.map((sentence) => {
    const wordCount = Math.max(1, sentence.split(/\s+/).length);
    const dur = Math.max(2, Math.min(6, Number((wordCount * 0.45).toFixed(2))));
    const seg = { start: cursor, end: Number((cursor + dur).toFixed(2)), text: sentence };
    cursor = seg.end;
    return seg;
  });

  return {
    text: sentences.join(" "),
    segments,
  };
}
