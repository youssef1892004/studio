import { POST } from '../src/app/api/transcript/route';
import { GET as GET_STATUS } from '../src/app/api/transcript/status/[jobId]/route';
import { GET as GET_RESULT } from '../src/app/api/transcript/result/[jobId]/route';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';

async function runSpeechTest() {
  console.log("Testing Kimi with test.mp3 (audio)...");
  const mediaPath = path.join(process.cwd(), 'test.mp3');
  if (!fs.existsSync(mediaPath)) {
    console.error("test.mp3 not found");
    return;
  }

  const mediaBuf = fs.readFileSync(mediaPath);
  process.env.TRANSCRIPTION_PROVIDER = 'kimi';

  const formData = new FormData();
  const blob = new Blob([new Uint8Array(mediaBuf)], { type: 'audio/mp3' });
  formData.append('file', blob, 'test.mp3');

  const req = new NextRequest('http://localhost:3000/api/transcript', {
    method: 'POST',
    body: formData,
  });

  const res = await POST(req);
  const data = await res.json();
  console.log("Initial response:", JSON.stringify(data, null, 2));

  if (!data.jobId) return;

  const jobId = data.jobId;
  let isCompleted = false;
  let pollCount = 0;

  while (pollCount < 40 && !isCompleted) {
    pollCount++;
    await new Promise(r => setTimeout(r, 3000));
    const statusReq = new NextRequest(`http://localhost:3000/api/transcript/status/${encodeURIComponent(jobId)}`);
    const statusRes = await GET_STATUS(statusReq, { params: Promise.resolve({ jobId }) });
    const statusData = await statusRes.json();
    console.log(`Poll #${pollCount}: Status = ${statusData.status}`);

    if (statusData.status === 'COMPLETED' || statusData.resultReady) {
      isCompleted = true;
      const resultReq = new NextRequest(`http://localhost:3000/api/transcript/result/${encodeURIComponent(jobId)}`);
      const resultRes = await GET_RESULT(resultReq, { params: Promise.resolve({ jobId }) });
      const resultData = await resultRes.json();
      console.log("Final Result text:", JSON.stringify(resultData.text));
      console.log("Final Result segments:", JSON.stringify(resultData.segments));
    }
  }
}

runSpeechTest().catch(console.error);
