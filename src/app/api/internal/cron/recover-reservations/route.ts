import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { recoverStaleCreditReservations } from '@/server/credits/credits.service';
import { reconcileAllUnsettledAndAbandonedCreationJobs } from '@/server/credits/background-job-billing';

export const dynamic = 'force-dynamic';

function safeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  console.log('[CRON_RECOVER_RESERVATIONS_START]', new Date().toISOString());

  try {
    const configuredSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || process.env.HASURA_ADMIN_SECRET;
    
    if (!configuredSecret) {
      console.error('[CRON_RECOVER_RESERVATIONS_ERROR] No CRON_SECRET configured on server');
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const authHeader = req.headers.get('authorization') || '';
    const cronSecretHeader = req.headers.get('x-cron-secret') || '';
    let providedSecret = '';

    if (authHeader.startsWith('Bearer ')) {
      providedSecret = authHeader.substring(7).trim();
    } else if (cronSecretHeader) {
      providedSecret = cronSecretHeader.trim();
    }

    if (!providedSecret || !safeCompare(providedSecret, configuredSecret)) {
      console.warn('[CRON_RECOVER_RESERVATIONS_UNAUTHORIZED] Rejected invalid cron secret');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 1. Reconcile crash-abandoned or unsettled terminal Creation Chat background jobs first
    const jobReconcile = await reconcileAllUnsettledAndAbandonedCreationJobs();

    // 2. Execute stale reservation recovery with 5-minute timeout window
    const { recoveredCount } = await recoverStaleCreditReservations(5);
    const durationMs = Date.now() - startTime;

    console.log('[CRON_RECOVER_RESERVATIONS_COMPLETE]', {
      recovered: recoveredCount,
      abandoned_jobs_failed: jobReconcile.abandonedJobsFailed,
      job_reservations_reconciled: jobReconcile.reservationsReconciled,
      duration_ms: durationMs,
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({
      status: 'ok',
      recovered: recoveredCount,
      abandoned_jobs_failed: jobReconcile.abandonedJobsFailed,
      job_reservations_reconciled: jobReconcile.reservationsReconciled,
      duration_ms: durationMs,
      timestamp: new Date().toISOString(),
    }, {
      status: 200,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      }
    });
  } catch (error: any) {
    const durationMs = Date.now() - startTime;
    console.error('[CRON_RECOVER_RESERVATIONS_FAILED]', error?.message || error);
    return NextResponse.json({
      error: 'Internal operational error',
      duration_ms: durationMs,
    }, { status: 500 });
  }
}
