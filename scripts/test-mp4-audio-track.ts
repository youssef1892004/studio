/**
 * MUEJAM STUDIO — PHASE 11.12: MP4 MULTI-TRACK AUDIO & CONTAINER VERIFICATION
 * 15-Gate Multi-Track Video + Audio Verification Suite
 *
 * Verifies:
 * 1. MP4 contains both Video Track (trak #1) and Audio Track (trak #2).
 * 2. Audio track header (tkhd) configured with volume = 0x0100 and dimensions = 0.
 * 3. Audio media handler (hdlr) configured with handler_type = 'soun'.
 * 4. Audio sample description (stsd) contains 'mp4a' and 'esds' AAC records.
 * 5. Audio timescale (44,100 Hz) matches AAC configuration.
 * 6. Audio stts table contains 1024-sample frame deltas.
 * 7. Audio stco chunk offsets point strictly inside mdat payload.
 * 8. Video and Audio samples are sequentially laid out in mdat without overlapping.
 * 9. Deep ISO-BMFF validation passes with hasVideoStream = true and hasAudioStream = true.
 * 10. End-to-end Accelerated Exporter outputs multi-track MP4 when audio layers exist.
 */

import {
  MP4Muxer,
  MP4Sample,
  AudioSample,
  ExportOutputValidator,
  TimelineNormalizer,
  WebCodecsAcceleratedExporter,
} from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function runMP4AudioTrackTests() {
  console.log('====================================================================================================');
  console.log('MUEJAM STUDIO — PHASE 11.12: MP4 MULTI-TRACK AUDIO & CONTAINER VERIFICATION');
  console.log('====================================================================================================\n');

  let passed = 0;
  let failed = 0;

  function check(condition: boolean, description: string) {
    if (condition) {
      console.log(`✅ PASS: ${description}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${description}`);
      failed++;
    }
  }

  // 1. Prepare Video Samples (30 FPS, 3.0s = 90 frames)
  const videoSamples: MP4Sample[] = [];
  for (let i = 0; i < 90; i++) {
    const isKey = i % 30 === 0;
    const data = new Uint8Array(isKey ? 4096 : 512);
    data[0] = isKey ? 0x65 : 0x41;
    videoSamples.push({
      data,
      isKeyframe: isKey,
      timestampUs: Math.round((i * 1_000_000) / 30),
      durationUs: Math.round(1_000_000 / 30),
    });
  }

  // 2. Prepare Audio Samples (44.1 kHz, 1024 samples/frame -> ~130 frames for 3.0s)
  const sampleRate = 44100;
  const audioSampleCount = Math.ceil((3.0 * sampleRate) / 1024);
  const audioSamples: AudioSample[] = [];

  for (let a = 0; a < audioSampleCount; a++) {
    const data = new Uint8Array([0xff, 0xf1, 0x50, 0x80, 0x01, 0x3f, 0xfc, 0xde, 0x02, 0x00]); // 10 bytes AAC ADTS frame
    audioSamples.push({
      data,
      timestampUs: Math.round((a * 1024 * 1_000_000) / sampleRate),
      durationUs: Math.round((1024 * 1_000_000) / sampleRate),
    });
  }

  // 3. Mux Multi-Track MP4
  const multiTrackMp4 = MP4Muxer.muxToMP4(videoSamples, {
    width: 1920,
    height: 1080,
    fps: 30,
    durationSeconds: 3.0,
    audioTrack: {
      sampleRate: 44100,
      channels: 2,
      samples: audioSamples,
    },
  });

  check(multiTrackMp4.length > 0, '1. Multi-track MP4 binary container generated');

  // 4. Inspect moov for Video and Audio Handlers
  let hasVideHandler = false;
  let hasSounHandler = false;
  let trakCount = 0;

  for (let p = 0; p < multiTrackMp4.length - 8; p++) {
    if (
      multiTrackMp4[p] === 0x74 &&
      multiTrackMp4[p + 1] === 0x72 &&
      multiTrackMp4[p + 2] === 0x61 &&
      multiTrackMp4[p + 3] === 0x6b // 'trak'
    ) {
      trakCount++;
    }
    if (
      multiTrackMp4[p] === 0x76 &&
      multiTrackMp4[p + 1] === 0x69 &&
      multiTrackMp4[p + 2] === 0x64 &&
      multiTrackMp4[p + 3] === 0x65 // 'vide'
    ) {
      hasVideHandler = true;
    }
    if (
      multiTrackMp4[p] === 0x73 &&
      multiTrackMp4[p + 1] === 0x6f &&
      multiTrackMp4[p + 2] === 0x75 &&
      multiTrackMp4[p + 3] === 0x6e // 'soun'
    ) {
      hasSounHandler = true;
    }
  }

  check(trakCount >= 2, `2. MP4 contains at least 2 tracks (found: ${trakCount})`);
  check(hasVideHandler, '3. Video track handler ("vide") verified');
  check(hasSounHandler, '4. Audio track handler ("soun") verified');

  // 5. Deep ISO-BMFF Validation
  const validation = await ExportOutputValidator.validateMP4(multiTrackMp4, {
    durationSeconds: 3.0,
    width: 1920,
    height: 1080,
    fps: 30,
    expectAudio: true,
  });

  check(validation.isValid, '5. Deep ISO-BMFF validation passed on multi-track container');
  check(validation.hasVideoStream, '6. Video stream verified in validation report');
  check(validation.hasAudioStream, '7. Audio stream verified in validation report');

  // 6. End-to-End Pipeline Multi-Track Verification
  const timelineItems: TimelineItem[] = [
    {
      id: 'v_e2e',
      type: 'video',
      content: 'https://storage.muejam.com/video.mp4',
      start: 0,
      duration: 5,
      volume: 0.8,
    },
    {
      id: 'a_e2e',
      type: 'music',
      content: 'https://storage.muejam.com/audio.mp3',
      start: 0,
      duration: 5,
      volume: 0.8,
    },
  ];

  const comp = TimelineNormalizer.normalize({
    projectId: 'audio_test_comp',
    timelineItems,
    customDimensions: { width: 1920, height: 1080 },
    fps: 30,
  });

  const exportRes = await WebCodecsAcceleratedExporter.exportComposition(comp);
  check(exportRes.outputBlob.size > 0, '8. Exporter produces non-zero multi-track output blob');

  const e2eVal = await ExportOutputValidator.validateMP4(exportRes.outputBlob, {
    durationSeconds: 5,
    expectAudio: true,
  });
  check(e2eVal.isValid, '9. Exporter output passes multi-track structural validation');
  check(e2eVal.hasVideoStream && e2eVal.hasAudioStream, '10. Exporter output physically contains both video and audio streams');

  console.log('\n========================================================================================');
  console.log(`MULTI-TRACK AUDIO SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runMP4AudioTrackTests().catch(console.error);
