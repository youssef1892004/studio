import assert from 'node:assert/strict';
import type { CreativePlanContract } from '../../src/lib/creative-plan-contract';
import { applyApprovedTextRepair, getMappedSceneAtTime, stablePostRenderFindingId } from '../../src/lib/post-render-quality';
import { PostRenderVisualReviewer } from '../../src/server/ai/creative-brain/PostRenderVisualReviewer';
import { TargetedSceneCorrector } from '../../src/server/ai/creative-brain/TargetedSceneCorrector';
import { POST as postRenderReviewPOST } from '../../src/app/api/ai/editing/post-render-review/route';
import { POST as postRenderRepairPOST } from '../../src/app/api/ai/editing/post-render-repair/route';
import { choosePostRenderSampleTimes } from '../../src/lib/post-render-frame-sampler';

let checks = 0;
function check(value: unknown, message: string): void { checks++; assert.ok(value, message); }
function eq(actual: unknown, expected: unknown, message: string): void { checks++; assert.deepEqual(actual, expected, message); }

const contract: CreativePlanContract = {
  contractVersion: '1.0.0',
  source: 'creative_brain',
  sourcePlanId: 'plan-e2e',
  direction: {
    creativeIntent: 'Explain a product clearly.', targetAudience: null, narrativeArc: 'setup, proof, close',
    pacingStrategy: 'steady', emotionalProgression: null, visualDiversityStrategy: 'three distinct scenes', rationale: null,
  },
  scenes: [1, 2, 3].map((n) => ({
    sceneId: `scene-${n}`, narrativeBeatId: `beat-${n}`, beatRelationship: null,
    purpose: `Purpose ${n}`, coreMessage: `Message ${n}`, creativeRationale: null,
    visualConcept: `Visual ${n}`, durationSec: 10, durationRationale: null,
    shotContinuity: null, movementInstructions: null, transition: null,
    assetDecisionIds: [`asset-${n}`],
    timelineMapping: {
      sceneId: `scene-${n}`,
      items: n === 2
        ? [
            { timelineItemId: 'scene-2-video', startSec: 10, durationSec: 10, layerId: 'visual', layerIndex: 0, sourceStartSec: 2, sourceEndSec: 12 },
            { timelineItemId: 'scene-2-title', startSec: 10, durationSec: 10, layerId: 'text', layerIndex: 1, sourceStartSec: null, sourceEndSec: null },
          ]
        : [{ timelineItemId: `scene-${n}-video`, startSec: (n - 1) * 10, durationSec: 10, layerId: 'visual', layerIndex: 0, sourceStartSec: 0, sourceEndSec: 10 }],
    },
  })),
  assetDecisions: [1, 2, 3].map((n) => ({
    decisionId: `asset-${n}`, sceneId: `scene-${n}`, assetType: 'footage', selectedAssetId: `asset-source-${n}`,
    origin: 'uploaded_footage', status: 'resolved', rationale: 'Original clip selection.', provider: null,
    providerAssetId: null, sourceReference: `s3://footage/scene-${n}.mp4`, license: null,
  })),
  timelineItemIds: ['scene-1-video', 'scene-2-video', 'scene-2-title', 'scene-3-video'],
};

const initialTimeline: any[] = [
  { id: 'scene-1-video', type: 'video', start: 0, duration: 10, content: 'Scene 1', url: 's3://asset/1', sceneId: 'scene-1' },
  { id: 'scene-2-video', type: 'video', start: 10, duration: 10, content: 'Scene 2', url: 's3://asset/2', sceneId: 'scene-2', mediaStartOffset: 2 },
  { id: 'scene-2-title', type: 'text', start: 10, duration: 10, content: 'Product proof', sceneId: 'scene-2', textStyle: { fontSize: 40, color: '#fff' } },
  { id: 'scene-3-video', type: 'video', start: 20, duration: 10, content: 'Scene 3', url: 's3://asset/3', sceneId: 'scene-3' },
];

