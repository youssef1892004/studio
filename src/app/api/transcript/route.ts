import { NextRequest, NextResponse } from "next/server";
import { createTranscriptProvider } from "@/server/transcription/TranscriptProviderFactory";
import { getProjectById } from "@/lib/graphql";

export const runtime = "nodejs";

const UPLOAD_API_BASE = "https://upload-api-b579fab1d65a.hosted.ghaymah.systems";

// GET /api/transcript - health check
export async function GET() {
  return NextResponse.json({ status: "ok", message: "Cloud transcription ready" });
}

// POST /api/transcript - Upload video and ingest into Video-to-Text backend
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

    // 1. Upload to external API (Wasabi via proxy)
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

    const projectId = formData.get("projectId")?.toString();

    // 2. Cache Check
    if (projectId) {
      try {
        const project = await getProjectById(projectId);
        if (project && project.blocks_json) {
          const items = Array.isArray(project.blocks_json) ? project.blocks_json : project.blocks_json.items || [];
          const cachedMatch = items.find((item: any) => 
            item.url === uploadData.url && item.transcriptStatus === 'done' && item.transcriptSegments
          );
          
          if (cachedMatch) {
            console.log(`[Transcript API] Cache hit for ${uploadData.url}`);
            return NextResponse.json({
              success: true,
              jobId: `cached_${uploadId}`,
              uploadId,
              url: uploadData.url,
              size: uploadData.size || fileObj.size,
              duration: uploadData.duration || "Unknown",
              fileName: fileObj.name,
              fileType: fileObj.type,
              transcript: cachedMatch.transcript,
              segments: cachedMatch.transcriptSegments,
            }, { status: 201 });
          }
        }
      } catch (cacheErr) {
        console.warn("[Transcript API] Cache check failed:", cacheErr);
      }
    }

    // 3. Submit Job to Cloud Provider
    const provider = createTranscriptProvider();
    
    // Some providers might fail on submission if URL is not accessible yet, but Wasabi should be instant
    const jobRes = await provider.submitJob(uploadData.url, uploadId);

    return NextResponse.json({
      success: true,
      jobId: jobRes.jobId,
      uploadId,
      url: uploadData.url,
      size: uploadData.size,
      duration: uploadData.duration,
      fileName: fileObj.name,
      fileType: fileObj.type,
      transcript: null,
      segments: [],
    }, { status: 201 });

  } catch (err: any) {
    console.error("[Transcript API] Error:", err);
    return NextResponse.json({ error: "Transcription service is temporarily unavailable.", detail: err.message }, { status: 503 });
  }
}
