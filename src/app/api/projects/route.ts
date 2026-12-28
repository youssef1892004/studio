import { NextRequest, NextResponse } from 'next/server';
import { executeGraphQL } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';

export async function GET() {
    return NextResponse.json(
        { error: 'Method Not Allowed. Projects are fetched via GraphQL directly.' },
        { status: 405 }
    );
}

const DELETE_PROJECT_ADMIN_MUTATION = `
  mutation DeleteProjectAndRelations($id: uuid!) {
    delete_Voice_Studio_blocks(where: { project_id: { _eq: $id } }) {
      affected_rows
    }
    delete_Voice_Studio_Asset(where: { project_id: { _eq: $id } }) {
      affected_rows
    }
    delete_Voice_Studio_projects_by_pk(id: $id) {
      id
    }
  }
`;

export async function DELETE(req: NextRequest) {
    try {
        const adminSecret = process.env.HASURA_ADMIN_SECRET;
        if (!adminSecret) {
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        let projectId = req.nextUrl.searchParams.get('projectId') || req.nextUrl.searchParams.get('id') || '';
        if (!projectId) {
            const body = await req.json().catch(() => null);
            projectId = String(body?.projectId || body?.id || '').trim();
        }

        if (!projectId) {
            return NextResponse.json({ error: 'Missing projectId' }, { status: 400 });
        }

        const ownership = await verifyProjectOwnership(req, projectId);
        if (!ownership.authorized) {
            return NextResponse.json({ error: ownership.error }, { status: ownership.status });
        }

        const response = await executeGraphQL<{
            delete_Voice_Studio_projects_by_pk?: { id: string } | null;
        }>({
            query: DELETE_PROJECT_ADMIN_MUTATION,
            variables: { id: projectId },
            headers: {
                'x-hasura-admin-secret': adminSecret,
            },
        });

        if (response.errors && response.errors.length > 0) {
            return NextResponse.json(
                { error: response.errors[0]?.message || 'Failed to delete project' },
                { status: 500 }
            );
        }

        const deleted = response.data?.delete_Voice_Studio_projects_by_pk;
        if (!deleted) {
            return NextResponse.json({ error: 'Project not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, id: deleted.id }, { status: 200 });
    } catch (err: any) {
        console.error('[DELETE /api/projects] Error:', err);
        return NextResponse.json(
            { error: err?.message || 'Internal Server Error' },
            { status: 500 }
        );
    }
}
