import { NextRequest, NextResponse } from 'next/server';
import type { CreativePlanContract } from '@/lib/creative-plan-contract';
import type { PostRenderFinding, PostRenderRepairProposal } from '@/lib/post-render-quality';
import type { TimelineItem } from '@/lib/types';
import { validateCreativePlanContract } from '@/lib/creative-plan-contract';
import { authenticateAndAuthorizeSyncAiRequest } from '@/server/credits/synchronous-ai-billing';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (typeof body?.projectId !== 'string') {
      return NextResponse.json({ success: false, error: 'Missing projectId.' }, { status: 400 });
    }
    const auth = await authenticateAndAuthorizeSyncAiRequest(request, { projectId: body.projectId, requireProjectId: true });
    if (!auth.ok) return auth.response;
    const contract = body.contract as CreativePlanContract;
    if (!contract || !validateCreativePlanContract(contract).valid) {
      return NextResponse.json({ success: false, error: 'A valid Creative Plan Contract is required for targeted repair.' }, { status: 400 });
    }
    const finding = body.finding as PostRenderFinding;
    const proposal = body.proposal as PostRenderRepairProposal;
    if (!finding || !proposal || !Array.isArray(body.timelineItems) || body.timelineItems.length > 100) {
      return NextResponse.json({ success: false, error: 'Invalid targeted repair request.' }, { status: 400 });
    }
    const allowedIds = new Set(proposal.itemChanges?.map((change) => change.itemId) || []);
    const scene = contract.scenes.find((candidate) => candidate.sceneId === finding.sceneId);
    if (!scene?.timelineMapping || scene.timelineMapping.items.length === 0 || !allowedIds.size) {
      return NextResponse.json({ success: false, error: 'Finding has no reliable Native Timeline mapping.' }, { status: 409 });
    }
    const items = body.timelineItems.map((item: any) => ({
      id: String(item?.id || ''),
      type: item?.type,
      locked: Boolean(item?.locked),
      textStyle:
        item?.textStyle && typeof item.textStyle === 'object'
          ? { fontSize: Number(item.textStyle.fontSize) }
          : undefined,
      motionGraphics:
        item?.motionGraphics && typeof item.motionGraphics === 'object'
          ? item.motionGraphics
          : undefined,
      opacity: typeof item?.opacity === 'number' ? item.opacity : undefined,
      start: Number.isFinite(Number(item?.start)) ? Number(item.start) : 0,
      duration: Number.isFinite(Number(item?.duration)) ? Number(item.duration) : 0,
      trimStart: Number.isFinite(Number(item?.trimStart)) ? Number(item.trimStart) : undefined,
      trimEnd: Number.isFinite(Number(item?.trimEnd)) ? Number(item.trimEnd) : undefined,
      content: typeof item?.content === 'string' ? item.content : '',
    })) as TimelineItem[];
    if (items.some((item) => !allowedIds.has(item.id))) {
      return NextResponse.json({ success: false, error: 'Repair input includes an unrelated timeline item.' }, { status: 400 });
    }
    const repaired = TargetedSceneCorrector.applyApprovedNativeTimelineRepair({ finding, proposal, contract, timelineItems: items });
    if (!repaired) return NextResponse.json({ success: false, error: 'Repair was rejected because its evidence or timeline mapping changed.' }, { status: 409 });
    return NextResponse.json({
      success: true,
      sceneId: finding.sceneId,
      action: proposal.action || finding.recommendedCorrection || 'reduce_text_size',
      updatedItems: repaired.map((item) => ({
        id: item.id,
        textStyle: item.textStyle,
        motionGraphics: item.motionGraphics,
        opacity: item.opacity,
        duration: item.duration,
        trimEnd: item.trimEnd,
      })),
    });
  } catch (error: any) {
    console.error('[post-render-repair] Failed:', error);
    return NextResponse.json({ success: false, error: error?.message || 'Targeted repair failed.' }, { status: 500 });
  }
}
