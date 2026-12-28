import { NextRequest, NextResponse } from 'next/server';
import { getToolById } from '@/lib/tools/registry';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { WalletUnavailableError, getAccountBalanceSnapshot } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const tool = getToolById(String(body?.toolId || ''));
  if (!tool) {
    return NextResponse.json({ error: `Unknown toolId: ${body?.toolId || ''}` }, { status: 400 });
  }

  let estimatedCredits = tool.estimatedCredits;
  const breakdown: Array<{ label: string; credits: number }> = [];

  if (tool.id === 'script-writer') {
    const lengthSec = Number(body?.input?.targetDurationSec || 30);
    const mode = String(body?.input?.mode || 'draft');
    const base = mode === 'rewrite' ? 10 : lengthSec >= 45 ? 12 : 8;
    estimatedCredits = base;
    breakdown.push({
      label: mode === 'rewrite' ? 'Script rewrite (LLM)' : `Script draft (${lengthSec}s, LLM)`,
      credits: base,
    });
  } else if (tool.id === 'video-studio') {
    const shotCount = Array.isArray(body?.input?.shots) ? body.input.shots.length : 0;
    const visionCredits = shotCount * 3;
    const baseVideoCredits = 15;
    estimatedCredits = baseVideoCredits + visionCredits;
    breakdown.push({ label: 'Script + Arabic TTS + alignment', credits: baseVideoCredits });
    if (visionCredits > 0) {
      breakdown.push({ label: `Screenshot Vision (${shotCount})`, credits: visionCredits });
    }
  } else {
    breakdown.push({ label: `${tool.labelEn} (estimated)`, credits: tool.estimatedCredits });
  }

  try {
    const wallet = await getAccountBalanceSnapshot(userId);
    return NextResponse.json({
      ok: true,
      toolId: tool.id,
      estimatedCredits,
      breakdown,
      balanceBefore: wallet.balance,
      canAfford: wallet.balance >= estimatedCredits,
      storageBackend: wallet.storageBackend,
      devLedger: wallet.devLedger,
    });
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
    throw err;
  }
}
