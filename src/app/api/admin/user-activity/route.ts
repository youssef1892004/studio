import { NextRequest, NextResponse } from 'next/server';
import { checkIsAdmin } from '@/lib/admin-auth';
import {
  getUserActivityReport,
  AdminReportFilters,
  AccountStatus,
  ProductType,
} from '@/server/activity/user-activity.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (!checkIsAdmin(req)) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin access required', code: 'FORBIDDEN' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const offset = parseInt(searchParams.get('offset') || '0', 10);
    const search = searchParams.get('search') || undefined;
    const statusParam = searchParams.get('status') as AccountStatus | null;
    const productParam = searchParams.get('product') as ProductType | null;
    const onlineOnly = searchParams.get('onlineOnly') === 'true' || searchParams.get('onlineOnly') === '1';

    const filters: AdminReportFilters = {
      limit: isNaN(limit) ? 50 : Math.min(100, Math.max(1, limit)),
      offset: isNaN(offset) ? 0 : Math.max(0, offset),
      search: search?.trim() || undefined,
      status: (statusParam === 'active' || statusParam === 'inactive' || statusParam === 'suspended') ? statusParam : undefined,
      product: (productParam === 'studio' || productParam === 'library') ? productParam : undefined,
      onlineOnly,
    };

    const report = await getUserActivityReport(filters);

    return NextResponse.json({
      success: true,
      users: report.users,
      total: report.total,
      limit: filters.limit,
      offset: filters.offset,
      filters: {
        search: filters.search || null,
        status: filters.status || null,
        product: filters.product || null,
        onlineOnly: filters.onlineOnly || false,
      },
    }, {
      status: 200,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });

  } catch (err: any) {
    console.error('[API /api/admin/user-activity] Error:', err);
    return NextResponse.json(
      { error: 'Failed to retrieve user activity report', detail: err.message },
      { status: 500 }
    );
  }
}
