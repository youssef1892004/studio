import { NextRequest, NextResponse } from "next/server";
import { createTranscriptProvider } from "@/server/transcription/TranscriptProviderFactory";
import { extractAudioForProTranscription } from "@/server/transcription/AudioExtractor";
import { getProjectById } from "@/lib/graphql";
import { MediaClassifier } from "@/lib/media/MediaClassifier";

import { getUserId } from "@/lib/server-auth";
import { calculateTranscriptionCredits } from "@/server/credits/credits.pricing";
import { reserveCredits, settleCredits, releaseCredits } from "@/server/credits/credits.service";
import { checkAndReserveTranscription, completeTranscription, rollbackTranscription } from "@/server/limits/user-limits.service";

export const runtime = "nodejs";

const UPLOAD_API_BASE = "https://upload-api-b579fab1d65a.hosted.ghaymah.systems";

// GET /api/transcript - health check
export async function GET() {
  return NextResponse.json({ status: "ok", message: "Cloud transcription ready" });
}

// POST /api/transcript - Ingest and transcribe media via configured provider
export async function POST(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized: Authentication required" }, { status: 401 });
  }

  let reservationId: string | undefined = undefined;
  let usageId: string | undefined = undefined;
  let estimatedCredits = 10; // Minimum 1 minute (10 credits) initial reservation

  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof (file as any).arrayBuffer !== "function") {
      return NextResponse.json({ error: "Missing or invalid file" }, { status: 400 });
    }

    const fileObj = file as File;

    // Reuse canonical MediaClassifier validation
    const classification = MediaClassifier.classify({ type: fileObj.type, url: fileObj.name });
    const isMedia = classification.type === 'video' || classification.type === 'audio' ||
                    fileObj.type.startsWith('video/') || fileObj.type.startsWith('audio/');

    if (!isMedia) {
      return NextResponse.json(
        { error: `Unsupported file type: ${fileObj.type || fileObj.name}` },
        { status: 415 }
      );
    }

    const durationHint = parseFloat(formData.get("duration")?.toString() || formData.get("durationSeconds")?.toString() || "0");
    if (durationHint > 0) {
      estimatedCredits = calculateTranscriptionCredits(durationHint);
    }

    const requestedMode = formData.get("mode")?.toString()?.toLowerCase() || 'pro';
    const requestedProvider = formData.get("provider")?.toString()?.toLowerCase() || 'runpod';

    // Database-level User Limit Check (Maximum 3 transcriptions per user)
    const limitReservation = await checkAndReserveTranscription(userId, requestedProvider);
    if (!limitReservation.allowed) {
      return NextResponse.json(
        {
          error: 'TRANSCRIPTION_LIMIT_REACHED',
          message: 'لقد استنفذت الحد الأقصى المسموح به للتفريغ الصوتي (3 مرات). يمكنك الترقية أو التواصل مع الدعم.',
          limits: limitReservation,
        },
        { status: 403 }
      );
    }
    usageId = limitReservation.usage_id;

    // Pre-flight Credit Reservation if user is authenticated
    if (userId) {
      const reservation = await reserveCredits(userId, 'transcription', estimatedCredits);
      if (!reservation.allowed) {
        if (usageId) {
          await rollbackTranscription(usageId, 'CREDITS_LIMIT_REACHED');
          usageId = undefined;
        }
        return NextResponse.json(
          {
            error: 'CREDITS_LIMIT_REACHED',
            message: "You don't have enough credits for transcription.",
            usage: reservation.status,
          },
          { status: 429 }
        );
      }
      reservationId = reservation.reservationId;
    }

    const provider = createTranscriptProvider(requestedProvider);

    // 1. Direct Synchronous Provider Flow (e.g., RunPod GPU for Pro mode)
    if (provider.requiresFileBuffer || provider.providerType === 'sync') {
      const initialBuffer = Buffer.from(await fileObj.arrayBuffer());
      const language = formData.get("language")?.toString();
      const profile = formData.get("profile")?.toString();

      // Extract lightweight 16kHz mono audio for Pro transcription to prevent payload 502s
      const audioExtraction = await extractAudioForProTranscription(
        initialBuffer,
        fileObj.name,
        fileObj.type
      );

      console.log(`[Transcript API] Submitting direct media buffer to ${provider.constructor.name}...`);

      let jobRes;
      try {
        jobRes = await provider.submitJob("", "", {
          fileBuffer: audioExtraction.buffer,
          fileName: audioExtraction.fileName,
          mimeType: audioExtraction.mimeType,
          language,
          profile,
        });
      } catch (jobErr) {
        if (reservationId) {
          await releaseCredits(reservationId, "transcription_job_failed");
          reservationId = undefined;
        }
        throw jobErr;
      }

      const rawDuration = jobRes.result?.metadata?.duration || 0;
      const actualDurationSec = typeof rawDuration === 'number' ? rawDuration : parseFloat(String(rawDuration)) || 0;
      const finalCredits = calculateTranscriptionCredits(actualDurationSec);

      if (reservationId) {
        await settleCredits(reservationId, finalCredits, {
          durationSeconds: actualDurationSec,
          provider: provider.constructor.name,
          fileName: fileObj.name,
        });
        reservationId = undefined;
      }

      if (usageId) {
        await completeTranscription(usageId, actualDurationSec, jobRes.jobId);
        usageId = undefined;
      }

      return NextResponse.json({
        success: true,
        jobId: jobRes.jobId,
        uploadId: null,
        url: "",
        size: fileObj.size,
        duration: jobRes.result?.metadata?.duration || "Unknown",
        fileName: fileObj.name,
        fileType: fileObj.type,
        transcript: jobRes.result?.text || "",
        segments: jobRes.result?.segments || [],
      }, { status: 201 });
    }

    // 2. Asynchronous Storage Proxy Flow (e.g., Kimi Free Provider)
    const externalForm = new FormData();
    const buffer = Buffer.from(await fileObj.arrayBuffer());
    const blob = new Blob([buffer], { type: fileObj.type });
    externalForm.append("file", blob, fileObj.name);

    console.log(`[Transcript API] Uploading ${fileObj.name} (${fileObj.size} bytes) to Wasabi proxy...`);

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

    // Cache Check for Kimi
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

    // Submit Async Job to Kimi Provider
    let jobRes;
    try {
      jobRes = await provider.submitJob(uploadData.url, uploadId);
    } catch (kimiErr) {
      if (reservationId) {
        await releaseCredits(reservationId, "transcription_async_job_failed");
        reservationId = undefined;
      }
      throw kimiErr;
    }

    if (reservationId) {
      const asyncDurationSec = typeof uploadData.duration === 'number' ? uploadData.duration : parseFloat(String(uploadData.duration)) || 0;
      const finalCredits = calculateTranscriptionCredits(asyncDurationSec);
      await settleCredits(reservationId, finalCredits, {
        durationSeconds: asyncDurationSec,
        provider: provider.constructor.name,
        fileName: fileObj.name,
      });
      reservationId = undefined;
    }

    if (usageId) {
      const asyncDurationSec = typeof uploadData.duration === 'number' ? uploadData.duration : parseFloat(String(uploadData.duration)) || 0;
      await completeTranscription(usageId, asyncDurationSec, jobRes.jobId);
      usageId = undefined;
    }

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
    if (usageId) {
      await rollbackTranscription(usageId, err.message || 'transcription_failed');
      usageId = undefined;
    }
    if (reservationId) {
      await releaseCredits(reservationId, "transcription_failed");
    }
    console.error("[Transcript API] Error:", err);
    return NextResponse.json({ error: "Transcription service error", detail: err.message }, { status: 500 });
  }
}

