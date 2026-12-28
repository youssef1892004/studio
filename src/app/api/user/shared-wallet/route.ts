import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getSharedWalletOverview } from '@/lib/payments/shared-wallet';
import {
  DEFAULT_SUPPORT_WHATSAPP,
  REFUND_POLICY_AR,
  REFUND_POLICY_EN,
} from '@/server/payments/central-pay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const overview = await getSharedWalletOverview(userId);
    return NextResponse.json({
      ok: true,
      ...overview,
      refundPolicy: {
        ar: REFUND_POLICY_AR,
        en: REFUND_POLICY_EN,
      },
      supportWhatsapp: overview.manualConfig.supportWhatsapp || DEFAULT_SUPPORT_WHATSAPP,
    });
  } catch (err: unknown) {
    console.error('[GET /api/user/shared-wallet] error:', err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to load shared wallet' },
      { status: 500 }
    );
  }
}
