const fs = require('fs');

async function testPipeline() {
  const fileBuf = fs.readFileSync('test-video.mp4');
  const blob = new Blob([fileBuf], { type: 'video/mp4' });
  
  const formData = new FormData();
  formData.append('file', blob, 'test-video.mp4');
  // We'll pass a dummy projectId to test cache logic as well, but first run might not cache hit
  formData.append('projectId', 'dummydummy-dummy-dummy-dummy-dummydummy');

  console.log("=== Test 1: Upload ===");
  const res = await fetch('http://localhost:3000/api/transcript', {
    method: 'POST',
    body: formData
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("Upload failed:", res.status, text);
    return;
  }

  const uploadRes = await res.json();
  console.log(JSON.stringify(uploadRes, null, 2));

  if (!uploadRes.success) return;

  const jobId = uploadRes.jobId;
  const encodedJobId = encodeURIComponent(jobId);

  console.log("\n=== Test 2: Polling ===");
  let status = 'PROCESSING';
  let attempts = 0;
  
  while (status !== 'COMPLETED' && attempts < 10) {
    console.log(`Polling attempt ${attempts + 1}...`);
    const statusRes = await fetch(`http://localhost:3000/api/transcript/status/${encodedJobId}`);
    const statusData = await statusRes.json();
    console.log("Status response:", JSON.stringify(statusData, null, 2));
    
    if (statusData.status === 'COMPLETED') {
      status = 'COMPLETED';
    } else {
      await new Promise(r => setTimeout(r, 2000));
    }
    attempts++;
  }

  if (status !== 'COMPLETED') {
    console.log("Timed out waiting for completion.");
    return;
  }

  console.log("\n=== Test 3: Result ===");
  const resultRes = await fetch(`http://localhost:3000/api/transcript/result/${encodedJobId}`);
  const resultData = await resultRes.json();
  console.log("Result response:", JSON.stringify(resultData, null, 2));
  
  console.log("\n=== Test 6: Cache Verification ===");
  console.log("Re-uploading the exact same video with same projectId to test cache...");
  const formData2 = new FormData();
  formData2.append('file', blob, 'test-video.mp4');
  formData2.append('projectId', 'dummydummy-dummy-dummy-dummy-dummydummy');
  const cacheRes = await fetch('http://localhost:3000/api/transcript', {
    method: 'POST',
    body: formData2
  });
  const cacheData = await cacheRes.json();
  console.log(JSON.stringify(cacheData, null, 2));
  if (cacheData.jobId && cacheData.jobId.startsWith("cached_")) {
     console.log("CACHE HIT SUCCESSFUL!");
  } else {
     console.log("Cache miss (Expected if mock project wasn't saved to DB).");
  }
}

testPipeline().catch(console.error);
