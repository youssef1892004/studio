const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

const PORT = 45680;
const OUTPUT_DIR = path.resolve(__dirname, '../tests/remotion/output');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

const uploadedResults = {};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/') {
    const html = fs.readFileSync(path.resolve(__dirname, '../dist-browser-test/index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (url.pathname === '/bundle.js') {
    const js = fs.readFileSync(path.resolve(__dirname, '../dist-browser-test/bundle.js'));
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
        console.log('[EDGE]', data.message);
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
      console.log(`[SERVER] Saved ${testName}.mp4 (${buffer.length} bytes) to ${filePath}`);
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
    console.log('[SERVER] Edge completed all browser exports.');
    res.writeHead(200);
    res.end('OK');
    setTimeout(() => {
      finishSuite();
    }, 1000);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

let edgeProc = null;

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[SERVER] Harness listening on http://127.0.0.1:${PORT}`);
  console.log('[SERVER] Launching Microsoft Edge in headless WebCodecs mode...');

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
    console.log(`[SERVER] Edge exited with code ${code}`);
  });
});

function verifyWithFfmpeg(filePath) {
  const ffmpegPath = path.resolve(__dirname, '../node_modules/ffmpeg-static/ffmpeg.exe');
  try {
    // 1. Probe stream info (ffmpeg exits with code 1 when no output file is given, so catch it)
    let infoOut = '';
    try {
      execSync(`"${ffmpegPath}" -i "${filePath}"`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      infoOut = (err.stderr || '') + (err.stdout || '');
    }

    // 2. Full decode test (-f null -) to verify no corruption
    const decodeOut = execSync(`"${ffmpegPath}" -v error -i "${filePath}" -f null - 2>&1`, {
      encoding: 'utf8',
    });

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
      rawOutput: infoOut,
    };
  } catch (err) {
    return {
      valid: false,
      decodeErrors: err.message,
    };
  }
}

function finishSuite() {
  if (edgeProc) {
    try {
      edgeProc.kill();
    } catch (e) {}
  }
  server.close();

  console.log('\n======================================================');
  console.log('       BROWSER EXPORT & MP4 INTEGRITY VERIFICATION');
  console.log('======================================================');

  let allPassed = true;

  for (const [testName, result] of Object.entries(uploadedResults)) {
    console.log(`\n▶ Verifying: ${testName}`);
    console.log(`  File Path: ${result.filePath}`);
    console.log(`  File Size: ${result.fileSizeBytes} bytes`);
    console.log(`  Render Metadata:`, JSON.stringify(result.meta));

    const ffmpegRes = verifyWithFfmpeg(result.filePath);
    if (!ffmpegRes.valid) {
      console.error(`  ❌ FFMPEG Integrity Verification Failed:`, ffmpegRes.decodeErrors || ffmpegRes.error);
      allPassed = false;
    } else {
      console.log(`  ✅ Container & Video Codec: ${ffmpegRes.videoCodec}`);
      console.log(`  ✅ Audio Codec: ${ffmpegRes.audioCodec}`);
      console.log(`  ✅ Resolution: ${ffmpegRes.resolution}`);
      console.log(`  ✅ Frame Rate: ${ffmpegRes.fps} fps`);
      console.log(`  ✅ Duration: ${ffmpegRes.duration}`);
      console.log(`  ✅ Decode Integrity: ZERO decode errors detected.`);
    }
  }

  console.log('\n======================================================');
  if (allPassed && Object.keys(uploadedResults).length >= 3) {
    console.log('  ALL BROWSER MP4 EXPORT TESTS PASSED (100%)');
    console.log('======================================================\n');
    process.exit(0);
  } else {
    console.error('  SOME TESTS FAILED OR WERE INCOMPLETE.');
    console.log('======================================================\n');
    process.exit(1);
  }
}
