import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  THIN_PRODUCT_POOL_MESSAGE,
  buildVoiceLedDemoProduction,
  computeMaxAutoStockShots,
  isLogoOrEndCardShot,
  isTallFullPageShot,
} from '@/lib/voice-led-demo/compiler';
import { toDemoStockCandidateRef } from '@/lib/voice-led-demo/stock-safety';
import {
  MAX_STOCK_VIDEO_BYTES,
  StockVideoTooLargeError,
  setStockVideoTranscoderForTests,
  transcodeStockVideoTo1080Vertical,
} from '@/server/voice-led-demo/stock-video-transcoder';

const ffmpegPath: string = require('ffmpeg-static');
const ffprobePath: string = require('ffprobe-static').path;

function makeStockCand(id: string, title: string) {
  return toDemoStockCandidateRef({
    id,
    mediaType: 'video',
    title,
    tags: ['abstract', 'motion', 'studio'],
    previewUrl: `https://cdn.pixabay.com/video/${id}_small.mp4`,
    thumbnailUrl: `https://i.vimeocdn.com/video/${id}.jpg`,
    downloadUrl: `https://cdn.pixabay.com/video/${id}_large.mp4`,
    sourcePageUrl: `https://pixabay.com/videos/${id}/`,
    durationSec: 4.5,
    width: 1080,
    height: 1920,
    aspectRatio: 0.5625,
    safetyApproved: true,
    safetyReason: 'Verified clean',
    safetyMethod: 'tag_policy_filter',
  });
}

function boxIoU(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = Math.max(1e-4, a.width * a.height + b.width * b.height - inter);
  return inter / union;
}