function mockedVision(clippedSceneId: string | null) {
  return {
    reviewRenderedStoryboardFrames: async ({ scenesSpec }: any) => ({
      overallPassed: !clippedSceneId,
      openingHookStrength: 'adequate', closingRevealStrength: 'adequate',
      overallVisualContinuity: 'Consistent.', summary: 'Mock review.',
      sceneReviews: scenesSpec.map((scene: any) => ({
        sceneNumber: scene.sceneNumber, sceneId: scene.sceneId, passed: scene.sceneId !== clippedSceneId,
        visualQualityScore: 7, blackOrEmptyFrame: false,
        clippedOrOverlappingText: scene.sceneId === clippedSceneId, logoIssue: 'none',
        irrelevantOrPollutedVisual: false, repetitiveMotifWithPreviousScene: false,
        narrativeMismatch: false, defectSummary: scene.sceneId === clippedSceneId ? 'Title touches the rendered frame edge.' : '',
        recommendedAction: scene.sceneId === clippedSceneId ? 'adjust_layout_typography' : 'none',
      })),
    }),
  } as any;
}

async function run(): Promise<void> {
  const chosenTimes = choosePostRenderSampleTimes(30, contract);
  eq(chosenTimes.map((sample) => sample.timestampSec), [5, 7.5, 15, 22.5, 25], 'frame selection retains real output timeline timestamps');
  check(chosenTimes.every((sample) => sample.timestampSec >= 0 && sample.timestampSec <= 30), 'sample timestamps remain within rendered duration');
  eq(getMappedSceneAtTime(contract, 15)?.sceneId, 'scene-2', 'timestamp localization uses explicit timeline mapping');
  eq(getMappedSceneAtTime(contract, 45), null, 'unmapped timestamp remains unresolved');
  eq(stablePostRenderFindingId({ category: 'text_clipping', sceneId: 'scene-2', timestampSec: 15, evidenceId: 'one', explanation: 'Title clipped' }),
    stablePostRenderFindingId({ category: 'text_clipping', sceneId: 'scene-2', timestampSec: 15, evidenceId: 'two', explanation: 'Title clipped' }),
    'finding identity stays stable across re-render frame hashes');

  const renderedOutputs: any[] = [];
  const mockBrowserExport = async (timeline: any[]) => {
    const output = { renderNumber: renderedOutputs.length + 1, timelineSnapshot: structuredClone(timeline) };
    renderedOutputs.push(output);
    return output;
  };
  const output1 = await mockBrowserExport(initialTimeline);
  const samplesForOutput = (output: any) => {
    const titleSize = output.timelineSnapshot.find((item: any) => item.id === 'scene-2-title')?.textStyle.fontSize;
    const scene2HashChar = titleSize === 40 ? '2' : '4';
    return [
      { frameId: 'frame-1', sha256: '1'.repeat(64), timestampSec: 5, sceneId: 'scene-1', blackPixelRatio: 0.1 },
      { frameId: 'frame-2', sha256: scene2HashChar.repeat(64), timestampSec: 15, sceneId: 'scene-2', blackPixelRatio: 0.1 },
      { frameId: 'frame-3', sha256: '3'.repeat(64), timestampSec: 25, sceneId: 'scene-3', blackPixelRatio: 0.1 },
    ];
  };
  const samples = samplesForOutput(output1);
  const beforeOne = structuredClone(initialTimeline[0]);
  const beforeThree = structuredClone(initialTimeline[3]);
  const report1 = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==', samples, contract,
    timelineItems: initialTimeline, visionProvider: mockedVision('scene-2'), attempts: 0, maxAttempts: 2,
  });
  eq(report1.status, 'reviewed', 'mocked visual review reports reviewed only after provider response');
  eq(report1.findings.length, 1, 'critic returns one scene 2 defect');
  const finding = report1.findings[0];
  eq(finding.sceneId, 'scene-2', 'critic finding maps to the correct scene');
  eq(finding.timestampSec, 15, 'finding preserves rendered-output timestamp');
  eq(finding.timelineItemIds, ['scene-2-video', 'scene-2-title'], 'finding preserves exact Native Timeline references');
  check(finding.frameEvidence[0].sha256 === samples[1].sha256, 'finding includes its rendered-frame evidence reference');
  check(finding.requiresApproval, 'text repair requires user approval');
  eq(report1.repairProposals.length, 1, 'only a grounded, mapped text defect gets a repair proposal');
  eq(report1.repairProposals[0].itemChanges, [{ itemId: 'scene-2-title', fromFontSize: 40, toFontSize: 36 }], 'repair proposal is minimal and specific');

  const proposal = report1.repairProposals[0];
  const repaired = TargetedSceneCorrector.applyApprovedNativeTimelineRepair({
    finding, proposal, contract, timelineItems: initialTimeline,
  });
  check(repaired, 'approved native timeline repair succeeds');
  eq(repaired![0], beforeOne, 'scene 1 remains byte-for-byte structurally unchanged');
  eq(repaired![3], beforeThree, 'scene 3 remains byte-for-byte structurally unchanged');
  eq(repaired![1], initialTimeline[1], 'scene 2 footage and source offset remain unchanged');
  eq(repaired![2].textStyle?.fontSize, 36, 'only scene 2 text size changes');
  eq(contract.direction.creativeIntent, 'Explain a product clearly.', 'original creative intent remains preserved');
  eq(contract.assetDecisions[1].sourceReference, 's3://footage/scene-2.mp4', 'asset provenance remains preserved');

  const output2 = await mockBrowserExport(repaired!);
  const report2 = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==', samples: samplesForOutput(output2), contract,
    timelineItems: repaired!, visionProvider: mockedVision(null), attempts: 1, maxAttempts: 2,
    triedFindingIds: [finding.findingId],
  });
  eq(report2.status, 'reviewed', 're-rendered output is reviewed again');
  eq(report2.findings.length, 0, 'post-repair review passes');
  eq(report2.attempts, 1, 'successful repair stays within configured repair budget');
  eq(renderedOutputs.length, 2, 'mocked end-to-end flow rendered once before repair and once after');
  eq(output2.timelineSnapshot[0], beforeOne, 're-rendered output retains scene 1 exactly');
  eq(output2.timelineSnapshot[3], beforeThree, 're-rendered output retains scene 3 exactly');
  check(samplesForOutput(output2)[1].sha256 !== samples[1].sha256, 're-review uses evidence from the replacement output');

  const unresolvedReport = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==',
    samples: [{ ...samples[1], sceneId: null }], contract,
    timelineItems: initialTimeline, visionProvider: mockedVision('unmapped__frame-2'), attempts: 0, maxAttempts: 2,
  });
  check(unresolvedReport.findings.some((entry) => entry.unresolved), 'unreliably mapped findings remain unresolved');
  eq(unresolvedReport.repairProposals.length, 0, 'unresolved finding cannot trigger repair');

  const subjective = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==', samples: [samples[2]], contract,
    visionProvider: { reviewRenderedStoryboardFrames: async ({ scenesSpec }: any) => ({
      sceneReviews: scenesSpec.map((scene: any) => ({
        sceneNumber: scene.sceneNumber, sceneId: scene.sceneId, passed: true, visualQualityScore: 8,
        blackOrEmptyFrame: false, clippedOrOverlappingText: false, logoIssue: 'none',
        irrelevantOrPollutedVisual: false, repetitiveMotifWithPreviousScene: true,
        narrativeMismatch: false, defectSummary: 'Could use more motif variety.', recommendedAction: 'none',
      })),
    }) } as any,
  });
  eq(subjective.findings[0]?.category, 'creative_suggestion', 'subjective preference is separated from defects');
  eq(subjective.findings[0]?.observedDefect, false, 'subjective recommendation is not labeled as an observed defect');
  eq(subjective.repairProposals.length, 0, 'subjective review cannot trigger automatic repair');

  const partialCoverage = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==', samples, contract,
    visionProvider: mockedVision(null), coverageComplete: false, omittedSceneIds: ['scene-4'],
  });
  eq(partialCoverage.status, 'partial', 'bounded scene omissions prevent a complete-review claim');
  eq(partialCoverage.omittedSceneIds, ['scene-4'], 'omitted scenes are reported explicitly');
  eq(partialCoverage.visionExecuted, true, 'partial status distinguishes vision execution from coverage');

  const unavailable = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: '', samples, contract, timelineItems: initialTimeline, skipVisionModel: true,
  });
  eq(unavailable.status, 'partial', 'provider-unavailable review is explicitly partial');
  eq(unavailable.reason, 'vision_review_disabled', 'partial status includes the actual reason');

  const black = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: '', samples: [{ ...samples[1], blackPixelRatio: 0.999 }], contract, skipVisionModel: true,
  });
  eq(black.findings[0]?.category, 'black_frame', 'near-black technical finding is deterministic');
  eq(black.findings[0]?.confidence, 1, 'deterministic technical confidence is explicit');

  const exhausted = await PostRenderVisualReviewer.reviewFrameSamples({
    contactSheetDataUri: 'data:image/png;base64,AA==', samples, contract,
    timelineItems: initialTimeline, visionProvider: mockedVision('scene-2'), attempts: 2, maxAttempts: 2,
  });
  eq(exhausted.findings.length, 1, 'repair budget exhaustion retains remaining finding');
  eq(exhausted.repairProposals.length, 0, 'repair budget exhaustion stops another attempt');

  const stale = applyApprovedTextRepair(repaired!, proposal);
  eq(stale, null, 'same proposal cannot be applied a second time without changed input');

  const billing = require('../../src/server/credits/synchronous-ai-billing');
  const originalAuth = billing.authenticateAndAuthorizeSyncAiRequest;
  const originalAcquire = billing.acquireSynchronousCreditGuard;
  const originalReviewerMethod = PostRenderVisualReviewer.reviewFrameSamples;
  const priorVisionKey = process.env.DEEPINFRA_API_KEY;
  let productionReviewCalls = 0;
  let settledCredits = 0;
  billing.authenticateAndAuthorizeSyncAiRequest = async () => ({ ok: true, userId: 'test-user', projectId: 'test-project' });
  billing.acquireSynchronousCreditGuard = async () => ({
    ok: true,
    guard: {
      isFinalized: () => false,
      settleVerifiedOnce: async (credits: number) => { settledCredits += credits; return { success: true }; },
      releaseOnce: async () => ({ success: true }),
    },
  });
  process.env.DEEPINFRA_API_KEY = 'mock-key-never-used';
  (PostRenderVisualReviewer as any).reviewFrameSamples = async (params: any) => {
    productionReviewCalls++;
    return originalReviewerMethod({ ...params, visionProvider: mockedVision('scene-2') });
  };
  try {
    const request = new Request('http://localhost/api/ai/editing/post-render-review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'test-project', durationSec: 30, contactSheetDataUri: 'data:image/png;base64,AA==',
        samples, contract, timelineItems: initialTimeline.map(({ id, type, locked, textStyle }) => ({ id, type, locked, textStyle })),
        attempts: 0, maxAttempts: 2, triedFindingIds: [],
      }),
    });
    const response = await postRenderReviewPOST(request as any);
    const responseBody = await response.json();
    eq(response.status, 200, 'real post-render API orchestration accepts an authenticated rendered review');
    eq(productionReviewCalls, 1, 'production review route invokes PostRenderVisualReviewer');
    eq(responseBody.report.findings[0].sceneId, 'scene-2', 'production route returns the correctly localized finding');
    eq(settledCredits, 10, 'paid review usage is settled through its guarded credit reservation');

    const repairRequest = new Request('http://localhost/api/ai/editing/post-render-repair', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'test-project', contract, finding: responseBody.report.findings[0],
        proposal: responseBody.report.repairProposals[0],
        timelineItems: initialTimeline.filter((item) => item.id === 'scene-2-title'),
      }),
    });
    const repairResponse = await postRenderRepairPOST(repairRequest as any);
    const repairBody = await repairResponse.json();
    eq(repairResponse.status, 200, 'approved repair route accepts the exact finding and contract mapping');
    eq(repairBody.updatedItems, [{ id: 'scene-2-title', textStyle: { fontSize: 36 } }], 'corrector returns only the targeted Native Timeline patch');
  } finally {
    billing.authenticateAndAuthorizeSyncAiRequest = originalAuth;
    billing.acquireSynchronousCreditGuard = originalAcquire;
    (PostRenderVisualReviewer as any).reviewFrameSamples = originalReviewerMethod;
    if (priorVisionKey === undefined) delete process.env.DEEPINFRA_API_KEY;
    else process.env.DEEPINFRA_API_KEY = priorVisionKey;
  }
  console.log(`Phase D post-render tests: ${checks} assertions passed (mock critic/corrector; no paid provider calls).`);
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
