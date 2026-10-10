import { MediaClassifier } from '../src/lib/media/MediaClassifier';
import { RuntimePipeline, RuntimeContext } from '../src/server/runtime/RuntimePipeline';
import { RuntimeNormalizer } from '../src/server/runtime/RuntimeNormalizer';
import { RuntimeValidator } from '../src/server/runtime/RuntimeValidator';
import { RuntimeInspector } from '../src/server/runtime/RuntimeInspector';

async function runVerificationTests() {
  console.log('=============================================================');
  console.log('=== Sprint B3.1 Runtime Stabilization Verification Suite ===');
  console.log('=============================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, testName: string) {
    totalTests++;
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passedTests++;
    } else {
      console.error(`❌ [FAIL] ${testName}`);
      process.exitCode = 1;
    }
  }

  // 1. MediaClassifier 7-Stage Hierarchy Tests
  MediaClassifier.clearCache();
  const svgResult = MediaClassifier.classify('/assets/motion/biz_trophy_gold.svg');
  assert(svgResult.type === 'image' && svgResult.source === 'extension', 'MediaClassifier classifies SVG extension as image');

  const pngResult = MediaClassifier.classify({ assetType: 'stickers', url: '/assets/sample' });
  assert(pngResult.type === 'image' && pngResult.source === 'asset_metadata', 'MediaClassifier classifies assetType: stickers as image');

  const mp4Result = MediaClassifier.classify('/media/demo.mp4');
  assert(mp4Result.type === 'video' && mp4Result.source === 'extension', 'MediaClassifier classifies MP4 as video');

  const mp3Result = MediaClassifier.classify('/audio/bg_track.mp3');
  assert(mp3Result.type === 'audio' && mp3Result.source === 'extension', 'MediaClassifier classifies MP3 as audio');

  // 2. Scenario 6: Mixed Media Routing Test
  const pipeline = new RuntimePipeline<any>()
    .use(new RuntimeNormalizer())
    .use(new RuntimeValidator())
    .use(new RuntimeInspector());

  const scenario6Context: RuntimeContext<any> = {
    projectId: 'test_proj_6',
    packVersion: 'v1.0.0',
    items: [
      { id: 'item_svg', type: 'video', url: '/assets/motion/biz_trophy_gold.svg', start: 0, duration: 5, layerIndex: 0 }, // Type drift: marked video, actually SVG
      { id: 'item_png', type: 'image', url: '/assets/motion/badge.png', start: 2, duration: 4, layerIndex: 1 },
      { id: 'item_mp4', type: 'video', url: '/videos/intro.mp4', start: 0, duration: 10, layerIndex: 0 },
      { id: 'item_mp3', type: 'audio', url: '/audio/music.mp3', start: 0, duration: 15, layerIndex: 0 }
    ]
  };

  const scenario6Result = pipeline.process(scenario6Context);
  assert(!scenario6Result.validation.errors.some(e => e.severity === 'ERROR'), 'Scenario 6 pipeline executed without ERRORs');
  
  const processedItems = scenario6Result.context.items;
  const svgItem = processedItems.find(i => i.id === 'item_svg');
  const pngItem = processedItems.find(i => i.id === 'item_png');
  const mp4Item = processedItems.find(i => i.id === 'item_mp4');
  const mp3Item = processedItems.find(i => i.id === 'item_mp3');

  assert(svgItem?.type === 'image', 'Scenario 6: SVG item type drift normalized from video to image');
  assert(pngItem?.type === 'image', 'Scenario 6: PNG item classified as image');
  assert(mp4Item?.type === 'video', 'Scenario 6: MP4 item classified as video');
  assert(mp3Item?.type === 'audio', 'Scenario 6: MP3 item classified as audio');

  // 3. Scenario 7: Corrupted Input Guard (Fail-Fast)
  const scenario7Context: RuntimeContext<any> = {
    projectId: 'test_proj_7',
    items: [
      { id: 'item_valid', type: 'image', url: '/assets/motion/valid.svg', start: 0, duration: 5, layerIndex: 0 },
      { id: 'item_corrupt', type: 'image', url: null, start: 0, duration: -5, layerIndex: 0 } // Corrupted duration & assetId
    ]
  };

  const scenario7Result = pipeline.process(scenario7Context);
  const scenario7HasErrors = scenario7Result.validation.errors.some(e => e.severity === 'ERROR');
  assert(scenario7HasErrors, 'Scenario 7: Validator caught corrupted item with ERROR severity');
  assert(!scenario7Result.inspection, 'Scenario 7: Pipeline executed Fail-Fast and halted before RuntimeInspector');

  // 4. Scenario 8: Duplicate Runtime IDs Guard (Fail-Fast)
  const scenario8Context: RuntimeContext<any> = {
    projectId: 'test_proj_8',
    items: [
      { id: 'rti_1', type: 'image', url: '/assets/motion/icon1.svg', start: 0, duration: 5, layerIndex: 0 },
      { id: 'rti_1', type: 'image', url: '/assets/motion/icon2.svg', start: 1, duration: 5, layerIndex: 1 } // Duplicate ID
    ]
  };

  const scenario8Result = pipeline.process(scenario8Context);
  const duplicateErr = scenario8Result.validation.errors.find(e => e.field === 'id');
  assert(!!duplicateErr && duplicateErr.severity === 'ERROR', 'Scenario 8: Duplicate Runtime IDs caught by Validator');
  assert(Boolean(duplicateErr?.message.includes('Duplicate Runtime ID')), 'Scenario 8: Report contains explicit duplicate ID message');
  assert(!scenario8Result.inspection, 'Scenario 8: Pipeline executed Fail-Fast and halted before RuntimeInspector');

  console.log('\n=============================================================');
  console.log(`=== Verification Suite Completed: ${passedTests}/${totalTests} Tests Passed ===`);
  console.log('=============================================================\n');
}

runVerificationTests().catch(err => {
  console.error('Verification script crashed:', err);
  process.exit(1);
});
