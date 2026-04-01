import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const KIMI_API_BASE = "https://kimi-0b05f102fff9.hosted.ghaymah.systems";

// GET /api/transcript/result/[uploadId]
// Polls Kimi AI for transcript status by uploadId (e.g. "uploads/uuid.mp4")
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ uploadId: string }> }
) {
  const { uploadId: rawId } = await params;
  const uploadId = decodeURIComponent(rawId);

  try {
    const url = `${KIMI_API_BASE}/ai/status/${uploadId}?debug=transcript`;
    console.log(`[Transcript Result] Polling Kimi: ${url}`);

    const kimiRes = await fetch(url, { signal: AbortSignal.timeout(10000) });

    if (!kimiRes.ok) {
      if (kimiRes.status === 404) {
        return NextResponse.json({ uploadId, status: "processing", message: "Not ready yet" });
      }
      return NextResponse.json(
        { uploadId, status: "error", message: `Kimi returned ${kimiRes.status}` },
        { status: kimiRes.status }
      );
    }

    const data = await kimiRes.json();
    // Expected: { segments: [...], full_text: "..." }

    if (!data.full_text && (!data.segments || data.segments.length === 0)) {
      return NextResponse.json({ uploadId, status: "processing", message: "Transcript not ready" });
    }

    return NextResponse.json({
      uploadId,
      status: "done",
      text: data.full_text || "",
      segments: data.segments || [],
    });

  } catch (err: any) {
    console.error("[Transcript Result] Error:", err);
    return NextResponse.json(
      { uploadId, status: "error", message: err.message },
      { status: 500 }
    );
  }
}
