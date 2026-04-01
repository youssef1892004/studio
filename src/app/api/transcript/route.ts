import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const UPLOAD_API_BASE = "https://upload-api-b579fab1d65a.hosted.ghaymah.systems";
const KIMI_API_BASE   = "https://kimi-0b05f102fff9.hosted.ghaymah.systems";

// Fetch transcript from Kimi AI service by uploadId (e.g. "uploads/uuid.mp4")
async function fetchTranscriptFromKimi(uploadId: string) {
  try {
    const url = `${KIMI_API_BASE}/ai/status/${uploadId}?debug=transcript`;
    console.log(`[Transcript] Fetching from Kimi: ${url}`);
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      console.warn(`[Transcript] Kimi returned ${res.status} for ${uploadId}`);
      return null;
    }
    const data = await res.json();
    // Expected: { segments: [...], full_text: "..." }
    return data;
  } catch (err) {
    console.warn("[Transcript] Kimi fetch failed:", err);
    return null;
  }
}

// GET /api/transcript - health check
export async function GET() {
  try {
    const res = await fetch(`${UPLOAD_API_BASE}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    return NextResponse.json({ status: res.ok ? "ok" : "error", message: text });
  } catch (err: any) {
    return NextResponse.json({ status: "error", message: err.message }, { status: 503 });
  }
}

// POST /api/transcript - Upload video + fetch transcript synchronously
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
        { error: `Unsupported file type: ${fileObj.type}. Only MP4 and MOV are supported.` },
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
      console.error(`[Transcript API] Upload error ${externalRes.status}:`, errorText);
      return NextResponse.json(
        { error: `Upload failed: ${externalRes.status}`, detail: errorText },
        { status: externalRes.status }
      );
    }

    const uploadData = await externalRes.json();
    // Shape: { id: "uploads/uuid.mp4", url, size, duration }
    const uploadId = uploadData.id;

    console.log(`[Transcript API] Upload success, id=${uploadId}. Fetching transcript from Kimi...`);

    // 2. Fetch transcript from Kimi (synchronous - API says it's ready after upload)
    const kimiData = await fetchTranscriptFromKimi(uploadId);

    return NextResponse.json({
      success: true,
      uploadId,
      url: uploadData.url,
      size: uploadData.size,
      duration: uploadData.duration,
      fileName: fileObj.name,
      fileType: fileObj.type,
      // Transcript from Kimi
      transcript: kimiData?.full_text || null,
      segments: kimiData?.segments || [],
    }, { status: 201 });

  } catch (err: any) {
    console.error("[Transcript API] Error:", err);
    return NextResponse.json({ error: err?.message || "Upload failed" }, { status: 500 });
  }
}
