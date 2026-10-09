import assert from 'assert';
import { PixabayProvider } from '../../src/server/providers/stock/PixabayProvider';
import { PixabayCache } from '../../src/server/providers/stock/PixabayCache';
import { RawStockItem, StockSearchQuery } from '../../src/server/providers/stock/IStockMediaProvider';
import { AssetSearchEngine } from '../../src/server/ai/editing/search/AssetSearchEngine';
import { AssetRankingEngine } from '../../src/server/ai/editing/search/AssetRankingEngine';
import { EditSuggestion } from '../../src/server/ai/editing/editing-intelligence.types';

console.log('================================================================');
console.log('Muejam Studio — Phase 2A/2B: Stock Media Intelligence Tests');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    failedTests++;
  }
}

async function runAllPhase2Tests() {
  console.log('1. Phase 2A: Pixabay Provider & Network Robustness');

  await runTest('successful search: searchVideos returns normalized RawStockItem[]', async () => {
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
    assert.ok(typeof first.sourcePageUrl === 'string' && first.sourcePageUrl.includes('pixabay'));
  });

  await runTest('successful search: searchImages returns normalized RawStockItem[]', async () => {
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
    assert.ok(first.sourcePageUrl.includes('pixabay'), 'Includes Pixabay source page URL');
  });

  await runTest('empty result: empty query returns empty array cleanly', async () => {
    const provider = new PixabayProvider();
    const results = await provider.searchVideos({ query: '' });
    assert.deepStrictEqual(results, []);
  });

  await runTest('normalizeVideoHit maps Pixabay payload with large download stream', async () => {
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
    assert.strictEqual(item.sourcePageUrl, 'https://pixabay.com/videos/server-rack-994821/');
    assert.ok(item.tags.includes('server') && item.tags.includes('datacenter'));
  });

  await runTest('query normalization: trims, normalizes whitespace, and truncates to 100 chars', async () => {
    const provider = new PixabayProvider();
    const longQuery = '   cloud   server   datacenter    infrastructure   operations   and   monitoring   deployment   pipeline   extra   padding   ';
    const normalized = provider.normalizeQuery(longQuery);

    assert.ok(!normalized.startsWith(' ') && !normalized.endsWith(' '));
    assert.ok(!normalized.includes('  '));
    assert.ok(normalized.length <= 100);
  });

  console.log('\n2. Phase 2A: Caching & Search Engine Orchestration');

  await runTest('cache hit: PixabayCache stores and retrieves results for 24 hours', async () => {
    const cache = PixabayCache.getInstance();
    cache.clear();

    const testKey = cache.generateKey('video', { q: 'cloud server', orientation: 'horizontal' });
    const mockData: RawStockItem[] = [{
      id: 'pixabay_vid_123',
      provider: 'pixabay',
      providerAssetId: '123',
      mediaType: 'video',
      title: 'Cloud Server',
      tags: ['cloud', 'server'],
      previewUrl: 'https://example.com/p.mp4',
      thumbnailUrl: 'https://example.com/t.jpg',
      downloadUrl: 'https://example.com/d.mp4',
      duration: 10,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/videos/123/'
    }];

    assert.strictEqual(cache.get(testKey), null, 'Initial lookup is cache miss');
    cache.set(testKey, mockData);
    assert.ok(cache.has(testKey), 'Cache has the key');

    const retrieved = cache.get(testKey);
    assert.ok(retrieved !== null && retrieved.length === 1);
    assert.strictEqual(retrieved[0].id, 'pixabay_vid_123');
    assert.strictEqual(cache.stats.hits, 1, 'Hit counter incremented');
  });

  await runTest('multiple queries & deduplication: AssetSearchEngine queries without duplicates', async () => {
    const searchEngine = new AssetSearchEngine();
    const query: StockSearchQuery = {
      queries: ['server infrastructure', 'cloud datacenter', 'server infrastructure'],
      mediaType: 'video',
      orientation: 'horizontal',
      limit: 6,
    };

    const result = await searchEngine.searchWithQuery(
      'sug_test_01',
      query,
      {
        intent: 'Cloud server infrastructure',
        visualTreatment: 'server',
        targetDuration: 5.0,
        targetAspectRatio: '16:9',
      },
      4
    );

    assert.strictEqual(result.suggestionId, 'sug_test_01');
    assert.strictEqual(result.isBrandAsset, false);
    assert.ok(result.candidates.length > 0);

    const ids = result.candidates.map(c => c.item.id);
    const uniqueIds = new Set(ids);
    assert.strictEqual(ids.length, uniqueIds.size, 'All candidate IDs are unique');
  });

  await runTest('brand separation: brand_asset strictly skips Pixabay search', async () => {
    const searchEngine = new AssetSearchEngine();
    const brandSuggestion: EditSuggestion = {
      id: 'sug_sponsor_logo',
      sceneId: 'scene_sponsor',
      type: 'visual_broll',
      start: 120.0,
      duration: 4.0,
      priority: 'high',
      confidence: 0.95,
      intent: 'شعار شركة هلالي لخدمات الاستضافة',
      reason: 'Sponsor brand identity presentation',
      visualTreatment: 'brand_logo',
      assetSource: 'brand_asset',
      suggestedDuration: 4.0,
      suggestedTimeRange: { start: 120.0, end: 124.0 },
      search: {
        queries: [],
        mediaType: 'image',
      },
      evidence: {
        start: 120.0,
        end: 124.0,
        text: 'شعار شركة هلالي',
        matchedConcept: 'sponsor_brand',
      },
      placement: {
        start: 120.0,
        duration: 4.0,
        mode: 'picture_in_picture',
      },
      status: 'suggested',
    };

    const result = await searchEngine.findCandidatesForSuggestion(brandSuggestion, '16:9', 4);
    assert.strictEqual(result.isBrandAsset, true, 'Marked as isBrandAsset');
    assert.strictEqual(result.candidates.length, 0, 'Candidates array is empty');
    assert.ok(result.brandAssetNotice?.includes('Brand / sponsor'), 'Contains brand asset notice');
  });

  console.log('\n3. Phase 2B: Asset Ranking Engine (Multi-Factor Scoring)');

  await runTest('semantic match: "server infrastructure" ranks higher than "business meeting"', async () => {
    const serverItem: RawStockItem = {
      id: 'pixabay_vid_server',
      provider: 'pixabay',
      providerAssetId: '101',
      mediaType: 'video',
      title: 'Server Rack Datacenter Cloud Infrastructure',
      tags: ['server', 'rack', 'datacenter', 'infrastructure', 'cloud'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 8,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/101/'
    };

    const meetingItem: RawStockItem = {
      id: 'pixabay_vid_meeting',
      provider: 'pixabay',
      providerAssetId: '102',
      mediaType: 'video',
      title: 'Business Team Discussion in Office',
      tags: ['business', 'meeting', 'discussion', 'office', 'people'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 8,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/102/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [meetingItem, serverItem],
      {
        intent: 'Cloud server infrastructure and datacenter operations',
        searchQueries: ['server infrastructure', 'datacenter rack'],
        visualTreatment: 'server',
        targetDuration: 6.0,
        targetAspectRatio: '16:9',
      },
      '16:9'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_server', 'Server candidate ranks at Rank 1');
    assert.strictEqual(ranked[0].rank, 1);
    assert.ok(ranked[0].score > ranked[1].score, `Server score (${ranked[0].score}) > Meeting score (${ranked[1].score})`);
    assert.ok(ranked[0].semanticScore > ranked[1].semanticScore, 'Semantic score is higher');
  });

  await runTest('orientation fit: horizontal video penalized on 9:16 vertical projects', async () => {
    const horizontalItem: RawStockItem = {
      id: 'pixabay_vid_horiz',
      provider: 'pixabay',
      providerAssetId: '201',
      mediaType: 'video',
      title: 'Developer Coding',
      tags: ['developer', 'coding', 'software'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/201/'
    };

    const verticalItem: RawStockItem = {
      id: 'pixabay_vid_vert',
      provider: 'pixabay',
      providerAssetId: '202',
      mediaType: 'video',
      title: 'Developer Coding Smartphone Reel',
      tags: ['developer', 'coding', 'software'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 10,
      width: 1080,
      height: 1920,
      aspectRatio: 0.563,
      sourcePageUrl: 'https://pixabay.com/202/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [horizontalItem, verticalItem],
      {
        intent: 'Developer writing software code',
        searchQueries: ['developer coding'],
        visualTreatment: 'code',
        targetDuration: 8.0,
        targetAspectRatio: '9:16',
      },
      '9:16'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_vert', 'Vertical item wins on 9:16 project');
    assert.strictEqual(ranked[0].aspectRatioMatch, true);
    assert.strictEqual(ranked[1].aspectRatioMatch, false);
  });

  await runTest('duration fit: 8s clip ranks higher than 60s clip for 4.5s scene', async () => {
    const usableClip: RawStockItem = {
      id: 'pixabay_vid_8s',
      provider: 'pixabay',
      providerAssetId: '301',
      mediaType: 'video',
      title: 'Cloud Datacenter 8s',
      tags: ['cloud', 'datacenter'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 8,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/301/'
    };

    const longClip: RawStockItem = {
      id: 'pixabay_vid_60s',
      provider: 'pixabay',
      providerAssetId: '302',
      mediaType: 'video',
      title: 'Cloud Datacenter 60s',
      tags: ['cloud', 'datacenter'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 60,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/302/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [longClip, usableClip],
      {
        intent: 'Cloud datacenter',
        searchQueries: ['cloud datacenter'],
        visualTreatment: 'server',
        targetDuration: 4.5,
        targetAspectRatio: '16:9',
      },
      '16:9'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_8s', '8s clip ranks higher than 60s clip');
    assert.ok(ranked[0].durationFitScore > ranked[1].durationFitScore);
  });

  await runTest('visual treatment fit: dashboard treatment ranks monitoring/charts above generic office', async () => {
    const dashboardClip: RawStockItem = {
      id: 'pixabay_vid_dash',
      provider: 'pixabay',
      providerAssetId: '401',
      mediaType: 'video',
      title: 'Sentry Analytics Dashboard Monitoring Screen',
      tags: ['dashboard', 'analytics', 'monitoring', 'charts', 'screen'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/401/'
    };

    const genericClip: RawStockItem = {
      id: 'pixabay_vid_generic',
      provider: 'pixabay',
      providerAssetId: '402',
      mediaType: 'video',
      title: 'Office Coworkers Talking',
      tags: ['office', 'coworkers', 'people'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/402/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [genericClip, dashboardClip],
      {
        intent: 'Application monitoring dashboard Sentry metrics',
        searchQueries: ['monitoring dashboard sentry', 'metrics analytics'],
        visualTreatment: 'dashboard',
        targetDuration: 5.0,
        targetAspectRatio: '16:9',
      },
      '16:9'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_dash');
    assert.ok(ranked[0].treatmentScore > ranked[1].treatmentScore);
  });

  await runTest('quality fit: 1080p/4K ranks higher than low resolution clip', async () => {
    const fhdClip: RawStockItem = {
      id: 'pixabay_vid_fhd',
      provider: 'pixabay',
      providerAssetId: '501',
      mediaType: 'video',
      title: 'Server Room FHD',
      tags: ['server', 'rack'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/501/'
    };

    const sdClip: RawStockItem = {
      id: 'pixabay_vid_sd',
      provider: 'pixabay',
      providerAssetId: '502',
      mediaType: 'video',
      title: 'Server Room SD',
      tags: ['server', 'rack'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 10,
      width: 640,
      height: 360,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/502/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [sdClip, fhdClip],
      {
        intent: 'Server room',
        searchQueries: ['server rack'],
        visualTreatment: 'server',
        targetDuration: 10.0,
        targetAspectRatio: '16:9',
      },
      '16:9'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_fhd');
    assert.ok(ranked[0].qualityScore > ranked[1].qualityScore);
  });

  await runTest('novelty fit: previously used asset receives diversity penalty', async () => {
    const usedClip: RawStockItem = {
      id: 'pixabay_vid_seen_earlier',
      provider: 'pixabay',
      providerAssetId: '601',
      mediaType: 'video',
      title: 'DevOps Server',
      tags: ['server', 'devops'],
      previewUrl: 'https://example.com/p1.mp4',
      thumbnailUrl: 'https://example.com/t1.jpg',
      downloadUrl: 'https://example.com/d1.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/601/'
    };

    const freshClip: RawStockItem = {
      id: 'pixabay_vid_fresh',
      provider: 'pixabay',
      providerAssetId: '602',
      mediaType: 'video',
      title: 'DevOps Server',
      tags: ['server', 'devops'],
      previewUrl: 'https://example.com/p2.mp4',
      thumbnailUrl: 'https://example.com/t2.jpg',
      downloadUrl: 'https://example.com/d2.mp4',
      duration: 10,
      width: 1920,
      height: 1080,
      aspectRatio: 1.778,
      sourcePageUrl: 'https://pixabay.com/602/'
    };

    const ranked = AssetRankingEngine.rankCandidates(
      [usedClip, freshClip],
      {
        intent: 'DevOps Server',
        searchQueries: ['devops server'],
        visualTreatment: 'server',
        targetDuration: 10.0,
        targetAspectRatio: '16:9',
        previouslyUsedAssetIds: ['pixabay_vid_seen_earlier'],
      },
      '16:9'
    );

    assert.strictEqual(ranked[0].item.id, 'pixabay_vid_fresh', 'Fresh candidate beats previously used candidate');
    assert.ok(ranked[0].noveltyScore > ranked[1].noveltyScore);
  });

  console.log('\n4. Real Project Validation: Arabic DevOps Video Topics');

  await runTest('Real Project: Software delivery -> relevant visual candidates', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.searchWithQuery(
      'sug_real_delivery',
      {
        queries: ['software delivery', 'agile release pipeline', 'digital product launch'],
        mediaType: 'video',
        orientation: 'horizontal',
        limit: 4,
      },
      {
        intent: 'Software quality and rapid delivery lifecycle',
        visualTreatment: 'abstract_visual',
        targetDuration: 5.0,
        targetAspectRatio: '16:9',
      }
    );

    assert.strictEqual(result.isBrandAsset, false);
    assert.ok(result.candidates.length >= 2);
    assert.ok(result.candidates[0].score >= 60, `Top candidate score (${result.candidates[0].score}) is usable`);
  });

  await runTest('Real Project: Developers -> code/person candidates', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.searchWithQuery(
      'sug_real_devs',
      {
        queries: ['developer coding terminal', 'software engineering team'],
        mediaType: 'video',
        orientation: 'horizontal',
        limit: 4,
      },
      {
        intent: 'Developers writing code in IDE',
        visualTreatment: 'code',
        targetDuration: 6.0,
        targetAspectRatio: '16:9',
      }
    );

    assert.ok(result.candidates.length >= 2);
    assert.ok(result.candidates[0].treatmentScore >= 0.80);
  });

  await runTest('Real Project: Servers -> server infrastructure candidates', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.searchWithQuery(
      'sug_real_servers',
      {
        queries: ['server infrastructure', 'datacenter rack cables', 'cloud hosting'],
        mediaType: 'video',
        orientation: 'horizontal',
        limit: 4,
      },
      {
        intent: 'توفير السيرفرات وإدارة الموارد السحابية',
        visualTreatment: 'server',
        targetDuration: 5.5,
        targetAspectRatio: '16:9',
      }
    );

    assert.ok(result.candidates.length >= 2);
    assert.ok(result.candidates[0].item.tags.some(t => ['server', 'rack', 'cloud', 'datacenter'].includes(t)));
  });

  await runTest('Real Project: Sentry -> dashboard/monitoring candidates', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.searchWithQuery(
      'sug_real_sentry',
      {
        queries: ['monitoring dashboard sentry', 'application error tracking metrics'],
        mediaType: 'video',
        orientation: 'horizontal',
        limit: 4,
      },
      {
        intent: 'Monitoring tools مثل Sentry وتتبع الأخطاء البرمجية',
        visualTreatment: 'dashboard',
        targetDuration: 5.0,
        targetAspectRatio: '16:9',
      }
    );

    assert.ok(result.candidates.length >= 2);
    assert.ok(result.candidates[0].item.tags.some(t => ['dashboard', 'analytics', 'charts', 'metrics', 'monitoring'].includes(t)));
  });

  await runTest('Real Project: CI/CD -> pipeline/diagram candidates', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.searchWithQuery(
      'sug_real_cicd',
      {
        queries: ['cicd pipeline automation', 'continuous integration flow architecture'],
        mediaType: 'video',
        orientation: 'horizontal',
        limit: 4,
      },
      {
        intent: 'CI/CD pipeline automation and build flow',
        visualTreatment: 'diagram',
        targetDuration: 4.5,
        targetAspectRatio: '16:9',
      }
    );

    assert.ok(result.candidates.length >= 2);
    assert.ok(result.candidates[0].score >= 60);
  });

  await runTest('Real Project: Sponsor -> strictly NO Pixabay request', async () => {
    const searchEngine = new AssetSearchEngine();
    const sponsorSug: EditSuggestion = {
      id: 'sug_real_sponsor_hilali',
      sceneId: 'scene_sponsor',
      type: 'visual_broll',
      start: 130.0,
      duration: 5.0,
      priority: 'high',
      confidence: 0.98,
      intent: 'شعار شركة هلالي لاستضافة السيرفرات',
      reason: 'Sponsor endorsement segment',
      visualTreatment: 'brand_logo',
      assetSource: 'brand_asset',
      suggestedDuration: 5.0,
      suggestedTimeRange: { start: 130.0, end: 135.0 },
      search: { queries: [], mediaType: 'image' },
      evidence: {
        start: 130.0,
        end: 135.0,
        text: 'شعار شركة هلالي',
        matchedConcept: 'sponsor_brand',
      },
      placement: {
        start: 130.0,
        duration: 5.0,
        mode: 'picture_in_picture',
      },
      status: 'suggested',
    };

    const result = await searchEngine.findCandidatesForSuggestion(sponsorSug, '16:9', 4);
    assert.strictEqual(result.isBrandAsset, true);
    assert.strictEqual(result.candidates.length, 0);
  });
}

runAllPhase2Tests()
  .then(() => {
    console.log('\n================================================================');
    console.log(`Phase 2 Results: ${passedTests} Passed, ${failedTests} Failed`);
    console.log('================================================================');
    if (failedTests > 0) {
      process.exit(1);
    }
  })
  .catch((err) => {
    console.error('Fatal test error:', err);
    process.exit(1);
  });
