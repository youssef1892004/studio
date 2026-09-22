/**
 * MUEJAM STUDIO — PHASE 11.14: REAL MEDIA DECODE FORENSIC SCRIPT
 * Captures real FFmpeg H.264 bitstream + real AAC bitstream, muxes with MP4Muxer,
 * and runs FFmpeg validation: `ffmpeg -v error -i output.mp4 -f null -`
 */

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { MP4Muxer, MP4Sample, AudioSample, H264SampleNormalizer } from '../src/lib/composition';

const ffmpegPath = require('ffmpeg-static');

async function runForensicAudit() {
  console.log('====================================================================================================');
  console.log('PHASE 11.14: REAL MEDIA DECODE FORENSIC AUDIT');
  console.log('====================================================================================================\n');

  const tmpDir = path.resolve(__dirname, '../.tmp_forensic');
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  // 1. Generate 3 seconds of real 1080p 30 FPS H.264 Annex-B bitstream using ffmpeg
  const rawH264File = path.join(tmpDir, 'raw_test.h264');
  const rawAacFile = path.join(tmpDir, 'raw_test.aac');

  console.log('[1/5] Generating real test H.264 elementary stream via FFmpeg...');
  execSync(`"${ffmpegPath}" -y -f lavfi -i testsrc=size=1920x1080:rate=30 -t 3 -c:v libx264 -g 30 -bf 0 -profile:v high -level 4.0 -pix_fmt yuv420p "${rawH264File}"`, { stdio: 'inherit' });

  console.log('[2/5] Generating real test AAC audio stream via FFmpeg...');
  execSync(`"${ffmpegPath}" -y -f lavfi -i sine=frequency=1000:sample_rate=44100 -t 3 -c:a aac -b:a 128k "${rawAacFile}"`, { stdio: 'inherit' });

  // 2. Read the raw H.264 elementary stream and split into access units
  const rawH264Bytes = fs.readFileSync(rawH264File);
  console.log(`\n[3/5] Raw H.264 size: ${rawH264Bytes.length} bytes`);

  // Split raw H.264 stream into individual access units (by AUD / SPS / Slice start codes)
  const nals = H264SampleNormalizer.parseAnnexBAccessUnit(new Uint8Array(rawH264Bytes));
  console.log(`Parsed ${nals.length} total NAL units from raw H.264 stream`);

  // Group NALs into frames/access units (each slice or IDR starts a new frame, SPS/PPS grouped with following IDR)
  const videoSamples: MP4Sample[] = [];
  let currentNals: typeof nals = [];
  let spsData: Uint8Array | undefined;
  let ppsData: Uint8Array | undefined;

  for (let n = 0; n < nals.length; n++) {
    const nal = nals[n];
    if (nal.type === 7) spsData = nal.data;
    if (nal.type === 8) ppsData = nal.data;

    if (nal.type === 1 || nal.type === 5) {
      currentNals.push(nal);
      // Assemble access unit
      let totalLen = 0;
      for (const un of currentNals) totalLen += 4 + un.length;
      const auBuffer = new Uint8Array(totalLen);
      let auOffset = 0;
      for (const un of currentNals) {
        const view = new DataView(auBuffer.buffer, auBuffer.byteOffset + auOffset, 4);
        view.setUint32(0, un.length);
        auBuffer.set(un.data, auOffset + 4);
        auOffset += 4 + un.length;
      }

      const isKey = currentNals.some(x => x.type === 5 || x.type === 7);
      videoSamples.push({
        data: auBuffer,
        isKeyframe: isKey,
        timestampUs: Math.round((videoSamples.length * 1_000_000) / 30),
        durationUs: Math.round(1_000_000 / 30),
      });
      currentNals = [];
    } else {
      currentNals.push(nal);
    }
  }

  console.log(`Assembled ${videoSamples.length} video samples (Target: 90 frames for 3s @ 30fps)`);

  // 3. Read the raw AAC audio frames
  const rawAacBytes = fs.readFileSync(rawAacFile);
  console.log(`Raw AAC size: ${rawAacBytes.length} bytes`);

  // Parse ADTS frames from AAC file
  const audioSamples: AudioSample[] = [];
  let aOff = 0;
  while (aOff < rawAacBytes.length - 7) {
    if (rawAacBytes[aOff] === 0xff && (rawAacBytes[aOff + 1] & 0xf0) === 0xf0) {
      const protectionAbsent = rawAacBytes[aOff + 1] & 0x01;
      const headerLen = protectionAbsent ? 7 : 9;
      const frameLen = ((rawAacBytes[aOff + 3] & 0x03) << 11) | (rawAacBytes[aOff + 4] << 3) | ((rawAacBytes[aOff + 5] & 0xe0) >> 5);
      if (frameLen < headerLen || aOff + frameLen > rawAacBytes.length) break;

      const rawPayload = rawAacBytes.subarray(aOff + headerLen, aOff + frameLen);
      audioSamples.push({
        data: new Uint8Array(rawPayload),
        timestampUs: Math.round((audioSamples.length * 1024 * 1_000_000) / 44100),
        durationUs: Math.round((1024 * 1_000_000) / 44100),
      });
      aOff += frameLen;
    } else {
      aOff++;
    }
  }

  console.log(`Parsed ${audioSamples.length} raw AAC access units`);

  // 4. Mux using MP4Muxer
  console.log('\n[4/5] Muxing Video + Audio with MP4Muxer...');
  const muxedMp4 = MP4Muxer.muxToMP4(videoSamples, {
    width: 1920,
    height: 1080,
    fps: 30,
    durationSeconds: 3.0,
    sps: spsData,
    pps: ppsData,
    audioTrack: {
      sampleRate: 44100,
      channels: 2,
      samples: audioSamples,
    },
  });

  const muxedMp4File = path.join(tmpDir, 'muxed_test.mp4');
  fs.writeFileSync(muxedMp4File, muxedMp4);
  console.log(`Saved MP4: ${muxedMp4File} (${muxedMp4.length} bytes)`);

  // 5. Test real FFmpeg decoding on the generated MP4!
  console.log('\n[5/5] Running FFmpeg decode test: ffmpeg -v error -i muxed_test.mp4 -f null - ...');
  try {
    const res = execSync(`"${ffmpegPath}" -v error -i "${muxedMp4File}" -f null -`, { encoding: 'utf8' });
    console.log('FFmpeg output:', res);
    console.log('✅ PASS: ZERO FFmpeg decoder errors!');
  } catch (err: any) {
    console.error('❌ FAIL: FFmpeg reported decoder errors:');
    console.error(err.stderr || err.stdout || err.message);
  }
}

runForensicAudit().catch(console.error);
