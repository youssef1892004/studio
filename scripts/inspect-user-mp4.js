const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

const filePath = path.resolve('e:/linux/studio/studo/بركان_1080p (9).mp4');
const tmpDir = path.resolve('e:/linux/studio/studo/.tmp_forensic');
if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

console.log('======================================================================');
console.log('MUEJAM STUDIO — REAL USER ARTIFACT FORENSIC INSPECTION');
console.log('Target:', filePath);
console.log('======================================================================\n');

// 1. File Stat
if (!fs.existsSync(filePath)) {
  console.error('File not found at:', filePath);
  process.exit(1);
}
const stat = fs.statSync(filePath);
console.log('[1] File Size:', stat.size, 'bytes (', (stat.size / 1024).toFixed(2), 'KB,', (stat.size / (1024 * 1024)).toFixed(2), 'MB )');

// 2. FFmpeg Stream Information
console.log('\n[2] Stream & Container Metadata:');
try {
  const info = execSync(`"${ffmpegPath}" -i "${filePath}" 2>&1`, { encoding: 'utf8' });
  console.log(info);
} catch (err) {
  console.log(err.stdout || err.stderr || err.message);
}

// 3. FFmpeg Full Bitstream Decode Test
console.log('\n[3] Full Bitstream Decode Test:');
try {
  const decodeOutput = execSync(`"${ffmpegPath}" -v error -i "${filePath}" -f null - 2>&1`, { encoding: 'utf8' });
  if (!decodeOutput || decodeOutput.trim() === '') {
    console.log('✅ ZERO DECODER ERRORS (Exit code 0, Clean bitstream)');
  } else {
    console.log('❌ DECODER WARNINGS/ERRORS:');
    console.log(decodeOutput);
  }
} catch (err) {
  console.log('❌ DECODER FAILURE (Exit Code Non-Zero):');
  console.log(err.stderr || err.stdout || err.message);
}

// 4. Frame Extraction for Visual Inspection
console.log('\n[4] Extracting Frames for Visual Inspection:');
const frames = [
  { ts: 0, name: 'frame_start.png' },
  { ts: 5, name: 'frame_5s.png' },
  { ts: 20, name: 'frame_20s.png' },
  { ts: 45, name: 'frame_45s.png' },
];

for (const f of frames) {
  const outPath = path.join(tmpDir, f.name);
  try {
    execSync(`"${ffmpegPath}" -y -ss ${f.ts} -i "${filePath}" -vframes 1 "${outPath}"`, { stdio: 'ignore' });
    if (fs.existsSync(outPath)) {
      const fStat = fs.statSync(outPath);
      console.log(`✅ Extracted frame at ${f.ts}s -> ${outPath} (${(fStat.size / 1024).toFixed(1)} KB)`);
    } else {
      console.log(`⚠️ Frame at ${f.ts}s could not be created`);
    }
  } catch (e) {
    console.log(`⚠️ Error extracting frame at ${f.ts}s:`, e.message);
  }
}
