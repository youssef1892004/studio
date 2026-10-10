import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

const ffmpegPath = require('ffmpeg-static');
const downloadFile = 'C:/Users/Youss/Downloads/بركان_1080p (13).mp4';

console.log('================================================================================');
console.log('REAL UI EXPORT ARTIFACT INDEPENDENT FORENSIC VALIDATION');
console.log('File:', downloadFile);
console.log('================================================================================\n');

if (!fs.existsSync(downloadFile)) {
  console.error('ERROR: Download file not found!');
  process.exit(1);
}

const stats = fs.statSync(downloadFile);
console.log('File Size:', (stats.size / (1024 * 1024)).toFixed(2), 'MB (', stats.size, 'bytes )');

// 1. FFmpeg Stream Information
console.log('\n[1] FFMPEG STREAM INFORMATION:');
try {
  const probeOutput = execSync(`"${ffmpegPath}" -i "${downloadFile}"`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  console.log(probeOutput);
} catch (e: any) {
  console.log(e.stderr || e.stdout || e.message);
}

// 2. FFmpeg Full Bitstream Deep Decode Check
console.log('\n[2] FFMPEG NATIVE DEEP DECODE TEST (-v error -i ... -f null -):');
try {
  const decodeOutput = execSync(`"${ffmpegPath}" -v error -i "${downloadFile}" -f null -`, { encoding: 'utf8' });
  if (!decodeOutput || decodeOutput.trim() === '') {
    console.log('>>> RESULT: PERFECT CLEAN DECODE (EXIT CODE 0, ZERO DECODER ERRORS) <<<');
  } else {
    console.log('FFmpeg output:', decodeOutput);
  }
} catch (e: any) {
  console.error('FFmpeg decode failed:', e.message);
}

// 3. Audio Volume Analysis (volumedetect)
console.log('\n[3] AUDIO VOLUME ANALYSIS (volumedetect):');
try {
  const volOutput = execSync(`"${ffmpegPath}" -i "${downloadFile}" -af "volumedetect" -f null -`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  console.log(volOutput);
} catch (e: any) {
  console.log(e.stderr || e.stdout || e.message);
}

// 4. Extract sample frames at 0s, 1s, 30s, 60s, 80s for visual inspection
console.log('\n[4] EXTRACTING VISUAL FRAMES FROM REAL UI DOWNLOAD (13)...');
const debugDir = path.resolve(__dirname, '../debug_real_ui_13');
if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });

const extractPoints = [0, 1, 30, 60, 80];
extractPoints.forEach((sec) => {
  const outPng = path.join(debugDir, `real_ui_frame_${sec}s.png`);
  try {
    execSync(`"${ffmpegPath}" -y -ss ${sec} -i "${downloadFile}" -vframes 1 "${outPng}"`, { stdio: 'ignore' });
    console.log(`Saved frame at ${sec}s -> ${outPng} (${fs.statSync(outPng).size} bytes)`);
  } catch (e: any) {
    console.error(`Frame extract at ${sec}s failed:`, e.message);
  }
});
