import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { saveTimelineWithCasAtomic } from '@/server/project/project-blocks-persistence';

export async function POST(request: NextRequest) {
    try {
        if (!process.env.HASURA_ADMIN_SECRET) {
            console.error('HASURA_ADMIN_SECRET is not set');
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        const body = await request.json();
        const { projectId, blocksJson, expectedRevision, aiMetadataDelta } = body || {};

        if (!projectId || !blocksJson || typeof blocksJson !== 'object' || Array.isArray(blocksJson)) {
            return NextResponse.json({ error: 'Missing or invalid projectId or blocksJson' }, { status: 400 });
        }

        // Verify authentication and project ownership
        const ownership = await verifyProjectOwnership(request, projectId);
        if (!ownership.authorized) {
            return NextResponse.json({ error: ownership.error }, { status: ownership.status });
        }

        const parsedExpectedRevision =
            typeof expectedRevision === 'number' && Number.isInteger(expectedRevision)
                ? expectedRevision
                : typeof expectedRevision === 'string' && /^\d+$/.test(expectedRevision)
                    ? Number(expectedRevision)
                    : -1;

        const safeAiDelta =
            aiMetadataDelta && typeof aiMetadataDelta === 'object' && !Array.isArray(aiMetadataDelta)
                ? aiMetadataDelta
                : undefined;

        const result = await saveTimelineWithCasAtomic({
            projectId,
            expectedRevision: parsedExpectedRevision,
            timelineBlocks: blocksJson,
            aiMetadataDelta: safeAiDelta,
        });

        if (result.status === 'not_found') {
            return NextResponse.json({ error: 'Project record not found' }, { status: 404 });
        }

        if (result.status === 'conflict') {
            return NextResponse.json(
                {
                    error: 'TIMELINE_REVISION_CONFLICT',
                    code: 'TIMELINE_REVISION_CONFLICT',
                    message:
                        parsedExpectedRevision < 0
                            ? 'expectedRevision is required to save timeline changes safely.'
                            : `Timeline save rejected: client revision ${parsedExpectedRevision} is behind server revision ${result.currentRevision}.`,
                    currentRevision: result.currentRevision,
                    latestBlocksJson: result.latestBlocksJson,
                },
                { status: 409 }
            );
        }

        return NextResponse.json(
            {
                message: 'Timeline saved successfully',
                projectId,
                revision: result.revision,
                aiMetadata: result.blocksJson?.aiMetadata,
            },
            { status: 200 }
        );
    } catch (error: any) {
        console.error('Save Timeline API Error:', error?.message || error);
        return NextResponse.json(
            { error: error?.message || 'Internal Server Error' },
            { status: 500 }
        );
    }
}
