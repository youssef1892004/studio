import assert from 'assert';
import { SFXMintProvider } from '../../src/server/providers/sfx/SFXMintProvider';
import { SfxRankingEngine } from '../../src/server/ai/editing/search/SfxRankingEngine';
import { SfxSearchEngine } from '../../src/server/ai/editing/search/SfxSearchEngine';
import { SfxCandidate, SfxSearchQuery } from '../../src/server/providers/sfx/ISfxProvider';
import { 
  TimelineExecutionService, 
  TimelineActionCommand 
} from '../../src/server/ai/execution/TimelineExecutionService';
import { EditSuggestion } from '../../src/server/ai/editing/editing-intelligence.types';

console.log('================================================================');
console.log('Muejam Studio — Audio SFX Integration Tests (SFXMint)');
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

async function runAllSfxTests() {
  console.log('1. SFXMint Search Response Normalization & API Robustness');

  await runTest('Flat array response is correctly normalized into SfxCandidate[]', () => {
    const provider = new SFXMintProvider();
    const mockFlatPayload = [
      {
        slug: 'cinematic-impact-01',
        title: 'Heavy Cinematic Sub Bass Impact 01',
        duration_ms: 2500,
        tags: ['impact', 'cinematic', 'bass', 'sub', 'hit'],
        category: 'impact',
        license: 'CC0',
        mp3_url: 'https://sfxmint.com/dl/cinematic-impact-01.mp3',
        wav_url: 'https://sfxmint.com/dl/cinematic-impact-01.wav',
        ogg_url: 'https://sfxmint.com/dl/cinematic-impact-01.ogg',
        page_url: 'https://sfxmint.com/sounds/cinematic-impact-01',
        description: 'A heavy bass hit for dramatic movie scenes.',
        acoustics: {
          attack_ms: 20,
          tail_ms: 1800,
          centroid_hz: 120,
          character: ['dark', 'heavy', 'impact'],
        },
      },
    ];

    const candidates = provider.normalizeApiResponse(mockFlatPayload, 'mp3');
    assert.strictEqual(candidates.length, 1);
    const c = candidates[0];
    assert.strictEqual(c.id, 'sfx_cinematic-impact-01');
    assert.strictEqual(c.provider, 'sfxmint');
    assert.strictEqual(c.providerAssetId, 'cinematic-impact-01');
    assert.strictEqual(c.title, 'Heavy Cinematic Sub Bass Impact 01');
    assert.strictEqual(c.duration, 2.5);
    assert.strictEqual(c.format, 'mp3');
    assert.strictEqual(c.license, 'CC0-1.0');
    assert.strictEqual(c.previewUrl, 'https://sfxmint.com/dl/cinematic-impact-01.mp3');
    assert.strictEqual(c.downloadUrl, 'https://sfxmint.com/dl/cinematic-impact-01.mp3');
    assert.strictEqual(c.sourcePageUrl, 'https://sfxmint.com/sounds/cinematic-impact-01');
    assert.strictEqual(c.category, 'impact');
    assert.deepStrictEqual(c.acoustics?.character, ['dark', 'heavy', 'impact']);
  });

  await runTest('Structured response format (recommended & non_recommended) is normalized', () => {
    const provider = new SFXMintProvider();
    const mockStructuredPayload = {
      recommended: [
        {
          slug: 'transition-whoosh-04',
          title: 'Quick Air Transition Whoosh 04',
          duration_ms: 1200,
          tags: ['whoosh', 'transition', 'fast', 'air'],
          category: 'transition',
          license: 'CC0',
          mp3_url: 'https://sfxmint.com/dl/transition-whoosh-04.mp3',
          wav_url: 'https://sfxmint.com/dl/transition-whoosh-04.wav',
        },
      ],
      non_recommended: [],
      diagnostics: { top_score: 0.9 },
    };

    const candidates = provider.normalizeApiResponse(mockStructuredPayload, 'wav');
    assert.strictEqual(candidates.length, 1);
    const c = candidates[0];
    assert.strictEqual(c.providerAssetId, 'transition-whoosh-04');
    assert.strictEqual(c.format, 'wav');
    assert.strictEqual(c.downloadUrl, 'https://sfxmint.com/dl/transition-whoosh-04.wav');
    assert.strictEqual(c.duration, 1.2);
  });

  await runTest('No-result response: empty query or empty results return empty array cleanly', async () => {
    const provider = new SFXMintProvider();
    const emptyResult1 = await provider.search({ queries: [] });
    assert.deepStrictEqual(emptyResult1, []);

    const emptyResult2 = await provider.search({ queries: ['   ', ''] });
    assert.deepStrictEqual(emptyResult2, []);

    const emptyNormalized = provider.normalizeApiResponse([]);
    assert.deepStrictEqual(emptyNormalized, []);

    const nullNormalized = provider.normalizeApiResponse(null);
    assert.deepStrictEqual(nullNormalized, []);
  });

  console.log('\n2. Ranking Engine: Semantic Relevance & Duration Fit');

  await runTest('Semantic ranking: query terms match title and tags higher than irrelevant sounds', () => {
    const candidates: SfxCandidate[] = [
      {
        id: 'sfx_1',
        provider: 'sfxmint',
        providerAssetId: 'ambient-forest',
        title: 'Gentle Birds Singing in Forest',
        tags: ['nature', 'birds', 'peaceful'],
        duration: 3.0,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/forest.mp3',
        downloadUrl: 'https://sfxmint.com/dl/forest.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
      {
        id: 'sfx_2',
        provider: 'sfxmint',
        providerAssetId: 'impact-whoosh',
        title: 'Fast Cinematic Transition Whoosh Impact',
        tags: ['whoosh', 'impact', 'transition', 'cinematic'],
        duration: 2.2,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/whoosh.mp3',
        downloadUrl: 'https://sfxmint.com/dl/whoosh.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
    ];

    const ranked = SfxRankingEngine.rankCandidates(candidates, {
      intent: 'cinematic transition whoosh',
      searchQueries: ['whoosh', 'transition'],
      targetDuration: 2.0,
    });

    assert.strictEqual(ranked.length, 2);
    assert.strictEqual(ranked[0].id, 'sfx_2');
    assert.ok((ranked[0].score ?? 0) > (ranked[1].score ?? 0));
    assert.ok(ranked[0].matchReasons.length > 0);
  });

  await runTest('Duration-fit ranking: sound close to target duration receives higher score', () => {
    const candidates: SfxCandidate[] = [
      {
        id: 'sfx_long',
        provider: 'sfxmint',
        providerAssetId: 'long-drone',
        title: 'Long Ambient Drone Background',
        tags: ['whoosh', 'drone'],
        duration: 12.0,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/long.mp3',
        downloadUrl: 'https://sfxmint.com/dl/long.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
      {
        id: 'sfx_target',
        provider: 'sfxmint',
        providerAssetId: 'quick-whoosh',
        title: 'Quick Air Whoosh Sound',
        tags: ['whoosh', 'air'],
        duration: 1.8,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/quick.mp3',
        downloadUrl: 'https://sfxmint.com/dl/quick.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
    ];

    const ranked = SfxRankingEngine.rankCandidates(candidates, {
      intent: 'quick whoosh',
      targetDuration: 2.0,
    });

    assert.strictEqual(ranked[0].id, 'sfx_target');
    assert.ok((ranked[0].score ?? 0) > (ranked[1].score ?? 0));
  });

  await runTest('Novelty diversity: previously used sound receives penalty', () => {
    const candidates: SfxCandidate[] = [
      {
        id: 'sfx_used',
        provider: 'sfxmint',
        providerAssetId: 'used-sfx',
        title: 'Fast UI Click Pop',
        tags: ['click', 'ui'],
        duration: 0.5,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/used.mp3',
        downloadUrl: 'https://sfxmint.com/dl/used.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
      {
        id: 'sfx_fresh',
        provider: 'sfxmint',
        providerAssetId: 'fresh-sfx',
        title: 'Fast UI Button Pop',
        tags: ['click', 'ui'],
        duration: 0.5,
        format: 'mp3',
        previewUrl: 'https://sfxmint.com/dl/fresh.mp3',
        downloadUrl: 'https://sfxmint.com/dl/fresh.mp3',
        license: 'CC0-1.0',
        matchReasons: [],
      },
    ];

    const ranked = SfxRankingEngine.rankCandidates(candidates, {
      intent: 'ui click pop',
      previouslyUsedAssetIds: ['sfx_used'],
      targetDuration: 0.5,
    });

    assert.strictEqual(ranked[0].id, 'sfx_fresh');
    assert.ok((ranked[0].score ?? 0) > (ranked[1].score ?? 0));
  });

  console.log('\n3. AI Suggestion Integration & Brand Gate');

  await runTest('Eligibility: sound_effect & audio transition trigger search, conversational filler skipped', () => {
    const sfxSug: EditSuggestion = {
      id: 'sug_sfx',
      type: 'sound_effect',
      start: 5.0,
      duration: 2.0,
      intent: 'cinematic impact',
      reason: 'Highlight pivotal moment',
      evidence: { start: 5.0, end: 7.0, text: 'لحظة الإطلاق', matchedConcept: 'إطلاق' },
      placement: { start: 5.0, duration: 2.0, mode: 'overlay' },
      search: { queries: ['impact', 'cinematic hit'], mediaType: 'audio' },
      confidence: 0.95,
      priority: 'high',
      status: 'suggested',
    };

    const transSug: EditSuggestion = {
      id: 'sug_trans',
      type: 'transition',
      start: 12.0,
      duration: 1.5,
      intent: 'whoosh transition sound',
      reason: 'Slide scene change',
      evidence: { start: 12.0, end: 13.5, text: 'ننتقل للفقرة التالية', matchedConcept: 'انتقال' },
      placement: { start: 12.0, duration: 1.5, mode: 'full_screen' },
      search: { queries: ['whoosh'], mediaType: 'audio' },
      confidence: 0.9,
      priority: 'medium',
      status: 'suggested',
    };

    const fillerSug: EditSuggestion = {
      id: 'sug_filler',
      type: 'visual_broll',
      start: 20.0,
      duration: 4.0,
      intent: 'show office room',
      reason: 'filler',
      evidence: { start: 20.0, end: 24.0, text: 'خلينا نشوف المكتب', matchedConcept: 'مكتب' },
      placement: { start: 20.0, duration: 4.0, mode: 'full_screen' },
      search: { queries: ['office'], mediaType: 'video' },
      confidence: 0.8,
      priority: 'low',
      status: 'suggested',
    };

    assert.strictEqual(SfxSearchEngine.isAudioSuggestion(sfxSug), true);
    assert.strictEqual(SfxSearchEngine.isAudioSuggestion(transSug), true);
    assert.strictEqual(SfxSearchEngine.isAudioSuggestion(fillerSug), false);
  });

  await runTest('Brand and sponsor suggestions strictly bypass stock SFX search', async () => {
    const brandSug: EditSuggestion = {
      id: 'sug_sponsor',
      type: 'sound_effect',
      assetSource: 'brand_asset',
      start: 10.0,
      duration: 2.0,
      intent: 'sponsor brand jingle',
      reason: 'sponsor announcement',
      evidence: { start: 10.0, end: 12.0, text: 'برعاية شركة هلالي', matchedConcept: 'شعار' },
      placement: { start: 10.0, duration: 2.0, mode: 'overlay' },
      search: { queries: [], mediaType: 'audio' },
      confidence: 0.99,
      priority: 'critical',
      status: 'suggested',
    };

    const engine = new SfxSearchEngine();
    const result = await engine.findCandidatesForSuggestion(brandSug);
    assert.strictEqual(result.isBrandAsset, true);
    assert.deepStrictEqual(result.candidates, []);
    assert.ok(result.brandAssetNotice?.includes('Brand / sponsor'));
  });

  console.log('\n4. Timeline Execution Service: INSERT_SFX, Audio Tracks & Undo');

  await runTest('TimelineExecutionService executes INSERT_SFX on audio track with volume bounds', async () => {
    const project = {
      id: 'proj_sfx_test',
      blocks_json: {
        layers: [
          {
            id: 'video_layer_0',
            name: 'Main Video',
            type: 'video',
            start: 0,
            duration: 60,
            layerIndex: 0,
          },
        ],
      },
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_sfx_1',
      type: 'INSERT_SFX',
      projectId: 'proj_sfx_test',
      suggestionId: 'sug_impact',
      asset: {
        id: 'sfx_impact_01',
        url: 'https://s3.eu-south-1.wasabisys.com/studio-uploads/proj_sfx_test/sfx/sfxmint-impact-01.mp3',
        mediaType: 'audio',
        title: 'Cinematic Sub Impact',
        sourceDuration: 2.5,
        volume: 0.25,
        format: 'mp3',
        license: 'CC0-1.0',
      },
      placement: {
        start: 15.5,
        duration: 2.5,
        mode: 'overlay',
      },
      evidence: {
        start: 15.5,
        end: 18.0,
        text: 'انفجار البيانات',
        matchedConcept: 'بيانات',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.verification.status, 'PASSED');
    assert.strictEqual(result.verification.sfxVolumeWithinBounds, true);
    assert.strictEqual(result.verification.timestampValid, true);

    const materialized = result.materializedItem;
    assert.ok(materialized);
    assert.strictEqual(materialized.type, 'audio');
    assert.strictEqual(materialized.start, 15.5);
    assert.strictEqual(materialized.duration, 2.5);
    assert.strictEqual(materialized.volume, 0.25);
    assert.strictEqual(materialized.license, 'CC0-1.0');
    assert.strictEqual(materialized.url, command.asset.url);

    // Audio clips are on an audio track (targetLayerIndex >= 0)
    assert.strictEqual(typeof materialized.layerIndex, 'number');

    // Project blocks_json contains the materialized audio layer
    const stored = project.blocks_json.layers.find((l: any) => l.id === materialized.id);
    assert.ok(stored);
    assert.strictEqual(stored.type, 'audio');
  });

  await runTest('Audio tracks allow overlapping audio clips without clobbering sub-tracks', async () => {
    const project = {
      id: 'proj_overlap_test',
      blocks_json: {
        layers: [
          {
            id: 'existing_audio_1',
            type: 'audio',
            name: 'Background Ambience',
            start: 10.0,
            duration: 20.0,
            layerIndex: 0,
            volume: 0.15,
          },
        ],
      },
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_sfx_overlap',
      type: 'INSERT_SFX',
      projectId: 'proj_overlap_test',
      suggestionId: 'sug_whoosh',
      asset: {
        id: 'sfx_whoosh_02',
        url: 'https://s3.eu-south-1.wasabisys.com/sfxmint-whoosh.mp3',
        mediaType: 'audio',
        title: 'Whoosh SFX',
        sourceDuration: 1.5,
        volume: 0.25,
      },
      placement: {
        start: 12.0,
        duration: 1.5,
        mode: 'overlay',
      },
      evidence: {
        start: 12.0,
        end: 13.5,
        text: 'انتقال سريع',
        matchedConcept: 'انتقال',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);

    assert.strictEqual(result.success, true);
    const item = result.materializedItem;
    // Layer 0 is occupied by existing_audio_1 from 10 to 30s. The new SFX (12 - 13.5s) allocates to layerIndex 1
    assert.strictEqual(item.layerIndex, 1);
  });

  await runTest('Undo / Rollback: restores previous timeline state cleanly', async () => {
    const originalLayers = [
      { id: 'vid_0', type: 'video', start: 0, duration: 30, layerIndex: 0 },
    ];
    const project = {
      id: 'proj_undo_test',
      blocks_json: {
        layers: JSON.parse(JSON.stringify(originalLayers)),
      },
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_to_undo',
      type: 'INSERT_SFX',
      projectId: 'proj_undo_test',
      suggestionId: 'sug_impact',
      asset: {
        id: 'sfx_temp',
        url: 'https://s3.eu-south-1.wasabisys.com/temp.mp3',
        mediaType: 'audio',
        title: 'Temporary SFX',
        sourceDuration: 2.0,
      },
      placement: { start: 5.0, duration: 2.0, mode: 'overlay' },
      evidence: { start: 5.0, end: 7.0, text: 'لحظة مؤقتة', matchedConcept: 'مؤقت' },
    };

    const execResult = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(execResult.success, true);
    assert.strictEqual(project.blocks_json.layers.length, 2);

    // Rollback snapshot
    assert.ok(execResult.snapshot);
    TimelineExecutionService.rollbackSnapshot(project, execResult.snapshot);
    assert.strictEqual(project.blocks_json.layers.length, 1);
    assert.strictEqual(project.blocks_json.layers[0].id, 'vid_0');
  });

  await runTest('Project persistence: audio items survive serialization & reopen', () => {
    const project = {
      id: 'proj_persist_test',
      blocks_json: {
        layers: [
          {
            id: 'clip_audio_persisted',
            type: 'audio',
            name: 'Deep Bass Drop',
            url: 'https://s3.eu-south-1.wasabisys.com/deep-bass.mp3',
            audioUrl: 'https://s3.eu-south-1.wasabisys.com/deep-bass.mp3',
            content: 'Deep Bass Drop',
            start: 8.5,
            duration: 3.0,
            volume: 0.28,
            layerIndex: 0,
            format: 'mp3',
            license: 'CC0-1.0',
          },
        ],
      },
    };

    // Serialize to JSON string (like saving to Hasura)
    const serialized = JSON.stringify(project);

    // Deserialize from JSON string (like reopening project in studio)
    const reopened = JSON.parse(serialized);

    assert.strictEqual(reopened.blocks_json.layers.length, 1);
    const audioLayer = reopened.blocks_json.layers[0];
    assert.strictEqual(audioLayer.type, 'audio');
    assert.strictEqual(audioLayer.name, 'Deep Bass Drop');
    assert.strictEqual(audioLayer.start, 8.5);
    assert.strictEqual(audioLayer.duration, 3.0);
    assert.strictEqual(audioLayer.volume, 0.28);
    assert.strictEqual(audioLayer.license, 'CC0-1.0');
    assert.strictEqual(audioLayer.url, 'https://s3.eu-south-1.wasabisys.com/deep-bass.mp3');
  });

  console.log('\n5. Preserving Visual Pipeline Regressions');

  await runTest('Pixabay image/video visual workflow operates completely unchanged', async () => {
    const project = {
      id: 'proj_visual_reg',
      blocks_json: {
        layers: [
          { id: 'main_vid', type: 'video', start: 0, duration: 60, layerIndex: 0 },
        ],
      },
    };

    const visualCommand: TimelineActionCommand = {
      commandId: 'cmd_visual_broll',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'proj_visual_reg',
      suggestionId: 'sug_visual',
      asset: {
        id: 'pixabay_123',
        url: 'https://s3.eu-south-1.wasabisys.com/visual-broll.mp4',
        mediaType: 'video',
        title: 'Server Rack Technology',
        width: 1920,
        height: 1080,
        sourceDuration: 10.0,
        aspectRatio: 1.778,
      },
      placement: {
        start: 4.0,
        duration: 4.5,
        mode: 'full_screen',
      },
      evidence: {
        start: 4.0,
        end: 8.5,
        text: 'تجهيز السيرفرات',
        matchedConcept: 'سيرفر',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, visualCommand);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.materializedItem.type, 'video');
    assert.strictEqual(result.materializedItem.layerIndex, 1);
    assert.strictEqual(result.materializedItem.placementMode, 'full_screen');
    assert.strictEqual(result.materializedItem.start, 4.0);
  });
}

runAllSfxTests()
  .then(() => {
    console.log('\n================================================================');
    console.log(`SFX Integration Results: ${passedTests} Passed, ${failedTests} Failed`);
    console.log('================================================================');
    if (failedTests > 0) {
      process.exit(1);
    }
  })
  .catch((err) => {
    console.error('Test execution error:', err);
    process.exit(1);
  });
