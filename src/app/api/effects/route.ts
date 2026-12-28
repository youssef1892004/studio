import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  executeGraphQL,
  GET_EFFECTS,
  INSERT_EFFECTS_MUTATION,
} from '@/lib/graphql';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const adminSecret = process.env.HASURA_ADMIN_SECRET;
    if (!adminSecret) {
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const res = await executeGraphQL<{ Voice_Studio_effects?: any[] }>({
      query: GET_EFFECTS,
      headers: {
        'x-hasura-admin-secret': adminSecret,
      },
    });

    if (res.errors && res.errors.length > 0 && !res.data?.Voice_Studio_effects) {
      return NextResponse.json(
        { error: res.errors[0]?.message || 'Failed to load effects library' },
        { status: 500 }
      );
    }

    const effects = (res.data?.Voice_Studio_effects || []).filter(
      (e) => e && typeof e.name === 'string' && !/hacked_via_browser/i.test(e.name)
    );

    return NextResponse.json({ effects }, { status: 200 });
  } catch (err: any) {
    console.error('[GET /api/effects] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminSecret = process.env.HASURA_ADMIN_SECRET;
    if (!adminSecret) {
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    if (!body || !body.name || !body.s3_key) {
      return NextResponse.json({ error: 'Missing required effect fields' }, { status: 400 });
    }

    const variables = {
      ...body,
      created_by: userId,
    };

    const res = await executeGraphQL<any>({
      query: INSERT_EFFECTS_MUTATION,
      variables,
      headers: {
        'x-hasura-admin-secret': adminSecret,
      },
    });

    if (res.errors && res.errors.length > 0) {
      return NextResponse.json(
        { error: res.errors[0]?.message || 'Failed to save effect' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        effect: res.data?.insert_Voice_Studio_effects?.returning?.[0] || null,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[POST /api/effects] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
