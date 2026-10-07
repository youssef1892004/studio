import { NextRequest, NextResponse } from 'next/server';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';

export async function POST(request: NextRequest) {
    try {
        const adminSecret = process.env.HASURA_ADMIN_SECRET;
        if (!adminSecret) {
            console.error('HASURA_ADMIN_SECRET is not set');
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        const { projectId, blocksJson } = await request.json();

        if (!projectId || !blocksJson) {
            return NextResponse.json({ error: 'Missing projectId or blocksJson' }, { status: 400 });
        }

        // Verify authentication and project ownership
        const ownership = await verifyProjectOwnership(request, projectId);
        if (!ownership.authorized) {
            return NextResponse.json({ error: ownership.error }, { status: ownership.status });
        }

        // Fetch existing project to safely merge blocks_json (preserve aiAuditResult, aiArtifacts, transcript, etc.)
        const GET_EXISTING_QUERY = `
            query GetExistingBlocks($id: uuid!) {
                Voice_Studio_projects_by_pk(id: $id) {
                    blocks_json
                }
            }
        `;
        const existingRes = await executeGraphQL<any>({
            query: GET_EXISTING_QUERY,
            variables: { id: projectId },
            headers: { 'x-hasura-admin-secret': adminSecret },
        });

        let existingBlocks = existingRes.data?.Voice_Studio_projects_by_pk?.blocks_json || {};
        if (typeof existingBlocks === 'string') {
            try { existingBlocks = JSON.parse(existingBlocks); } catch {}
        }

        const mergedBlocks = (typeof existingBlocks === 'object' && !Array.isArray(existingBlocks))
            ? { ...existingBlocks, ...blocksJson }
            : blocksJson;

        const response = await executeGraphQL({
            query: UPDATE_PROJECT_BLOCKS,
            variables: {
                id: projectId,
                blocks_json: mergedBlocks,
            },
            headers: {
                'x-hasura-admin-secret': adminSecret,
            },
        });

        if (response.errors) {
            console.error('Hasura Error saving timeline (blocks_json):', response.errors);
            return NextResponse.json({ error: 'Failed to update timeline' }, { status: 500 });
        }

        return NextResponse.json({ message: 'Timeline saved successfully' }, { status: 200 });

    } catch (error) {
        console.error('Save Timeline API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