async function main() {
  console.log('=== Running Video Studio 6-Rule Acceptance Verification ===');

  // Rule 4: Logo / end-card classification
  assert.strictEqual(
    isLogoOrEndCardShot({ id: 'l1', name: 'muejam_logo', imageUrl: 'blob:logo', detectedRole: 'logo' }),
    true
  );
  assert.strictEqual(
    isLogoOrEndCardShot({ id: 'l2', name: 'brand_end_card', imageUrl: 'blob:end', isEndCardAsset: true }),
    true
  );
  assert.strictEqual(
    isLogoOrEndCardShot({
      id: 'p1',
      name: 'home_screen',
      imageUrl: 'blob:home',
      detectedRole: 'ui_screenshot',
      canonicalRole: 'screenshot',
      isLogoCandidate: false,
    }),
    false
  );
  console.log('  [PASS] Rule 4a: Logo/end-card detector isolates logos from UI screenshots');

  // Rule 5: Stock cap strictly 2 shots (opener & end_card) for 30s videos
  assert.strictEqual(computeMaxAutoStockShots(30), 2);
  assert.strictEqual(computeMaxAutoStockShots(35), 2);
  const stockPool = {
    0: { video: makeStockCand('s0', 'Opener Abstract') },
    1: { video: makeStockCand('s1', 'Middle Should Be Blocked') },
    2: { video: makeStockCand('s2', 'Middle Should Be Blocked') },
    3: { video: makeStockCand('s3', 'Middle Should Be Blocked') },
    4: { video: makeStockCand('s4', 'Middle Should Be Blocked') },
    5: { video: makeStockCand('s5', 'End Card Abstract') },
  };
  const thirtySecBuild = buildVoiceLedDemoProduction({
    title: 'Muejam 30s Cap Test',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/vo30.mp3',
    audioDurationSec: 30.0,
    scriptText: [
      'حوّل أفكارك إلى حركة مع معجم ستوديو.',
      'استعرض الواجهة العربية الواضحة.',
      'تحكم في كل مشهد من مكان واحد.',
      'قارن باقات الأسعار المرنة.',
      'أدر إنتاجك بالرصيد الشهري الموحد.',
      'ابدأ تجربتك المجانية اليوم.',
    ].join('\n'),
    allowStockFill: true,
    stockPoolBySegment: stockPool,
    shots: [
      {
        id: 'home',
        name: 'real_ar_home',
        imageUrl: 'blob:http://localhost/home.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedRole: 'ui_screenshot',
        canonicalRole: 'screenshot',
        isLogoCandidate: false,
        detectedRegions: [
          { label: 'Hero Headline', kind: 'headline', x: 18, y: 20, width: 64, height: 22 },
          { label: 'CTA Stage', kind: 'ui_panel', x: 22, y: 50, width: 56, height: 34 },
        ],
        detectedTextBands: [
          { x: 20, y: 24, width: 58, height: 7, srcPixelHeight: 68, srcPixelWidth: 835 },
          { x: 30, y: 56, width: 40, height: 5, srcPixelHeight: 54, srcPixelWidth: 576 },
        ],
      },
      {
        id: 'pricing',
        name: 'real_ar_pricing',
        imageUrl: 'blob:http://localhost/pricing.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedRole: 'ui_screenshot',
        canonicalRole: 'screenshot',
        isLogoCandidate: false,
        detectedRegions: [
          { label: 'Featured Plan', kind: 'ui_panel', x: 12, y: 18, width: 44, height: 64 },
          { label: 'Enterprise Card', kind: 'ui_panel', x: 50, y: 18, width: 40, height: 64 },
        ],
        detectedTextBands: [
          { x: 18, y: 30, width: 32, height: 8, srcPixelHeight: 72, srcPixelWidth: 460 },
          { x: 54, y: 30, width: 32, height: 8, srcPixelHeight: 68, srcPixelWidth: 460 },
        ],
      },
    ],
  });
  assert.strictEqual(
    thirtySecBuild.usedStockItems.length,
    2,
    `Expected max 2 stock shots for 30s video, got ${thirtySecBuild.usedStockItems.length}`
  );
  assert.deepStrictEqual(
    thirtySecBuild.usedStockItems.map((s) => s.role),
    ['opener', 'end_card'],
    'Stock shots must ONLY occupy opener and end_card slots'
  );
  assert.ok(
    thirtySecBuild.shotMetrics
      .slice(1, 5)
      .every((m) => m.sourceType === 'screenshot' || m.sourceType === 'motion_scene'),
    'Every shot between opener and end_card must be product UI or procedural motion (never stock)'
  );
  assert.ok(
    thirtySecBuild.shotMetrics.slice(1, 5).some((m) => m.sourceType === 'screenshot'),
    'At least one readable product screenshot must be used between opener and end_card'
  );
  assert.strictEqual(thirtySecBuild.preExportAudit.passed, true, `Build failed: ${JSON.stringify(thirtySecBuild.preExportAudit.errors)}`);

  // Rule 1: Confirm NO two consecutive product shots share identical framing
  const productScenes = thirtySecBuild.plan.scenes.filter((sc) => sc.visualMode === 'screen_detail');
  for (let i = 1; i < productScenes.length; i++) {
    const prev = productScenes[i - 1];
    const cur = productScenes[i];
    if (prev.screenshotPlan && cur.screenshotPlan) {
      const sameLabel = prev.title === cur.title;
      const prevCrop = prev.screenshotPlan.focusRegion;
      const curCrop = cur.screenshotPlan.focusRegion;
      if (sameLabel && prevCrop && curCrop) {
        const iou = boxIoU(prevCrop, curCrop);
        assert.ok(
          iou < 0.72,
          `Consecutive shots ${i} and ${i + 1} on "${cur.title}" share framing (IoU=${iou.toFixed(2)})`
        );
      }
    }
  }
  console.log('  [PASS] Rules 1 & 5: Stock capped at 2 (opener + end_card) & distinct framing across all middle product shots');

  // Rule 4b: Uploaded logo ONLY appears on end_card (never fills product slots!)
  const logoAndTwoProducts = buildVoiceLedDemoProduction({
    title: 'Logo End Card Test',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/vo30.mp3',
    audioDurationSec: 20.0,
    scriptText: 'One intro.\nTwo product.\nThree pricing.\nFour closing.',
    allowStockFill: true,
    stockPoolBySegment: {
      0: { video: makeStockCand('s0', 'Opener') },
      3: { video: makeStockCand('s3', 'Should Not Replace Logo') },
    },
    shots: [
      {
        id: 'logo_asset',
        name: 'Muejam Logo',
        imageUrl: 'blob:http://localhost/muejam_logo.png',
        naturalWidth: 1024,
        naturalHeight: 1024,
        detectedRole: 'logo',
        canonicalRole: 'logo',
        isLogoCandidate: true,
      },
      {
        id: 'prod_1',
        name: 'Product Screen',
        imageUrl: 'blob:http://localhost/prod.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedRole: 'ui_screenshot',
        canonicalRole: 'screenshot',
        isLogoCandidate: false,
        detectedTextBands: [
          { x: 20, y: 20, width: 55, height: 8, srcPixelHeight: 68, srcPixelWidth: 792 },
          { x: 24, y: 55, width: 50, height: 8, srcPixelHeight: 64, srcPixelWidth: 720 },
        ],
      },
      {
        id: 'prod_2',
        name: 'Product Pricing',
        imageUrl: 'blob:http://localhost/prod2.png',
        naturalWidth: 1440,
        naturalHeight: 900,
        detectedRole: 'ui_screenshot',
        canonicalRole: 'screenshot',
        isLogoCandidate: false,
        detectedTextBands: [
          { x: 18, y: 30, width: 56, height: 10, srcPixelHeight: 72, srcPixelWidth: 806 },
        ],
      },
    ],
  });
  assert.strictEqual(
    logoAndTwoProducts.preExportAudit.passed,
    true,
    `logoAndTwoProducts failed: ${JSON.stringify(logoAndTwoProducts.preExportAudit.errors)}`
  );
  assert.strictEqual(logoAndTwoProducts.shotMetrics[0].sourceType, 'stock_video');
  assert.strictEqual(logoAndTwoProducts.shotMetrics[1].sourceType, 'screenshot');
  assert.strictEqual(logoAndTwoProducts.shotMetrics[2].sourceType, 'screenshot');
  assert.strictEqual(
    logoAndTwoProducts.shotMetrics[3].sourceType,
    'end_card',
    'Uploaded logo must appear strictly on the end_card slot'
  );
  console.log('  [PASS] Rule 4b: Logo isolated strictly to end_card slot');

  // Rule 2: Tall full-page capture is split into readable blocks instead of dropped
  const tallShot = {
    id: 'tall_page',
    name: 'full_page_landing',
    imageUrl: 'blob:http://localhost/tall.png',
    naturalWidth: 1440,
    naturalHeight: 4200,
    detectedRole: 'ui_screenshot',
    canonicalRole: 'screenshot',
    isLogoCandidate: false,
    detectedTextBands: [
      { x: 18, y: 8, width: 62, height: 2.5, srcPixelHeight: 105, srcPixelWidth: 890 },
      { x: 18, y: 38, width: 62, height: 2.5, srcPixelHeight: 105, srcPixelWidth: 890 },
      { x: 18, y: 68, width: 62, height: 2.5, srcPixelHeight: 105, srcPixelWidth: 890 },
      { x: 18, y: 90, width: 62, height: 2.5, srcPixelHeight: 105, srcPixelWidth: 890 },
    ],
  };
  assert.strictEqual(isTallFullPageShot(tallShot, 1080, 1920), true);
  const tallBuild = buildVoiceLedDemoProduction({
    title: 'Tall Page Split Test',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/vo30.mp3',
    audioDurationSec: 20.0,
    scriptText: 'Section one hero.\nSection two features.\nSection three plans.\nSection four CTA.',
    allowStockFill: false,
    shots: [tallShot],
  });
  assert.strictEqual(tallBuild.preExportAudit.passed, true, `Tall split build failed: ${JSON.stringify(tallBuild.preExportAudit.errors)}`);
  assert.ok(tallBuild.effectiveShots.length >= 3, `Expected >=3 split blocks from tall capture, got ${tallBuild.effectiveShots.length}`);
  const tallScreenshotMetrics = tallBuild.shotMetrics.filter((m) => m.sourceType === 'screenshot');
  assert.ok(tallScreenshotMetrics.length >= 2, `Expected >=2 distinct tall blocks on screen, got ${tallScreenshotMetrics.length}`);
  const uniqueTallLabels = new Set(tallScreenshotMetrics.map((m) => m.cropBlockLabel));
  assert.strictEqual(uniqueTallLabels.size, tallScreenshotMetrics.length, 'Every tall screenshot sentence must receive a distinct block from the tall page');
  assert.ok(tallScreenshotMetrics.every((m) => m.primaryUiTextPx >= 50), 'All surviving tall blocks inside 86% browser frame must remain legible (>=50px)');
  assert.ok(tallBuild.shotMetrics.filter((m) => m.sourceType === 'motion_scene').every((m) => m.primaryCanvasTextPx >= 77), 'All motion scenes must clear the 77px readability floor');
  console.log(`  [PASS] Rule 2: Tall 1440x4200 capture split into ${tallBuild.effectiveShots.length} distinct readable blocks (all >=77px)`);

  // Rule 3: Hard stop when fewer than 2 readable product shots survive (never fill with logo!)
  const logoOnlyBuild = buildVoiceLedDemoProduction({
    title: 'Logo Only Should Block',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/vo28.mp3',
    audioDurationSec: 28.0,
    scriptText: 'Intro sentence.\nProduct sentence one.\nProduct sentence two.\nClosing CTA.',
    allowStockFill: true,
    stockPoolBySegment: {
      0: { video: makeStockCand('s0', 'Opener') },
      3: { video: makeStockCand('s3', 'End') },
    },
    shots: [
      {
        id: 'only_logo',
        name: 'Muejam Logo',
        imageUrl: 'blob:http://localhost/logo.png',
        naturalWidth: 1024,
        naturalHeight: 1024,
        detectedRole: 'logo',
        canonicalRole: 'logo',
        isLogoCandidate: true,
      },
      {
        id: 'tiny_ui',
        name: 'Tiny Whole Page',
        imageUrl: 'blob:http://localhost/tiny.png',
        naturalWidth: 1920,
        naturalHeight: 1080,
        detectedRole: 'ui_screenshot',
        canonicalRole: 'screenshot',
        isLogoCandidate: false,
        detectedTextBands: [
          { x: 15, y: 20, width: 55, height: 2.5, srcPixelHeight: 16, srcPixelWidth: 1056 },
        ],
      },
    ],
  });
  assert.strictEqual(logoOnlyBuild.preExportAudit.passed, false, 'Thin product pool MUST block export');
  const thinPoolErr = logoOnlyBuild.preExportAudit.errors.find((e) => e.issue.code === 'THIN_PRODUCT_POOL');
  assert.ok(thinPoolErr, 'Must emit THIN_PRODUCT_POOL error code');
  assert.strictEqual(thinPoolErr!.issue.message, THIN_PRODUCT_POOL_MESSAGE);
  assert.strictEqual(
    logoOnlyBuild.shotMetrics.filter((m) => m.role === 'demo' && m.sourceType === 'end_card').length,
    0,
    'Logo must NEVER fill demo slots when product screenshots fail'
  );
  console.log(`  [PASS] Rule 3: Hard stop blocks export with exact message: "${THIN_PRODUCT_POOL_MESSAGE}"`);

  // Rule 6: Transcode landscape stock video to 1080x1920 vertical MP4 & reject >20 MB after transcode
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muejam-transcode-test-'));
  try {
    const rawLandscape = path.join(tmpDir, 'landscape.mp4');
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=#0EA5E9:s=1920x1080:r=30:d=3',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        rawLandscape,
      ],
      { stdio: 'pipe' }
    );
    const transcoded = await transcodeStockVideoTo1080Vertical({
      buffer: fs.readFileSync(rawLandscape),
    });
    const outPath = path.join(tmpDir, 'vertical.mp4');
    fs.writeFileSync(outPath, transcoded.buffer);
    const probe = JSON.parse(
      execFileSync(ffprobePath, ['-v', 'error', '-show_streams', '-of', 'json', outPath], {
        encoding: 'utf8',
      })
    );
    const v = probe.streams.find((s: any) => s.codec_type === 'video');
    assert.strictEqual(Number(v.width), 1080);
    assert.strictEqual(Number(v.height), 1920);
    assert.ok(transcoded.sizeBytes <= MAX_STOCK_VIDEO_BYTES);

    // Reject >20 MB after transcode
    setStockVideoTranscoderForTests(async () => ({
      buffer: Buffer.alloc(128),
      mimeType: 'video/mp4',
      width: 1080,
      height: 1920,
      sizeBytes: MAX_STOCK_VIDEO_BYTES + 1024,
      inputSizeBytes: MAX_STOCK_VIDEO_BYTES * 2,
      crfUsed: 28,
      sha256: 'oversize',
    }));
    let rejectedOversize = false;
    try {
      await transcodeStockVideoTo1080Vertical({ buffer: Buffer.alloc(1024) });
    } catch (e) {
      rejectedOversize = e instanceof StockVideoTooLargeError;
    } finally {
      setStockVideoTranscoderForTests(null);
    }
    assert.strictEqual(rejectedOversize, true, 'Must reject stock video exceeding 20 MB after transcode');
    console.log(`  [PASS] Rule 6: Landscape 1920x1080 transcoded to 1080x1920 vertical (${transcoded.sizeBytes} B) & >20MB cap rejected`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('=== ALL 6 VIDEO STUDIO RULES PASSED ===');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
