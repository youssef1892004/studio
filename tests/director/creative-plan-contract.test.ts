import assert from 'node:assert/strict';
import {
  normalizeCreativeBrainPlan,
  normalizeSceneDirectorPlan,
  validateCreativePlanContract,
} from '@/lib/creative-plan-contract';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { GeneratedDirectorPlan } from '@/server/ai/director/SceneDirectorService';
import type { TimelineItem } from '@/lib/types';

const timelineItem = (id: string, sceneId: string, start: number): TimelineItem => ({
  id,
  sceneId,
  type: 'video',
  content: `asset://${id}`,
  start,
  duration: 4,
  layerId: 'visual-layer',
  layerIndex: 0,
  mediaStartOffset: 2,
  trimEnd: 6,
});

const creativeBrainPlan = {
  schemaVersion: '1.0.0',
  planId: 'cb-plan-1',
  title: 'Test',
  creativeDirection: {
    overallCreativeConcept: 'Reveal then explain',
    creativeThesisRationale: 'The audience needs a concrete example.',
    artisticDirection: 'Editorial',
    visualStorytellingApproach: 'Contrast two treatments',
    cinematicLanguage: 'Measured',
    colorStrategy: { palette: {} },
    editingRhythm: { pacingProfile: 'measured', averageCutCadenceSec: 4, energyCurve: [], rhythmNotes: 'Pause for evidence' },
  },
  storyboard: {
    sceneCount: 1,
    sceneCountRationale: 'One beat is sufficient.',
    narrativeArc: 'Reveal then explain',
    pacingBreakdown: 'Hold the opening shot.',
    progressionBeats: [{ sceneIndex: 1, beatName: 'Reveal', emotionalShift: 'Curiosity to clarity', cognitiveGoal: 'Understand the product' }],
  },
  scenes: [{
    sceneId: 'cb-scene-1', sceneNumber: 1, title: 'Reveal', narrativeRole: 'hook', objective: 'Introduce the idea',
    durationSec: 4, startTimeSec: 0, endTimeSec: 4, visualConcept: 'A single product reveal',
    requiredAssets: [{ assetRequirementId: 'req-1', assetKind: 'video_footage', role: 'hero_subject', description: 'Show the product', visualStyleNotes: '', searchKeywords: [], priority: 'essential', matchedUserAssetId: 'upload-1' }],
    transitionToNext: { type: 'cut', durationSec: 0, visualBridgeDescription: '', motivatedBy: '' },
  }],
} as unknown as CreativeProductionPlan;

const compiledTimeline = {
  masterTimelineItems: [timelineItem('cb-visual-1', 'cb-scene-1', 0)],
  scenes: [{
    sceneId: 'cb-scene-1',
    timelineItems: [timelineItem('cb-visual-1', 'cb-scene-1', 0)],
    assetBindings: [{
      assetRequirementId: 'req-1', sceneId: 'cb-scene-1', assetKind: 'video_footage', role: 'hero_subject',
      description: 'Show the product', matchedUserAssetId: 'upload-1', resolutionMode: 'user_or_ai_asset',
      generatedElementId: 'element-1', searchKeywords: [], priority: 'essential',
    }],
  }],
} as any;

const directorPlan = {
  planId: 'director-plan-1',
  title: 'Legacy Director plan',
  targetDuration: 4,
  totalDuration: 4,
  scenes: [{
    sceneId: 'director-scene-1', order: 0, name: 'Shot', duration: 4, narrativeStage: 'hook',
    scriptSegment: 'A clear message.', visualPrompt: 'A single subject in frame.', visualAssetType: 'video',
    searchKeywords: [], audioIntent: {
      narration: { text: 'A clear message.', targetDuration: 4, status: 'pending', voiceId: 'voice-1' },
      soundEffects: [], music: { mood: 'calm', genre: 'ambient', tempo: 'slow', prompt: 'Soft bed', coverage: 'full_project', volume: 0.1, ducking: true, status: 'provider_unavailable' },
    },
    assetSlot: { slotId: 'slot-1', label: 'Shot', description: 'Uploaded footage', mediaType: 'video', fit: 'cover', sourceType: 'user_provided', userAssetId: 'upload-2', defaultAssetUrl: '/uploads/clip.mp4', selectionReason: 'Matches the requested subject', status: 'resolved' },
    assetManifest: { sceneId: 'director-scene-1', purpose: 'Show the subject', selectedAssets: [{ assetId: 'upload-2', assetName: 'clip.mp4', assetUrl: '/uploads/clip.mp4', role: 'primary_visual', reason: 'Matches the narrative', confidence: 0.95 }], fallbackSource: 'project_asset' },
    narrativePurpose: 'Show the subject', relationshipToPrevious: 'Opens the story', relationshipToNext: 'Sets up the explanation', uniqueVisualConcept: 'Close-up portrait', durationRationale: 'Hold for the expression', shotContinuity: 'continuous',
  }],
  musicPlan: { mood: 'calm', genre: 'ambient', tempo: 'slow', prompt: 'Soft bed', coverage: 'full_project', volume: 0.1, ducking: true, audioUrl: '/uploads/music.mp3', status: 'assigned' },
  creativeIntent: 'Build trust', narrativeArc: 'Question to answer', sceneCountRationale: 'One uninterrupted shot', pacingStrategy: 'Slow reveal', emotionalProgression: ['curiosity', 'trust'], visualDiversityStrategy: 'Keep the scene continuous',
} as unknown as GeneratedDirectorPlan;

