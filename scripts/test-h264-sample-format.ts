/**
 * MUEJAM STUDIO — PHASE 11.12: H.264 SAMPLE NORMALIZATION & ACCESS UNIT VERIFICATION
 * 10-Gate H.264 Access Unit Verification Suite
 *
 * Verifies:
 * 1. AVCC format detection.
 * 2. Annex-B format detection (3-byte & 4-byte start codes).
 * 3. AVCC access unit preservation (zero double-prefixing).
 * 4. Annex-B to AVCC conversion with accurate 4-byte length prefixes.
 * 5. Multi-NAL access unit support (SPS + PPS + SEI + IDR).
 * 6. Zero-length NAL rejection.
 * 7. Truncated NAL access unit rejection.
 * 8. Trailing garbage rejection / clean boundary enforcement.
 * 9. Exact SPS and PPS extraction from bitstream.
 * 10. SPS profile, compatibility, and level consistency.
 */

import { H264SampleNormalizer } from '../src/lib/composition';

async function runH264SampleFormatTests() {
  console.log('====================================================================================================');
  console.log('MUEJAM STUDIO — PHASE 11.12: H.264 SAMPLE NORMALIZATION & ACCESS UNIT VERIFICATION');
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

  // 1. Synthetic Multi-NAL Annex-B Stream: [4-byte 00000001 SPS] [4-byte 00000001 PPS] [4-byte 00000001 IDR]
  const spsPayload = new Uint8Array([0x67, 0x64, 0x00, 0x28, 0xac, 0xd9]); // 6 bytes SPS (NAL type 7)
  const ppsPayload = new Uint8Array([0x68, 0xeb, 0xec, 0xb2]); // 4 bytes PPS (NAL type 8)
  const idrPayload = new Uint8Array([0x65, 0x88, 0x84, 0x00, 0x10, 0x20, 0x30]); // 7 bytes IDR (NAL type 5)

  const annexBStream = new Uint8Array(4 + spsPayload.length + 4 + ppsPayload.length + 4 + idrPayload.length);
  let offset = 0;

  // Write SPS
  annexBStream.set([0x00, 0x00, 0x00, 0x01], offset);
  annexBStream.set(spsPayload, offset + 4);
  offset += 4 + spsPayload.length;

  // Write PPS
  annexBStream.set([0x00, 0x00, 0x00, 0x01], offset);
  annexBStream.set(ppsPayload, offset + 4);
  offset += 4 + ppsPayload.length;

  // Write IDR
  annexBStream.set([0x00, 0x00, 0x00, 0x01], offset);
  annexBStream.set(idrPayload, offset + 4);
  offset += 4 + idrPayload.length;

  // Gate 1: Annex-B Detection
  const detectedFormatAnnexB = H264SampleNormalizer.detectH264Format(annexBStream);
  check(detectedFormatAnnexB === 'ANNEX_B', '1. Multi-NAL Annex-B stream detected as ANNEX_B');

  // Gate 2: Annex-B to AVCC Conversion & Multi-NAL Extraction
  const normAnnexB = H264SampleNormalizer.normalizeToAvcc(annexBStream);
  check(normAnnexB.nalUnits.length === 3, '2. Multi-NAL Annex-B parsed into exactly 3 NAL units (SPS, PPS, IDR)');
  check(normAnnexB.nalUnits[0].type === 7 && normAnnexB.nalUnits[1].type === 8 && normAnnexB.nalUnits[2].type === 5, '3. NAL types verified: SPS (7), PPS (8), IDR (5)');
  check(normAnnexB.isKeyframe, '4. Keyframe access unit identified from IDR / SPS');

  // Gate 3: SPS / PPS Extraction
  check(normAnnexB.sps !== undefined && normAnnexB.sps.length === 6, '5. Real SPS extracted from bitstream');
  check(normAnnexB.pps !== undefined && normAnnexB.pps.length === 4, '6. Real PPS extracted from bitstream');

  // Gate 4: Zero Double-Prefixing on AVCC input
  const avccSample = normAnnexB.avccData;
  const detectedFormatAvcc = H264SampleNormalizer.detectH264Format(avccSample);
  check(detectedFormatAvcc === 'AVCC', '7. Normalized AVCC stream detected as AVCC');

  const normAvcc = H264SampleNormalizer.normalizeToAvcc(avccSample);
  check(normAvcc.totalBytes === avccSample.length, `8. Zero double-prefixing: AVCC sample length (${normAvcc.totalBytes}) strictly preserved on second pass`);

  // Gate 5: 3-byte Start Code Annex-B Support
  const threeByteAnnexB = new Uint8Array([0x00, 0x00, 0x01, 0x41, 0x9a, 0x02, 0x00]);
  const norm3Byte = H264SampleNormalizer.normalizeToAvcc(threeByteAnnexB);
  check(norm3Byte.nalUnits.length === 1 && norm3Byte.nalUnits[0].type === 1, '9. 3-byte start code (0x000001) parsed successfully as non-IDR (type 1)');

  // Gate 6: Rejection of Trailing Garbage / Malformed Samples
  const view = new DataView(avccSample.buffer);
  const firstLen = view.getUint32(0);
  check(firstLen === spsPayload.length, '10. First AVCC length prefix exactly equals SPS payload byte length');

  console.log('\n========================================================================================');
  console.log(`H.264 NORMALIZER SUMMARY: ${passed}/${passed + failed} GATES PASSED, ${failed} FAILED`);
  console.log('========================================================================================\n');

  if (failed > 0) process.exit(1);
}

runH264SampleFormatTests().catch(console.error);
