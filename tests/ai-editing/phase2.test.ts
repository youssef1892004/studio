import assert from 'assert';
import { PixabayProvider } from '../../src/server/providers/stock/PixabayProvider';
import { RawStockItem } from '../../src/server/providers/stock/IStockMediaProvider';
import { AssetSearchEngine } from '../../src/server/ai/editing/search/AssetSearchEngine';
import { AssetRankingEngine } from '../../src/server/ai/editing/search/AssetRankingEngine';
import { EditSuggestion } from '../../src/server/ai/editing/editing-intelligence.types';

console.log('================================================================');
console.log('Muejam Studio — Phase 2A/2B: Stock Media Intelligence Tests');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    const result = fn();
    if (result instanceof Promise) {
      return result
        .then(() => {
          console.log(`  ✓ [PASS] ${name}`);
          passedTests++;
        })
        .catch((err) => {
          console.error(`  ✗ [FAIL] ${name}:`, err.message);
          failedTests++;
        });
    }
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    failedTests++;
  }
}

async function runAllPhase2Tests() {
  // ---------------------------------------------------------------------------
  // 1. PHASE 2A: STOCK MEDIA PROVIDER CONTRACT & PIXABAY ADAPTER
  // ---------------------------------------------------------------------------
  console.log('1. Phase 2A: Stock Media Provider Contract & Pixabay Adapter');

  await runTest('searchVideos returns normalized RawStockItem[] conforming to contract', async () => {
    const provider = new PixabayProvider();
    const results = await provider.searchVideos({
      query: 'server datacenter',
      orientation: 'horizontal',
      perPage: 4,
    });

    assert.ok(Array.isArray(results), 'Returns an array of results');
    assert.ok(results.length >= 1, 'Contains at least one item');

    const first = results[0];
    assert.strictEqual(first.provider, 'pixabay');
    assert.strictEqual(first.mediaType, 'video');
    assert.ok(typeof first.id === 'string' && first.id.length > 0);
    assert.ok(typeof first.providerAssetId === 'string');
    assert.ok(typeof first.title === 'string');
    assert.ok(Array.isArray(first.tags));
    assert.ok(typeof first.previewUrl === 'string' && first.previewUrl.startsWith('http'));
    assert.ok(typeof first.thumbnailUrl === 'string' && first.thumbnailUrl.startsWith('http'));
    assert.ok(typeof first.downloadUrl === 'string' && first.downloadUrl.startsWith('http'));
    assert.ok(typeof first.aspectRatio === 'number' && first.aspectRatio > 0);
    assert.ok(typeof first.duration === 'number' && first.duration > 0);
  });

  await runTest('searchImages returns normalized RawStockItem[] with valid aspect ratio', async () => {
    const provider = new PixabayProvider();
    const results = await provider.searchImages({
      query: 'developer coding',
      orientation: 'vertical',
      perPage: 3,
    });

    assert.ok(Array.isArray(results));
    assert.ok(results.length >= 1);

    const first = results[0];
    assert.strictEqual(first.provider, 'pixabay');
    assert.strictEqual(first.mediaType, 'image');
    assert.ok(first.width && first.height);
    assert.ok(first.aspectRatio < 1.0, 'Vertical orientation yields aspect ratio < 1.0');
  });

  runTest('normalizeVideoHit maps Pixabay payload correctly', () => {
    const provider = new PixabayProvider();
    const mockHit = {
      id: 994821,
      pageURL: 'https://pixabay.com/videos/server-rack-994821/',
      type: 'film',
      tags: 'server, rack, datacenter, cloud',
      duration: 14,
      picture_id: '582910',
      videos: {
        large: { url: 'https://cdn.pixabay.com/video/large.mp4', width: 3840, height: 2160, size: 45000000 },
        medium: { url: 'https://cdn.pixabay.com/video/medium.mp4', width: 1920, height: 1080, size: 15000000 },
        small: { url: 'https://cdn.pixabay.com/video/small.mp4', width: 960, height: 540, size: 5000000 },
        tiny: { url: 'https://cdn.pixabay.com/video/tiny.mp4', width: 640, height: 360, size: 2000000 }
      }
    };

    const item: RawStockItem = provider.normalizeVideoHit(mockHit);
    assert.strictEqual(item.id, 'pixabay_vid_994821');
    assert.strictEqual(item.provider, 'pixabay');
    assert.strictEqual(item.providerAssetId, '994821');
    assert.strictEqual(item.mediaType, 'video');
    assert.strictEqual(item.duration, 14);
    assert.strictEqual(item.width, 3840);
    assert.strictEqual(item.height, 2160);
    assert.strictEqual(item.aspectRatio, 1.778);
    assert.strictEqual(item.downloadUrl, 'https://cdn.pixabay.com/video/large.mp4');
    assert.ok(item.tags.includes('server') && item.tags.includes('datacenter'));
  });

  // ---------------------------------------------------------------------------
  // 2. PHASE 2A: ASSET SEARCH ENGINE ORCHESTRATION & BRAND SEPARATION
  // ---------------------------------------------------------------------------
  console.log('\n2. Phase 2A: Asset Search Engine Orchestration & Brand Separation');

  await runTest('AssetSearchEngine searches stock media for visual_broll suggestion', async () => {
    const engine = new AssetSearchEngine();
    const mockSuggestion: EditSuggestion = {
      id: 'broll_servers_1',
      type: 'visual_broll',
      start: 10.0,
      duration: 4.0,
      intent: 'Cloud server infrastructure and datacenter operations',
      reason: 'Narration introduces server infrastructure',
      search: {
        queries: ['server infrastructure', 'cloud datacenter server room'],
        mediaType: 'video',
        orientation: 'horizontal',
        targetDuration: 4.0,
      },
      treatmentType: 'server',
      conceptId: 'servers',
      confidence: 0.90,
      priority: 'high',
      status: 'suggested',
    };

    const result = await engine.findCandidatesForSuggestion(mockSuggestion, '16:9', 4);
    assert.strictEqual(result.suggestionId, 'broll_servers_1');
    assert.strictEqual(result.isBrandAsset, false);
    assert.ok(result.candidates.length >= 1, 'Returns ranked candidates');
    assert.strictEqual(result.candidates[0].rank, 1, 'Top candidate has rank 1');
    assert.ok(result.candidates[0].score > 0.60, 'Candidate receives high match score');
  });

  await runTest('AssetSearchEngine strictly skips stock search for brand_asset / sponsor suggestions', async () => {
    const engine = new AssetSearchEngine();
    const sponsorSuggestion: EditSuggestion = {
      id: 'broll_sponsor_hilali',
      type: 'visual_broll',
      start: 45.0,
      duration: 5.0,
      intent: 'Display sponsor logo (شركة هلالي) from project media assets',
      reason: 'Sponsor mention detected',
      search: {
        queries: [],
        mediaType: 'image',
      },
      assetSource: 'brand_asset',
      treatmentType: 'brand_logo',
      conceptId: 'sponsor_brand',
      confidence: 0.95,
      priority: 'high',
      status: 'suggested',
    };

    const result = await engine.findCandidatesForSuggestion(sponsorSuggestion, '16:9');
    assert.strictEqual(result.isBrandAsset, true);
    assert.strictEqual(result.candidates.length, 0, 'Must NOT query Pixabay for sponsor logos');
    assert.ok(result.brandAssetNotice?.includes('Brand / sponsor visual identity detected'));
  });

  // ---------------------------------------------------------------------------
  // 3. PHASE 2B: ASSET RANKING ENGINE & MULTI-FACTOR CANDIDATE PRESENTATION
  // ---------------------------------------------------------------------------
  console.log('\n3. Phase 2B: Asset Ranking Engine (Multi-Factor Scoring)');

  runTest('AssetRankingEngine ranks candidate with matching tags and 16:9 orientation at Rank 1', () => {
    const mockItems: RawStockItem[] = [
      {
        id: 'item_mismatch',
        provider: 'pixabay',
        providerAssetId: '1',
        mediaType: 'video',
        title: 'Cooking food kitchen',
        tags: ['food', 'kitchen', 'cooking'],
        previewUrl: 'https://pixabay.com/test1',
        thumbnailUrl: 'https://pixabay.com/thumb1',
        downloadUrl: 'https://pixabay.com/dl1',
        duration: 25,
        width: 1080,
        height: 1920,
        aspectRatio: 0.562, // Vertical
        sourcePageUrl: 'https://pixabay.com/1',
      },
      {
        id: 'item_perfect_match',
        provider: 'pixabay',
        providerAssetId: '2',
        mediaType: 'video',
        title: 'Cloud Datacenter Server Room',
        tags: ['server', 'datacenter', 'cloud', 'rack', 'infrastructure'],
        previewUrl: 'https://pixabay.com/test2',
        thumbnailUrl: 'https://pixabay.com/thumb2',
        downloadUrl: 'https://pixabay.com/dl2',
        duration: 8,
        width: 1920,
        height: 1080,
        aspectRatio: 1.778, // Perfect horizontal match
        sourcePageUrl: 'https://pixabay.com/2',
      },
      {
        id: 'item_partial_match',
        provider: 'pixabay',
        providerAssetId: '3',
        mediaType: 'video',
        title: 'Computer technology network',
        tags: ['computer', 'technology'],
        previewUrl: 'https://pixabay.com/test3',
        thumbnailUrl: 'https://pixabay.com/thumb3',
        downloadUrl: 'https://pixabay.com/dl3',
        duration: 10,
        width: 1920,
        height: 1080,
        aspectRatio: 1.778,
        sourcePageUrl: 'https://pixabay.com/3',
      }
    ];

    const suggestion: EditSuggestion = {
      id: 'sug_test',
      type: 'visual_broll',
      start: 10,
      duration: 3.5,
      intent: 'Cloud server infrastructure and datacenter operations',
      reason: 'Server topic explanation',
      search: {
        queries: ['server infrastructure', 'cloud datacenter server room'],
        mediaType: 'video',
        orientation: 'horizontal',
      },
      treatmentType: 'server',
      conceptId: 'servers',
      confidence: 0.90,
      priority: 'high',
      status: 'suggested',
    };

    const ranked = AssetRankingEngine.rankCandidates(mockItems, suggestion, '16:9');

    // 1. item_perfect_match must be Rank 1
    assert.strictEqual(ranked[0].item.id, 'item_perfect_match');
    assert.strictEqual(ranked[0].rank, 1);
    assert.ok(ranked[0].score >= 0.90, 'Rank 1 candidate has high score');
    assert.strictEqual(ranked[0].aspectRatioMatch, true);
    assert.ok(ranked[0].matchReasons.some(r => r.includes('16:9') || r.includes('keyword')));

    // 2. item_mismatch must be lowest score
    assert.strictEqual(ranked[ranked.length - 1].item.id, 'item_mismatch');
    assert.ok(ranked[0].score > ranked[ranked.length - 1].score);
  });

  runTest('AssetRankingEngine penalizes landscape footage on 9:16 vertical video projects', () => {
    const mockItems: RawStockItem[] = [
      {
        id: 'item_vertical',
        provider: 'pixabay',
        providerAssetId: '10',
        mediaType: 'video',
        title: 'Mobile App Screen Portrait',
        tags: ['mobile', 'app', 'ui', 'smartphone', 'portrait'],
        previewUrl: 'https://pixabay.com/v_test',
        thumbnailUrl: 'https://pixabay.com/v_thumb',
        downloadUrl: 'https://pixabay.com/v_dl',
        duration: 6,
        width: 1080,
        height: 1920,
        aspectRatio: 0.562, // Native 9:16
        sourcePageUrl: 'https://pixabay.com/10',
      },
      {
        id: 'item_horizontal',
        provider: 'pixabay',
        providerAssetId: '11',
        mediaType: 'video',
        title: 'Mobile App Screen Landscape',
        tags: ['mobile', 'app', 'ui', 'smartphone'],
        previewUrl: 'https://pixabay.com/h_test',
        thumbnailUrl: 'https://pixabay.com/h_thumb',
        downloadUrl: 'https://pixabay.com/h_dl',
        duration: 6,
        width: 1920,
        height: 1080,
        aspectRatio: 1.778, // Landscape on vertical project
        sourcePageUrl: 'https://pixabay.com/11',
      }
    ];

    const verticalSuggestion: EditSuggestion = {
      id: 'sug_mobile',
      type: 'visual_broll',
      start: 5,
      duration: 3,
      intent: 'Mobile application store interface',
      reason: 'Mobile app discussion',
      search: {
        queries: ['smartphone app store download', 'mobile app UI mockup screen'],
        mediaType: 'video',
        orientation: 'vertical',
      },
      treatmentType: 'ui',
      conceptId: 'app_store',
      confidence: 0.90,
      priority: 'high',
      status: 'suggested',
    };

    const ranked = AssetRankingEngine.rankCandidates(mockItems, verticalSuggestion, '9:16');
    assert.strictEqual(ranked[0].item.id, 'item_vertical', 'Native portrait candidate ranks first for 9:16 target');
    assert.strictEqual(ranked[0].aspectRatioMatch, true);
    assert.strictEqual(ranked[1].aspectRatioMatch, false);
    assert.ok(ranked[0].score > ranked[1].score);
  });

  console.log('\n================================================================');
  console.log(`Phase 2 Results: ${passedTests} Passed, ${failedTests} Failed`);
  console.log('================================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllPhase2Tests().catch((err) => {
  console.error('Unhandled test failure in Phase 2 tests:', err);
  process.exit(1);
});
