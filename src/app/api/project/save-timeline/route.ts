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

        if (existingRes.errors && existingRes.errors.length > 0) {
            console.error('Hasura error reading existing project blocks:', existingRes.errors);
            return NextResponse.json({ error: 'Failed to read project state from database' }, { status: 500 });
        }

        const projectRecord = existingRes.data?.Voice_Studio_projects_by_pk;
        if (!projectRecord) {
            console.error('Project not found in Hasura database:', projectId);
            return NextResponse.json({ error: 'Project record not found' }, { status: 404 });
        }

        let existingBlocks = projectRecord.blocks_json || {};
        if (typeof existingBlocks === 'string') {
            try { existingBlocks = JSON.parse(existingBlocks); } catch {}
        }

        const mergedBlocks = (typeof existingBlocks === 'object' && !Array.isArray(existingBlocks))
            ? { ...existingBlocks, ...blocksJson }
            : blocksJson;

        const response = await executeGraphQL<any>({
            query: UPDATE_PROJECT_BLOCKS,
            variables: {
                id: projectId,
                blocks_json: mergedBlocks,
            },
            headers: {
                'x-hasura-admin-secret': adminSecret,
            },
        });

        if (response.errors && response.errors.length > 0) {
            console.error('Hasura Error saving timeline (blocks_json):', response.errors);
            return NextResponse.json({ error: 'Failed to update timeline in database' }, { status: 500 });
        }

        const updatedRecord = response.data?.update_Voice_Studio_projects_by_pk;
        if (!updatedRecord || !updatedRecord.id) {
            console.error('Hasura mutation returned 0 updated rows for project:', projectId);
            return NextResponse.json({ error: 'Database update failed: record not updated' }, { status: 500 });
        }

        return NextResponse.json({ message: 'Timeline saved successfully', projectId: updatedRecord.id }, { status: 200 });

    } catch (error: any) {
        console.error('Save Timeline API Error:', error?.message || error);
        return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
    }
}
