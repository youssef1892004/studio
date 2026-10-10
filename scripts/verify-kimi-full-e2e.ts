import { POST } from '../src/app/api/transcript/route';
import { GET as GET_STATUS } from '../src/app/api/transcript/status/[jobId]/route';
import { GET as GET_RESULT } from '../src/app/api/transcript/result/[jobId]/route';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';

async function runFullKimiE2E() {
  console.log("==================================================");
  console.log("KIMI FULL E2E REGRESSION VERIFICATION");
  console.log("==================================================\n");

  const mediaPath = path.join(process.cwd(), 'test-video.mp4');
  if (!fs.existsSync(mediaPath)) {
    console.error("Missing test media file at", mediaPath);
    return;
  }

  const mediaBuf = fs.readFileSync(mediaPath);
  console.log(`Loaded test media file: ${mediaPath} (${mediaBuf.length} bytes)\n`);

  process.env.TRANSCRIPTION_PROVIDER = 'kimi';

  const startTime = Date.now();
  let pollCount = 0;
  let firstProcessingStatus = '';
  let finalStatus = '';
  let finalTranscript = '';
  let finalSegments: any[] = [];
  let executionError: string | null = null;

  // 1. Initial Ingest
  console.log("Step 1: Calling POST /api/transcript...");
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(mediaBuf)], { type: 'video/mp4' });
  formData.append('file', blob, 'test-video.mp4');

  const req = new NextRequest('http://localhost:3000/api/transcript', {
    method: 'POST',
    body: formData,
  });

  const res = await POST(req);
  const status = res.status;
  const data = await res.json();

  console.log(`Initial Ingest HTTP Status: ${status}`);
  console.log(`Initial Ingest Response:`, JSON.stringify(data, null, 2));

  if (status !== 201 || !data.success || !data.jobId) {
    console.error("❌ Kimi Ingest Failed!");
    return;
  }

  const jobId = data.jobId;
  const uploadId = data.uploadId;
  console.log(`\nStep 2: Starting polling loop for jobId: ${jobId}...`);

  const maxPolls = 60; // Up to 3 minutes (every 3 seconds)
  let isCompleted = false;

  while (pollCount < maxPolls && !isCompleted) {
    pollCount++;
    await new Promise(r => setTimeout(r, 3000));

    try {
      const statusReq = new NextRequest(`http://localhost:3000/api/transcript/status/${encodeURIComponent(jobId)}`);
      const params = Promise.resolve({ jobId });
      const statusRes = await GET_STATUS(statusReq, { params });

      if (!statusRes.ok) {
        console.log(`Poll #${pollCount}: Status query returned HTTP ${statusRes.status}`);
        continue;
      }

      const statusData = await statusRes.json();
      if (pollCount === 1) {
        firstProcessingStatus = statusData.status || 'UNKNOWN';
      }

      console.log(`Poll #${pollCount}: Status = ${statusData.status}, Progress = ${statusData.progress}%`);

      if (statusData.status === 'COMPLETED' || statusData.resultReady) {
        isCompleted = true;
        finalStatus = statusData.status;

        // Fetch final result
        console.log("\nStep 3: Job COMPLETED! Fetching final result...");
        const resultReq = new NextRequest(`http://localhost:3000/api/transcript/result/${encodeURIComponent(jobId)}`);
        const resultRes = await GET_RESULT(resultReq, { params });

        if (resultRes.ok) {
          const resultData = await resultRes.json();
          finalTranscript = resultData.text || '';
          finalSegments = resultData.segments || [];
          console.log(`Final Transcript Text: "${finalTranscript}"`);
          console.log(`Final Segments Count: ${finalSegments.length}`);
        } else {
          executionError = `Failed to fetch result JSON: HTTP ${resultRes.status}`;
        }
      } else if (statusData.status === 'FAILED') {
        finalStatus = 'FAILED';
        executionError = statusData.error || 'Job marked as FAILED by Ghaymah service';
        break;
      }
    } catch (err: any) {
      console.log(`Poll #${pollCount} error: ${err.message}`);
    }
  }

  const durationMs = Date.now() - startTime;

  console.log("\n==================================================");
  console.log("KIMI FULL E2E SUMMARY");
  console.log("==================================================");
  console.log(`Initial Status: ${status}`);
  console.log(`jobId: ${jobId}`);
  console.log(`uploadId: ${uploadId}`);
  console.log(`Total Poll Count: ${pollCount}`);
  console.log(`First Processing Status: ${firstProcessingStatus}`);
  console.log(`Final Status: ${finalStatus || 'TIMEOUT'}`);
  console.log(`Processing Duration: ${(durationMs / 1000).toFixed(1)}s`);
  console.log(`Final Transcript Chars: ${finalTranscript.length}`);
  console.log(`Final Segments: ${finalSegments.length}`);
  console.log(`Errors: ${executionError || 'None'}`);
}

runFullKimiE2E().catch(console.error);
