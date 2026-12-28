import { NextRequest, NextResponse } from 'next/server';
import { validateCreativePlanContract, type CreativePlanContract } from '@/lib/creative-plan-contract';
import { getMappedSceneAtTime, type PostRenderFrameEvidence } from '@/lib/post-render-quality';
import { PostRenderVisualReviewer } from '@/server/ai/creative-brain/PostRenderVisualReviewer';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const maxDuration = 60;
const MAX_SAMPLES = 12;
const MAX_SHEET_CHARS = 6 * 1024 * 1024;
const MAX_TIMELINE_ITEMS = 500;

export async function POST(request: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body = await request.json();
    const projectId = typeof body?.projectId === 'string' ? body.projectId : '';
    if (!projectId) return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    const auth = await authenticateAndAuthorizeSyncAiRequest(request, { projectId, requireProjectId: true });
    if (!auth.ok) return auth.response;

    if (!Array.isArray(body.samples) || body.samples.length < 1 || body.samples.length > MAX_SAMPLES) {
      return NextResponse.json({ success: false, error: `Expected 1-${MAX_SAMPLES} rendered frame samples.` }, { status: 400 });
    }
    if (typeof body.contactSheetDataUri !== 'string' || body.contactSheetDataUri.length > MAX_SHEET_CHARS || !/^data:image\/(jpeg|png);base64,/.test(body.contactSheetDataUri)) {
      return NextResponse.json({ success: false, error: 'Invalid or oversized rendered contact sheet.' }, { status: 400 });
    }
    const contract = body.contract as CreativePlanContract | undefined;
    const validation = contract ? validateCreativePlanContract(contract) : null;
    const timelineItems = Array.isArray(body.timelineItems) ? body.timelineItems.slice(0, MAX_TIMELINE_ITEMS) : [];
    const timelineIds = new Set(timelineItems.map((item: any) => String(item?.id || '')).filter(Boolean));
    const safeContract = validation?.valid ? {
      ...contract!,
      scenes: contract!.scenes.map((scene) => scene.timelineMapping ? {
        ...scene,
        timelineMapping: {
          ...scene.timelineMapping,
          items: scene.timelineMapping.items.filter((item) => timelineIds.has(item.timelineItemId)),
        },
      } : scene),
    } : undefined;

    const samples: Array<PostRenderFrameEvidence & { sceneId: string | null }> = body.samples.map((raw: any) => {
      const timestampSec = Number(raw?.timestampSec);
      const candidateSceneId = typeof raw?.sceneId === 'string' ? raw.sceneId : null;
      const mapped = safeContract ? getMappedSceneAtTime(safeContract, timestampSec) : null;
      const sceneId = mapped && mapped.sceneId === candidateSceneId ? candidateSceneId : null;
      return {
        frameId: String(raw?.frameId || '').slice(0, 80),
        timestampSec,
        timestampBasis: raw?.timestampBasis === 'browser_current_time_after_seek' ? raw.timestampBasis : undefined,
        sha256: /^[a-f0-9]{64}$/i.test(String(raw?.sha256 || '')) ? String(raw.sha256).toLowerCase() : undefined,
        blackPixelRatio: Number.isFinite(Number(raw?.blackPixelRatio)) ? Math.max(0, Math.min(1, Number(raw.blackPixelRatio))) : 0,
        sampleRole: typeof raw?.sampleRole === 'string' ? raw.sampleRole : undefined,
        pairId: typeof raw?.pairId === 'string' ? raw.pairId.slice(0, 80) : undefined,
        width: Number.isFinite(Number(raw?.width)) ? Number(raw.width) : undefined,
        height: Number.isFinite(Number(raw?.height)) ? Number(raw.height) : undefined,
        meanLuma: Number.isFinite(Number(raw?.meanLuma)) ? Math.max(0, Math.min(1, Number(raw.meanLuma))) : undefined,
        sceneId,
      };
    });
    if (samples.some((sample) => !sample.frameId || !Number.isFinite(sample.timestampSec) || sample.timestampSec < 0)) {
      return NextResponse.json({ success: false, error: 'Frame samples contain invalid evidence references.' }, { status: 400 });
    }

    const hasVision = Boolean(process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5);
    if (hasVision) {
      const guardResult = await acquireSynchronousCreditGuard({
        userId: auth.userId,
        operation: 'post_render_review',
        requiredCredits: calculateOperationCredits('post_render_review'),
        referenceId: auth.projectId || null,
      });
      if (!guardResult.ok) return guardResult.response;
      creditGuard = guardResult.guard;
    }

    const report = await PostRenderVisualReviewer.reviewFrameSamples({
      contactSheetDataUri: body.contactSheetDataUri,
      durationSec: Number(body.durationSec) || undefined,
      samples,
      contract: safeContract,
      timelineItems,
      audioSummary: body.audioSummary && typeof body.audioSummary === 'object' ? body.audioSummary : null,
      pacingConfig: body.pacingConfig && typeof body.pacingConfig === 'object' ? body.pacingConfig : undefined,
      language: typeof body.language === 'string' ? body.language : undefined,
      direction: body.direction === 'rtl' || body.direction === 'ltr' ? body.direction : undefined,
      attempts: body.attempts,
      maxAttempts: body.maxAttempts,
      triedFindingIds: Array.isArray(body.triedFindingIds) ? body.triedFindingIds : [],
      coverageComplete: Boolean(safeContract?.scenes.some((scene) => scene.timelineMapping?.items.length)) &&
        (safeContract?.scenes || []).filter((scene) => scene.timelineMapping?.items.length).every((scene) => samples.some((sample) => sample.sceneId === scene.sceneId)),
      omittedSceneIds: (safeContract?.scenes || [])
        .filter((scene) => scene.timelineMapping?.items.length && !samples.some((sample) => sample.sceneId === scene.sceneId))
        .map((scene) => scene.sceneId),
      skipVisionModel: !hasVision,
    });
    if (creditGuard) {
      const usage = report.visionExecuted ? calculateOperationCredits('post_render_review') : 0;
      await creditGuard.settleVerifiedOnce(usage, {
        billingBasis: 'fixed_operation_credits',
        findingCount: report.findings.length,
        sampleCount: samples.length,
      }, 'vision_review_unavailable');
    }
    return NextResponse.json({ success: true, report, contractValidation: validation });
  } catch (error: any) {
    if (creditGuard && !creditGuard.isFinalized()) await creditGuard.releaseOnce('post_render_review_failed');
    console.error('[post-render-review] Failed:', error);
    return NextResponse.json({
      success: true,
      report: { status: 'unavailable', reason: error?.message || 'post_render_review_failed', visionExecuted: false, findings: [], repairProposals: [], omittedSceneIds: [], attempts: 0, maxAttempts: 2 },
    }, { status: 200 });
  }
}
