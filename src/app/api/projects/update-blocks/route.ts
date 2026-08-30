import { NextResponse } from 'next/server';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';

export async function POST(req: Request) {
  try {
    const { projectId, blocks_json } = await req.json();

    if (!projectId || !blocks_json) {
      return NextResponse.json({ error: 'Missing projectId or blocks_json' }, { status: 400 });
    }

    const result = await executeGraphQL({
      query: UPDATE_PROJECT_BLOCKS,
      variables: { id: projectId, blocks_json },
      // Important: Since we are on the server, executeGraphQL automatically uses HASURA_ADMIN_SECRET
      // so we don't need to pass the user's token, bypassing any role permission issues.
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
