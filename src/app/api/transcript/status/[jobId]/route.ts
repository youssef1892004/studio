import { NextRequest, NextResponse } from "next/server";
import { createTranscriptProvider } from "@/server/transcription/TranscriptProviderFactory";

export const runtime = "nodejs";

// GET /api/transcript/status/[jobId]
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
      return NextResponse.json({
        status: "COMPLETED",
        progress: 100,
        resultReady: true
      });
    }

    const provider = createTranscriptProvider();
    const statusResult = await provider.getJobStatus(jobId);

    return NextResponse.json({
      status: statusResult.status,
      progress: statusResult.progress,
      resultReady: statusResult.status === 'COMPLETED',
      error: statusResult.error
    });
  } catch (err: any) {
    console.error("[Transcript Status API] Error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
