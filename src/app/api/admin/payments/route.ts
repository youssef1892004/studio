import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { SUPER_ADMIN_ID } from '@/server/auth/super-admin-mfa';
import { getCentralPayOrigin, getPayAdminApiKey } from '@/server/payments/central-pay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId || userId !== SUPER_ADMIN_ID) {
      return NextResponse.json({ error: 'Forbidden: Super Admin access required' }, { status: 403 });
    }

    const url = new URL(req.url);
    const product = url.searchParams.get('product');
    let gatewayData: Record<string, unknown> = {};
    let gatewayStatus = 200;

    try {
      const upstreamUrl = new URL(`${getCentralPayOrigin()}/api/v1/admin/overview`);
      if (product === 'studio_plan' || product === 'studio_credits') {
        upstreamUrl.searchParams.set('product', product);
      }
      const res = await fetch(upstreamUrl.toString(), {
        method: 'GET',
        headers: { 'x-muejam-api-key': getPayAdminApiKey() },
        cache: 'no-store',
      });
      gatewayStatus = res.status;
      gatewayData = await res.json().catch(() => ({ error: 'Invalid response from Muejam Pay' }));
    } catch (e: unknown) {
      gatewayData = { warning: e instanceof Error ? e.message : 'Gateway overview unreachable' };
    }

    // Fetch local Studio Voice_Studio.payments orders & KPI summary (read-only)
    let studioPayments: any[] = [];
    const graphqlUrl = (
      process.env.HASURA_GRAPHQL_URL ||
      process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
      ''
    ).trim();
    const adminSecret = (process.env.HASURA_ADMIN_SECRET || '').trim();
    if (graphqlUrl && adminSecret) {
      const gRes = await fetch(graphqlUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': adminSecret,
        },
        body: JSON.stringify({
          query: `
            query AdminStudioPaymentsOverview {
              Voice_Studio_payments(order_by: { created_at: desc }, limit: 150) {
                id
                user_id
                plan_id
                amount
                currency
                payment_method
                transaction_id
                paymob_transaction_id
                status
                created_at
              }
            }
          `,
        }),
        cache: 'no-store',
      }).catch(() => null);
      if (gRes && gRes.ok) {
        const gJson = await gRes.json().catch(() => ({}));
        if (Array.isArray(gJson?.data?.Voice_Studio_payments)) {
          studioPayments = gJson.data.Voice_Studio_payments;
        }
      }
    }

    const totalRevenueEgp = studioPayments
      .filter((p) => p.status === 'paid' || p.status === 'successful')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    return NextResponse.json(
      {
        ...gatewayData,
        gatewayStatus,
        studioPayments,
        summary: {
          totalOrders: studioPayments.length,
          paidOrders: studioPayments.filter((p) => p.status === 'paid' || p.status === 'successful').length,
          pendingOrders: studioPayments.filter((p) => p.status === 'pending').length,
          manualReviewOrders: studioPayments.filter((p) => p.status === 'pending_review').length,
          failedOrders: studioPayments.filter((p) => p.status === 'failed' || p.status === 'rejected').length,
          totalRevenueEgp,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[Admin Payments Overview] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch payments overview' },
      { status: 500 }
    );
  }
}
