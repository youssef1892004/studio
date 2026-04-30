import { NextRequest, NextResponse } from "next/server";
export interface TranscriptRecord {
  uploadId: string;
  status: "processing" | "done" | "error";
  text?: string;
  segments?: any[];
  language?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const transcriptStore = new Map<string, TranscriptRecord>();
export const runtime = "nodejs";

/**
 * POST /api/transcript/webhook
 * 
 * Receives transcript results from the transcription service.
 * The transcription service calls this endpoint when a transcript is ready.
 * 
 * Expected payload (adapt to match actual service format):
 * {
 *   "upload_id": "uploads/uuid.mp4",   // or "id", "file_id", etc.
 *   "status": "completed",             // or "done", "success", etc.  
 *   "text": "Full transcript text...",
 *   "segments": [
 *     { "start": 0.0, "end": 2.5, "text": "Hello world" },
 *     ...
 *   ],
 *   "language": "ar"
 * }
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    console.log("[Transcript Webhook] Received:", JSON.stringify(body).slice(0, 500));

    // Normalize different field name conventions used by transcription services
    const uploadId = body.upload_id || body.id || body.file_id || body.uploadId;
    const status   = body.status === "completed" || body.status === "done" || body.status === "success"
      ? "done"
      : body.status === "error" || body.status === "failed"
        ? "error"
        : "processing";

    const text     = body.text || body.transcript || body.transcription || "";
    const segments = body.segments || body.words || body.utterances || [];
    const language = body.language || body.lang || "auto";
    const error    = body.error || body.message || undefined;

    if (!uploadId) {
      return NextResponse.json({ error: "Missing upload_id in payload" }, { status: 400 });
    }

    const record: TranscriptRecord = {
      uploadId,
      status,
      text,
      segments,
      language,
      error,
      createdAt: transcriptStore.get(uploadId)?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    transcriptStore.set(uploadId, record);
    console.log(`[Transcript Webhook] Stored result for ${uploadId}, status: ${status}, chars: ${text.length}`);

    return NextResponse.json({ success: true, uploadId, status });
  } catch (err: any) {
    console.error("[Transcript Webhook] Error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// GET /api/transcript/webhook - Simple test to confirm webhook URL is reachable
export async function GET() {
  return NextResponse.json({
    message: "Transcript webhook endpoint is active",
    endpoint: "POST /api/transcript/webhook",
    stored: transcriptStore.size,
  });
}
