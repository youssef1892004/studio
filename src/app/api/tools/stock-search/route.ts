import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/tools/stock-search?q=...&type=image|video&orientation=all|horizontal|vertical&page=1
 * Thin server wrapper directly reusing the existing PixabayProvider adapter.
 */
export async function GET(req: NextRequest) {
  const userId = getUserId(req);
  if (!userId && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const query = (searchParams.get('q') || '').trim();
  const type = searchParams.get('type') === 'video' ? 'video' : 'image';
  const orientation = (searchParams.get('orientation') || 'all') as 'all' | 'horizontal' | 'vertical';
  const page = Math.max(1, Number(searchParams.get('page') || 1));
  const perPage = Math.min(20, Math.max(4, Number(searchParams.get('perPage') || 12)));

  if (!query) {
    return NextResponse.json({ ok: false, error: 'Search query (q) is required.' }, { status: 400 });
  }

  try {
    const provider = new PixabayProvider();
    const items =
      type === 'video'
        ? await provider.searchVideos({ query, orientation, page, perPage })
        : await provider.searchImages({ query, orientation, page, perPage });

    return NextResponse.json({
      ok: true,
      provider: provider.name,
      type,
      query,
      page,
      items,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
