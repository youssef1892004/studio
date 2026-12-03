import { NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  mergeProjectPartialBlocksAtomic,
  saveTimelineWithCasAtomic,
  type ProjectPartialBlocksPatch,
} from '@/server/project/project-blocks-persistence';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { projectId, patch, blocks_json, expectedRevision, aiMetadataDelta } = body || {};

    if (!projectId || (!patch && !blocks_json)) {
      return NextResponse.json(
        { error: 'Missing projectId or update payload (patch or blocks_json)' },
        { status: 400 }
      );
    }

    // Verify authentication and project ownership
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    // 1. Preferred atomic partial-path merge (artifacts, workflow events, aiMetadata, creationChat, etc.)
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      const res = await mergeProjectPartialBlocksAtomic({
        projectId,
        patch: patch as ProjectPartialBlocksPatch,
      });

      if (!res.updated) {
        return NextResponse.json({ error: 'Project record not found' }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        revision: res.revision,
        blocks_json: res.blocksJson,
      });
    }

    // 2. Legacy `blocks_json` caller guard: NEVER permit an unversioned full-document overwrite!
    if (!blocks_json || typeof blocks_json !== 'object' || Array.isArray(blocks_json)) {
      return NextResponse.json({ error: 'Invalid blocks_json object' }, { status: 400 });
    }

    // If caller includes Timeline `layers`, enforce strict optimistic concurrency (`expectedRevision`)
    if (Array.isArray(blocks_json.layers)) {
      const parsedRev =
        typeof expectedRevision === 'number' && Number.isInteger(expectedRevision)
          ? expectedRevision
          : -1;

      const casRes = await saveTimelineWithCasAtomic({
        projectId,
        expectedRevision: parsedRev,
        timelineBlocks: blocks_json,
        aiMetadataDelta:
          aiMetadataDelta && typeof aiMetadataDelta === 'object' ? aiMetadataDelta : undefined,
      });

      if (casRes.status === 'not_found') {
        return NextResponse.json({ error: 'Project record not found' }, { status: 404 });
      }

      if (casRes.status === 'conflict') {
        return NextResponse.json(
          {
            error: 'TIMELINE_REVISION_CONFLICT',
            code: 'TIMELINE_REVISION_CONFLICT',
            message:
              'Full timeline updates via /api/projects/update-blocks require a matching expectedRevision.',
            currentRevision: casRes.currentRevision,
            latestBlocksJson: casRes.latestBlocksJson,
          },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        revision: casRes.revision,
        blocks_json: casRes.blocksJson,
      });
    }

    // Non-timeline partial metadata object: merge only safe non-timeline paths under row lock
    const safePatch: ProjectPartialBlocksPatch = {};
    if (blocks_json.aiMetadata && typeof blocks_json.aiMetadata === 'object') {
      safePatch.aiMetadata = blocks_json.aiMetadata;
    }
    if (blocks_json.currentSelections && typeof blocks_json.currentSelections === 'object') {
      safePatch.currentSelections = blocks_json.currentSelections;
    }
    if (blocks_json.currentWorkflow && typeof blocks_json.currentWorkflow === 'object') {
      safePatch.currentWorkflow = blocks_json.currentWorkflow;
    }
    if (blocks_json.workflow && typeof blocks_json.workflow === 'object') {
      safePatch.workflow = blocks_json.workflow;
    }
    if (blocks_json.transcript && typeof blocks_json.transcript === 'object') {
      safePatch.transcript = blocks_json.transcript;
    }

    const merged = await mergeProjectPartialBlocksAtomic({
      projectId,
      patch: safePatch,
    });

    if (!merged.updated) {
      return NextResponse.json({ error: 'Project record not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      revision: merged.revision,
      blocks_json: merged.blocksJson,
    });
  } catch (error: any) {
    console.error('[update-blocks] Internal Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
