import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const KIMI_API_BASE = "https://kimi-0b05f102fff9.hosted.ghaymah.systems";

// GET /api/transcript/result/[uploadId]
// Polls Kimi AI for transcript status by uploadId (e.g. "uploads/uuid.mp4")
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ uploadId: string[] }> }
) {
  const { uploadId: rawIdArray } = await params;
  const uploadId = decodeURIComponent(rawIdArray.join('/'));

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
    console.log(`[Transcript Result] Data from Kimi:`, JSON.stringify(data).substring(0, 200));

    // Support both `text` and `full_text` formats
    const transcriptText = data.full_text || data.text || "";

    // If we've got a 200 OK JSON from S3, the job is likely finished.
    // Even if there's no text (e.g., silent video), we shouldn't get stuck in "processing".
    // Kimi returns 404 or 403 when it's not ready. Let's just return done if we parse a JSON.
    if (Object.keys(data).length === 0) {
      // Strange Kimi response, maybe still processing?
      return NextResponse.json({ uploadId, status: "processing", message: "Empty response from Kimi", raw: data });
    }

    return NextResponse.json({
      uploadId,
      status: "done",
      text: transcriptText,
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