const cbResult = normalizeCreativeBrainPlan(creativeBrainPlan, compiledTimeline);
assert.equal(cbResult.validation.valid, true);
assert.equal(cbResult.contract.contractVersion, '1.0.0');
assert.equal(cbResult.contract.source, 'creative_brain');
assert.equal(cbResult.contract.scenes.length, creativeBrainPlan.scenes.length);
assert.equal(cbResult.contract.scenes[0].durationSec, creativeBrainPlan.scenes[0].durationSec);
assert.equal(cbResult.contract.scenes[0].assetDecisionIds.length, 1);
assert.equal(cbResult.contract.assetDecisions[0].selectedAssetId, 'upload-1');
assert.equal(cbResult.contract.scenes[0].timelineMapping?.items[0].timelineItemId, 'cb-visual-1');
assert.equal(cbResult.contract.scenes[0].timelineMapping?.items[0].sourceStartSec, 2);

const directorItems = [timelineItem('director-visual-1', 'director-scene-1', 0)];
const directorResult = normalizeSceneDirectorPlan(directorPlan, {
  timelineItems: directorItems,
  timelineScenes: [{ sceneId: 'director-scene-1', timelineItemIds: ['director-visual-1'], start: 0, duration: 4 }],
});
assert.equal(directorResult.validation.valid, true);
assert.equal(directorResult.contract.source, 'scene_director');
assert.equal(directorResult.contract.scenes[0].narrativeBeatId, 'beat:director-scene-1');
assert.ok(directorResult.contract.scenes[0].assetDecisionIds.length >= 2);
assert.equal(directorResult.contract.scenes[0].timelineMapping?.items[0].timelineItemId, 'director-visual-1');
assert.equal(directorResult.contract.scenes[0].timelineMapping?.items[0].layerId, 'visual-layer');
assert.notEqual(cbResult.contract.source, directorResult.contract.source, 'the two planning paths remain distinct');

const legacyResult = normalizeSceneDirectorPlan({
  ...directorPlan,
  creativeIntent: undefined,
  narrativeArc: undefined,
  sceneCountRationale: undefined,
  pacingStrategy: undefined,
  emotionalProgression: undefined,
  visualDiversityStrategy: undefined,
  scenes: [{ ...directorPlan.scenes[0], narrativePurpose: undefined, durationRationale: undefined, shotContinuity: undefined }],
} as GeneratedDirectorPlan);
assert.equal(legacyResult.validation.valid, true, 'legacy plans remain processable');
assert.equal(legacyResult.contract.direction.creativeIntent, null);
assert.equal(legacyResult.contract.scenes[0].purpose, null);
assert.ok(legacyResult.validation.warnings.some((warning) => warning.code === 'missing_legacy_rationale'));
assert.equal(legacyResult.contract.scenes.length, directorPlan.scenes.length);
assert.equal(legacyResult.contract.scenes[0].durationSec, directorPlan.scenes[0].duration);

const broken = structuredClone(directorResult.contract);
broken.assetDecisions[0].sceneId = 'missing-scene';
broken.scenes[0].timelineMapping!.items[0].timelineItemId = 'missing-item';
const brokenValidation = validateCreativePlanContract(broken);
assert.equal(brokenValidation.valid, false);
assert.ok(brokenValidation.errors.some((error) => error.code === 'broken_asset_scene_reference'));
assert.ok(brokenValidation.errors.some((error) => error.code === 'broken_scene_asset_reference'));
assert.ok(brokenValidation.errors.some((error) => error.code === 'broken_timeline_reference'));

const duplicate = structuredClone(directorResult.contract);
duplicate.scenes.push({ ...duplicate.scenes[0] });
assert.ok(validateCreativePlanContract(duplicate).errors.some((error) => error.code === 'duplicate_scene_id'));

console.log('Creative Plan Contract tests: 10 assertions groups passed; mocked only, no provider calls.');
