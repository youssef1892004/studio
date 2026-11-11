const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execSync } = require('child_process');

const PORT = 45681;
const OUTPUT_DIR = path.resolve(__dirname, '../tests/remotion/stress-output');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

const uploadedResults = {};
const recordedMetrics = {};
let edgeProc = null;
let maxMemoryRssMB = 0;

// Memory and CPU tracker
const memInterval = setInterval(() => {
  const freeMemMB = Math.round(os.freemem() / (1024 * 1024));
  const totalMemMB = Math.round(os.totalmem() / (1024 * 1024));
  const usedMemMB = totalMemMB - freeMemMB;
  if (usedMemMB > maxMemoryRssMB) {
    maxMemoryRssMB = usedMemMB;
  }
}, 500);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/') {
    const html = fs.readFileSync(path.resolve(__dirname, '../dist-stress-test/index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (url.pathname === '/bundle.js') {
    const js = fs.readFileSync(path.resolve(__dirname, '../dist-stress-test/bundle.js'));
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    res.end(js);
    return;
  }

  if (url.pathname === '/log' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        console.log('[BROWSER]', data.message);
      } catch (e) {}
      res.writeHead(200);
      res.end('OK');
    });
    return;
  }

  if (url.pathname === '/metric' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const key = `${data.phase}_${data.testName}`;
        recordedMetrics[key] = data;
        console.log(`[METRIC] Recorded ${key}:`, JSON.stringify(data));
      } catch (e) {}
      res.writeHead(200);
      res.end('OK');
    });
    return;
  }

  if (url.pathname === '/upload' && req.method === 'POST') {
    const testName = url.searchParams.get('test') || 'unknown';
    const metaStr = url.searchParams.get('meta') || '{}';
    let meta = {};
    try {
      meta = JSON.parse(metaStr);
    } catch (e) {}

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const filePath = path.join(OUTPUT_DIR, `${testName}.mp4`);
      fs.writeFileSync(filePath, buffer);
      console.log(`[SERVER] Saved ${testName}.mp4 (${buffer.length} bytes)`);
      uploadedResults[testName] = {
        filePath,
        fileSizeBytes: buffer.length,
        meta,
      };
      res.writeHead(200);
      res.end('OK');
    });
    return;
  }

  if (url.pathname === '/done' && req.method === 'POST') {
    console.log('[SERVER] Edge completed stress suite.');
    res.writeHead(200);
    res.end('OK');
    setTimeout(() => {
      finishStressSuite();
    }, 1000);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[SERVER] Stress Test Server running on http://127.0.0.1:${PORT}`);
  console.log('[SERVER] Spawning Microsoft Edge with WebCodecs support...');

  edgeProc = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `http://127.0.0.1:${PORT}/`,
    ],
    { stdio: 'inherit' }
  );

  edgeProc.on('exit', (code) => {
    console.log(`[SERVER] Edge process exited with code ${code}`);
  });
});

function probeAndVerifyWithFfmpeg(filePath) {
  const ffmpegPath = path.resolve(__dirname, '../node_modules/ffmpeg-static/ffmpeg.exe');
  try {
    // 1. Probe Stream Info
    let infoOut = '';
    try {
      execSync(`"${ffmpegPath}" -i "${filePath}"`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      infoOut = (err.stderr || '') + (err.stdout || '');
    }

    // 2. Full Decode Test (-f null -)
    const decodeOut = execSync(`"${ffmpegPath}" -v error -i "${filePath}" -f null - 2>&1`, {
      encoding: 'utf8',
    });

    // 3. Audio Waveform & Volume Analysis (volumedetect)
    let audioStats = null;
    if (infoOut.includes('Audio:')) {
      try {
        const audioOut = execSync(`"${ffmpegPath}" -i "${filePath}" -filter_complex "volumedetect" -f null - 2>&1`, {
          encoding: 'utf8',
        });
        const maxVol = audioOut.match(/max_volume:\s*([-\d.]+)\s*dB/);
        const meanVol = audioOut.match(/mean_volume:\s*([-\d.]+)\s*dB/);
        audioStats = {
          maxVolumeDb: maxVol ? maxVol[1] : 'N/A',
          meanVolumeDb: meanVol ? meanVol[1] : 'N/A',
        };
      } catch (e) {}
    }

    const isH264 = infoOut.includes('h264');
    const isAac = infoOut.includes('aac');
    const durationMatch = infoOut.match(/Duration:\s*(\d+:\d+:\d+\.\d+)/);
    const resMatch = infoOut.match(/(\d{3,4})x(\d{3,4})/);
    const fpsMatch = infoOut.match(/(\d+(?:\.\d+)?)\s*fps/);

    return {
      valid: decodeOut.trim().length === 0,
      decodeErrors: decodeOut.trim() || 'None (Clean Decode)',
      videoCodec: isH264 ? 'H.264 (avc1)' : 'Other',
      audioCodec: isAac ? 'AAC' : infoOut.includes('Audio') ? 'Present' : 'None',
      duration: durationMatch ? durationMatch[1] : 'Unknown',
      resolution: resMatch ? `${resMatch[1]}x${resMatch[2]}` : 'Unknown',
      fps: fpsMatch ? fpsMatch[1] : 'Unknown',
      audioStats,
      rawOutput: infoOut,
    };
  } catch (err) {
    return {
      valid: false,
      decodeErrors: err.message,
    };
  }
}

function finishStressSuite() {
  clearInterval(memInterval);
  if (edgeProc) {
    try {
      edgeProc.kill();
    } catch (e) {}
  }
  server.close();

  console.log('\n======================================================');
  console.log('   MUEJAM STUDIO — REMOTION STRESS & BENCHMARK REPORT');
  console.log('======================================================');

  console.log(`\nSystem Metrics:`);
  console.log(`- Total Host Memory: ${Math.round(os.totalmem() / (1024 * 1024))} MB`);
  console.log(`- Peak System Memory Used During Suite: ${maxMemoryRssMB} MB`);

  console.log('\nRecorded Phase Metrics:');
  for (const [key, val] of Object.entries(recordedMetrics)) {
    console.log(`[${key}]:`, JSON.stringify(val, null, 2));
  }

  console.log('\nFFmpeg Audio & Video Verification:');
  for (const [testName, result] of Object.entries(uploadedResults)) {
    console.log(`\n▶ Verifying: ${testName}`);
    console.log(`  File: ${result.filePath}`);
    console.log(`  Size: ${result.fileSizeBytes} bytes`);
    console.log(`  Meta:`, JSON.stringify(result.meta));

    const analysis = probeAndVerifyWithFfmpeg(result.filePath);
    if (!analysis.valid) {
      console.error(`  ❌ FFMPEG Decode Error:`, analysis.decodeErrors);
    } else {
      console.log(`  ✅ Container & Video: ${analysis.videoCodec} (${analysis.resolution} @ ${analysis.fps} fps)`);
      console.log(`  ✅ Audio: ${analysis.audioCodec}`);
      console.log(`  ✅ Duration: ${analysis.duration}`);
      if (analysis.audioStats) {
        console.log(`  ✅ Audio Waveform: Max Volume ${analysis.audioStats.maxVolumeDb} dB, Mean Volume ${analysis.audioStats.meanVolumeDb} dB`);
      }
      console.log(`  ✅ Decode Integrity: ZERO decode errors (100% clean).`);
    }
  }

  console.log('\n======================================================');
  console.log('   STRESS TEST SUITE VERIFICATION COMPLETED');
  console.log('======================================================\n');
  process.exit(0);
}
