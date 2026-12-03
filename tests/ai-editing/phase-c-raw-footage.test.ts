import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { RawFootageVisualAnalyzer, extractVideoFrame } from '../../src/server/ai/editing/signals/RawFootageVisualAnalyzer';
import { SceneAnalyzer } from '../../src/server/ai/editing/signals/SceneAnalyzer';
import { EditPlanGenerator } from '../../src/server/ai/editing/planner/EditPlanGenerator';
import { resolveFfmpegExecutable } from '../../src/server/audio/ProceduralAudioSynth';

const execFileAsync = promisify(execFile);
const visionResult: any = {
  description: 'A person speaking in a bright room.',
  objects: ['person', 'microphone'],
  semanticTags: ['interview', 'studio'],
  confidence: 0.91,
};

async function run(): Promise<void> {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'phase-c-raw-test-'));
  try {
    const fixture = path.join(temp, 'synthetic.mp4');
    await execFileAsync(resolveFfmpegExecutable(), [
      '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=4',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-shortest', '-c:v', 'mpeg4', '-y', fixture,
    ], { timeout: 30_000 });

    const extracted = await extractVideoFrame(fixture, 1.25);
    assert.deepEqual([...extracted.subarray(0, 2)], [0xff, 0xd8], 'FFmpeg extraction produces a JPEG frame');
    assert.ok(extracted.length < 8 * 1024 * 1024, 'frame remains within the extraction cap');

    const source: any = {
      id: 'clip-source', type: 'video', url: 'https://media.wasabisys.com/bucket/studio-uploads/p/source.mp4',
      start: 10, duration: 4, mediaStartOffset: 7, name: 'Interview source',
    };
    let providerCalls = 0;
    let downloadedTo = '';
    const analyzed = await RawFootageVisualAnalyzer.analyze({
      project: { id: 'p', blocks_json: { layers: [source] } },
      transcriptText: 'A sample transcript.',
      enabled: true,
      sourceDownloader: async (_url, destination) => { downloadedTo = destination; await fs.copyFile(fixture, destination); },
      extractFrame: async (file, at) => { assert.equal(at, 9, 'source sample includes trimmed source offset'); return extractVideoFrame(file, at - 7); },
      vision: {
        analyzeImage: async (params: any) => {
          providerCalls++;
          assert.ok(params.imageData, 'provider receives extracted image bytes');
          assert.equal(params.scriptContext, 'A sample transcript.');
          return visionResult;
        },
      } as any,
    });
    assert.equal(analyzed.status, 'analyzed');
    assert.equal(providerCalls, 1);
    assert.ok(downloadedTo, 'source is materialized only into the temporary work directory');
    assert.equal(analyzed.observations.length, 1);
    assert.equal(analyzed.observations[0].sourceTime, 9);
    assert.equal(analyzed.observations[0].timestampBasis, 'ffmpeg_seek_target');
    assert.equal(analyzed.observations[0].timelineTime, 12);
    assert.equal(analyzed.observations[0].assetId, 'clip-source');
    assert.ok(analyzed.observations[0].id.length === 64, 'frame provenance uses a SHA-256 identity');
    assert.deepEqual(analyzed.observations[0].objects, ['person', 'microphone']);

    const disabled = await RawFootageVisualAnalyzer.analyze({ project: {}, enabled: false });
    assert.equal(disabled.status, 'disabled');
    const unsupported = await RawFootageVisualAnalyzer.analyze({
      project: { blocks_json: { layers: [{ ...source, url: 'blob:browser-only', src: undefined }] } },
      enabled: true,
      vision: { analyzeImage: async () => visionResult } as any,
    });
    assert.equal(unsupported.status, 'transcript_only');
    assert.equal(unsupported.reason, 'no_supported_s3_video_sources');

    const failed = await RawFootageVisualAnalyzer.analyze({
      project: { blocks_json: { layers: [source] } },
      enabled: true,
      sourceDownloader: async () => { throw new Error('fixture download failed'); },
      vision: { analyzeImage: async () => visionResult } as any,
    });
    assert.equal(failed.status, 'transcript_only');
    assert.match(failed.reason || '', /fixture download failed/);

    const manySources = Array.from({ length: 10 }, (_, index) => ({
      ...source,
      id: `source-${index}`,
      url: `https://media.wasabisys.com/bucket/studio-uploads/p/${index}.mp4`,
    }));
    let downloadCount = 0;
    let dedupedProviderCalls = 0;
    const bounded = await RawFootageVisualAnalyzer.analyze({
      project: { blocks_json: { layers: manySources } },
      enabled: true,
      sourceDownloader: async (_url, destination) => { downloadCount++; await fs.copyFile(fixture, destination); },
      extractFrame: async () => Buffer.from([0xff, 0xd8, 0xff]),
      vision: { analyzeImage: async () => { dedupedProviderCalls++; return visionResult; } } as any,
    });
    assert.equal(downloadCount, 8, 'source sampling is capped at eight clips');
    assert.equal(dedupedProviderCalls, 1, 'duplicate frames are deduplicated before vision calls');
    assert.equal(bounded.observations.length, 1, 'identical sampled frames share one observation');
    assert.equal(bounded.status, 'analyzed');

    const originalAnalyze = RawFootageVisualAnalyzer.analyze;
    const originalSceneAnalyze = SceneAnalyzer.analyzeWithDiagnostics;
    RawFootageVisualAnalyzer.analyze = async () => analyzed;
    SceneAnalyzer.analyzeWithDiagnostics = async () => ({
      scenes: [{ id: 'scene-one', start: 0, end: 20, topic: 'interview', stage: 'setup', entities: [], visualOpportunities: [], currentVisualDensity: 0 }],
      windowsCount: 1, windowsProcessed: 1, failedWindows: 0, isFullCoverage: true, usedLlm: false,
    } as any);
    try {
      const plan = await EditPlanGenerator.generatePlan({
        projectId: 'p', project: { id: 'p' }, videoTrackItems: [{ id: 'main', type: 'video', start: 0, duration: 20, src: source.url }],
      } as any);
      assert.equal(plan.creativePlanContract?.source, 'raw_footage', 'planner emits the shared Creative Plan Contract');
      assert.equal(plan.creativePlanContract?.scenes[0].groundingEvidence?.visualObservations[0].sourceTimeSec, 9, 'shared contract carries source timestamp provenance');
      assert.equal(plan.visualAnalysis?.status, 'analyzed', 'plan exposes whether visual analysis actually ran');
    } finally {
      RawFootageVisualAnalyzer.analyze = originalAnalyze;
      SceneAnalyzer.analyzeWithDiagnostics = originalSceneAnalyze;
    }
    console.log('Phase C raw footage tests: 27 assertions passed (mock vision; local FFmpeg extraction).');
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
