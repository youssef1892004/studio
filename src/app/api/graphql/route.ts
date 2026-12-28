import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';

export const runtime = 'nodejs';

const HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL || 'https://graphql.muejam.com/v1/graphql';

/**
 * POST /api/graphql
 * Reliable same-origin GraphQL proxy fallback for browser requests.
 * Eliminates client-side CORS issues, ad-blocker blocks, and cross-origin fetch failures.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { query, variables } = body || {};

    if (!query) {
      return NextResponse.json({ errors: [{ message: 'Missing query parameter.' }] }, { status: 400 });
    }

    let authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      const cookieStr = req.headers.get('cookie') || '';
      const match = cookieStr.match(/(?:^|;\s*)token=([^;]+)/);
      if (match) {
        authHeader = `Bearer ${decodeURIComponent(match[1])}`;
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (authHeader) {
      if (!getUserId(req)) {
        return NextResponse.json({ errors: [{ message: 'Unauthorized: invalid or expired session.' }] }, { status: 401 });
      }
      headers['Authorization'] = authHeader;
    }

    let response: Response | undefined;
    let attempts = 0;
    while (attempts < 2) {
      try {
        response = await fetch(HASURA_GRAPHQL_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify({ query, variables }),
        });
        if (response.status >= 502 && response.status <= 504 && attempts === 0) {
          attempts++;
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        break;
      } catch (err) {
        attempts++;
        if (attempts >= 2) throw err;
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    if (!response) {
      return NextResponse.json({ errors: [{ message: 'Failed to connect to GraphQL backend' }] }, { status: 502 });
    }

    const rawText = await response.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      const status = response.status >= 500 ? response.status : 502;
      return NextResponse.json(
        {
          errors: [
            {
              message: `GraphQL backend returned non-JSON HTTP ${response.status}: ${rawText.slice(0, 120).trim()}`,
            },
          ],
        },
        { status }
      );
    }
    return NextResponse.json(data, { status: response.status });
  } catch (err: any) {
    console.error('[/api/graphql] Proxy error:', err);
    return NextResponse.json(
      { errors: [{ message: err?.message || 'Internal GraphQL proxy error' }] },
      { status: 500 }
    );
  }
}
