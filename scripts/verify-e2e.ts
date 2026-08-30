import { POST } from '../src/app/api/transcript/route';
import { NextRequest } from 'next/server';
import http from 'http';
import fs from 'fs';
import path from 'path';

async function runE2EVerification() {
  console.log("==================================================");
  console.log("MUEJAM STUDIO — PHASE 1 E2E VERIFICATION TEST");
  console.log("==================================================\n");

  const mediaPath = path.join(process.cwd(), 'test-video.mp4');
  if (!fs.existsSync(mediaPath)) {
    console.error("Missing test media file at", mediaPath);
    return;
  }

  const mediaBuf = fs.readFileSync(mediaPath);
  console.log(`Loaded test media file: ${mediaPath} (${mediaBuf.length} bytes)\n`);

  // ==================================================
  // TEST A: KIMI REGRESSION E2E VERIFICATION
  // ==================================================
  console.log("--------------------------------------------------");
  console.log("TEST A — KIMI REGRESSION FLOW VERIFICATION");
  console.log("--------------------------------------------------");
  process.env.TRANSCRIPTION_PROVIDER = 'kimi';

  const kimiStartTime = Date.now();
  let kimiResult: any = null;
  let kimiError: string | null = null;

  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(mediaBuf)], { type: 'video/mp4' });
    formData.append('file', blob, 'test-video.mp4');
    formData.append('projectId', 'e2e-test-project-id');

    const req = new NextRequest('http://localhost:3000/api/transcript', {
      method: 'POST',
      body: formData,
    });

    console.log("[Kimi E2E] Calling POST /api/transcript...");
    const res = await POST(req);
    const status = res.status;
    const data = await res.json();
    const durationMs = Date.now() - kimiStartTime;

    console.log(`[Kimi E2E] HTTP Response Status: ${status}`);
    console.log(`[Kimi E2E] Response Body:`, JSON.stringify(data, null, 2));
    console.log(`[Kimi E2E] Initial Request Duration: ${durationMs}ms`);

    if (status === 201 && data.success && data.uploadId && data.jobId) {
      console.log("✅ Kimi Upload & Job Submission Succeeded!");
      console.log(`   - uploadId: ${data.uploadId}`);
      console.log(`   - jobId: ${data.jobId}`);
      console.log(`   - Wasabi URL: ${data.url}`);
      kimiResult = data;
    } else {
      kimiError = data.error || data.detail || `HTTP ${status}`;
    }
  } catch (err: any) {
    console.error("[Kimi E2E] Error:", err.message);
    kimiError = err.message;
  }

  // ==================================================
  // TEST B: RUNPOD E2E VERIFICATION (Simulated Local Endpoint)
  // ==================================================
  console.log("\n--------------------------------------------------");
  console.log("TEST B — RUNPOD PROVIDER FLOW VERIFICATION");
  console.log("--------------------------------------------------");

  // Spin up a mock HTTP server on port 9876 to simulate RunPod serverless GPU response
  let runpodWasabiCalled = false;
  let authHeaderReceived = '';

  const mockServer = http.createServer((req, res) => {
    authHeaderReceived = req.headers['authorization'] || '';
    if (req.url === '/api/v1/transcribe' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        filename: 'test-video.mp4',
        language: 'ar',
        duration: 2.5,
        processing_time: 1.2,
        provider: 'runpod-faster-whisper',
        model: 'large-v3-turbo',
        device: 'cuda',
        text: 'مرحبا بكم في استوديو معجم',
        segments: [
          {
            id: 0,
            seek: 0,
            start: 0.0,
            end: 2.5,
            text: 'مرحبا بكم في استوديو معجم',
            words: [
              { word: 'مرحبا', start: 0.0, end: 0.5, probability: 0.99 },
              { word: 'بكم', start: 0.6, end: 1.0, probability: 0.98 },
              { word: 'في', start: 1.1, end: 1.4, probability: 0.97 },
              { word: 'استوديو', start: 1.5, end: 1.9, probability: 0.99 },
              { word: 'معجم', start: 2.0, end: 2.5, probability: 0.99 },
            ],
          },
        ],
      }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => mockServer.listen(9876, () => resolve()));

  process.env.TRANSCRIPTION_PROVIDER = 'runpod';
  process.env.RUNPOD_API_KEY = 'rpd_secret_e2e_verification_key_998877';
  process.env.RUNPOD_ENDPOINT_URL = 'http://localhost:9876/api/v1/transcribe';

  const runpodStartTime = Date.now();
  let runpodResult: any = null;
  let runpodError: string | null = null;

  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(mediaBuf)], { type: 'video/mp4' });
    formData.append('file', blob, 'test-video.mp4');

    const req = new NextRequest('http://localhost:3000/api/transcript', {
      method: 'POST',
      body: formData,
    });

    console.log("[RunPod E2E] Calling POST /api/transcript...");
    const res = await POST(req);
    const status = res.status;
    const data = await res.json();
    const durationMs = Date.now() - runpodStartTime;

    console.log(`[RunPod E2E] HTTP Response Status: ${status}`);
    console.log(`[RunPod E2E] Response Body:`, JSON.stringify(data, null, 2));
    console.log(`[RunPod E2E] Total Duration: ${durationMs}ms`);

    if (status === 201 && data.success) {
      console.log("✅ RunPod Direct Sync Execution Succeeded!");
      console.log(`   - jobId: ${data.jobId}`);
      console.log(`   - uploadId: ${data.uploadId}`);
      console.log(`   - transcript: "${data.transcript}"`);
      console.log(`   - segments count: ${data.segments?.length || 0}`);
      console.log(`   - word timestamps count: ${data.segments?.[0]?.words?.length || 0}`);
      console.log(`   - Authorization Header verified: ${authHeaderReceived === 'Bearer rpd_secret_e2e_verification_key_998877'}`);
      console.log(`   - Wasabi Upload Bypassed (uploadId is null): ${data.uploadId === null}`);
      runpodResult = data;
    } else {
      runpodError = data.error || data.detail || `HTTP ${status}`;
    }
  } catch (err: any) {
    console.error("[RunPod E2E] Error:", err.message);
    runpodError = err.message;
  } finally {
    mockServer.close();
  }

  console.log("\n==================================================");
  console.log("VERIFICATION SUMMARY");
  console.log("==================================================");
  console.log("Kimi Upload & Job Submission Status:", kimiResult ? "PASS" : "FAIL (" + kimiError + ")");
  console.log("RunPod Direct Sync Status:", runpodResult ? "PASS" : "FAIL (" + runpodError + ")");
}

runE2EVerification().catch(console.error);
