import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const UPLOAD_API_BASE = "https://upload-api-b579fab1d65a.hosted.ghaymah.systems";
const KIMI_API_BASE   = "https://kimi-0b05f102fff9.hosted.ghaymah.systems";

// Quick single attempt to fetch transcript (non-blocking)
async function tryFetchTranscript(uploadId: string) {
  try {
    const url = `${KIMI_API_BASE}/ai/status/${uploadId}?debug=transcript`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data.full_text || data.text;
    if (txt || data.segments?.length) return data;
    return null;
  } catch {
    return null;
  }
}

// GET /api/transcript - health check
export async function GET() {
  try {
    const res = await fetch(`${UPLOAD_API_BASE}/health`, { signal: AbortSignal.timeout(5000) });
    const text = await res.text();
    return NextResponse.json({ status: res.ok ? "ok" : "error", message: text });
  } catch (err: any) {
    return NextResponse.json({ status: "error", message: err.message }, { status: 503 });
  }
}

// POST /api/transcript - Upload video, return immediately, let frontend poll
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof (file as any).arrayBuffer !== "function") {
      return NextResponse.json({ error: "Missing or invalid file" }, { status: 400 });
    }

    const fileObj = file as File;
    const allowed = ["video/mp4", "video/quicktime"];
    if (!allowed.includes(fileObj.type)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${fileObj.type}` },
        { status: 415 }
      );
    }

    // 1. Upload to external API
    const externalForm = new FormData();
    const buffer = Buffer.from(await fileObj.arrayBuffer());
    const blob = new Blob([buffer], { type: fileObj.type });
    externalForm.append("file", blob, fileObj.name);

    console.log(`[Transcript API] Uploading ${fileObj.name} (${fileObj.size} bytes)...`);

    const externalRes = await fetch(`${UPLOAD_API_BASE}/upload`, {
      method: "POST",
      body: externalForm,
    });

    if (!externalRes.ok) {
      const errorText = await externalRes.text().catch(() => "Unknown error");
      return NextResponse.json({ error: `Upload failed: ${externalRes.status}`, detail: errorText }, { status: externalRes.status });
    }

    const uploadData = await externalRes.json();
    const uploadId = uploadData.id;
    console.log(`[Transcript API] Upload success, id=${uploadId}`);

    // 2. Quick single check (non-blocking, sometimes it's already ready)
    const kimiData = await tryFetchTranscript(uploadId);

    return NextResponse.json({
      success: true,
      uploadId,
      url: uploadData.url,
      size: uploadData.size,
      duration: uploadData.duration,
      fileName: fileObj.name,
      fileType: fileObj.type,
      transcript: kimiData?.full_text || null,
      segments: kimiData?.segments || [],
    }, { status: 201 });

  } catch (err: any) {
    console.error("[Transcript API] Error:", err);
    return NextResponse.json({ error: err?.message || "Upload failed" }, { status: 500 });
  }
}
