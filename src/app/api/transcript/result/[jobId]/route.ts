import { NextRequest, NextResponse } from "next/server";
import { createTranscriptProvider } from "@/server/transcription/TranscriptProviderFactory";

export const runtime = "nodejs";

// GET /api/transcript/result/[jobId]
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;
    if (!jobId) {
      return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
    }

    if (jobId.startsWith("cached_")) {
      return NextResponse.json({ error: "Cached results should not reach this endpoint" }, { status: 400 });
    }

    const provider = createTranscriptProvider();
    const result = await provider.getJobResult(jobId);

    return NextResponse.json({
      status: "done",
      text: result.text || "",
      segments: result.segments || [],
    });
  } catch (err: any) {
    console.error("[Transcript Result API] Error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
