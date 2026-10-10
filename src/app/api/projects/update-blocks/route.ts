import { NextResponse } from 'next/server';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';
import { verifyProjectOwnership } from '@/lib/project-auth';

export async function POST(req: Request) {
  try {
    const { projectId, blocks_json } = await req.json();

    if (!projectId || !blocks_json) {
      return NextResponse.json({ error: 'Missing projectId or blocks_json' }, { status: 400 });
    }

    // Verify authentication and project ownership
    const ownership = await verifyProjectOwnership(req, projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    const result = await executeGraphQL({
      query: UPDATE_PROJECT_BLOCKS,
      variables: { id: projectId, blocks_json },
    });

    if (result.errors) {
      console.error("[update-blocks] GraphQL Error:", result.errors);
      return NextResponse.json({ error: result.errors[0].message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[update-blocks] Internal Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
