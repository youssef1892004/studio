import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { WalletUnavailableError, getAccountBalanceSnapshot } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const snapshot = await getAccountBalanceSnapshot(userId);
    return NextResponse.json({ ok: true, ...snapshot });
  } catch (err: unknown) {
    if (err instanceof WalletUnavailableError) {
      return NextResponse.json(
        {
          ok: false,
          code: 'WALLET_UNAVAILABLE',
          error: 'wallet unavailable',
          detail: err.message,
        },
        { status: 503 }
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
