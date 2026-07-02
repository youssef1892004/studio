import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

// POST /api/transcript/cancel/[jobId]
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;
    if (!jobId) {
      return NextResponse.json({ error: "Missing jobId" }, { status: 400 });
    }

    // Currently AssemblyAI API doesn't support active job cancellation.
    // For MVP, we just return success and let the client stop polling.
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[Transcript Cancel API] Error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
