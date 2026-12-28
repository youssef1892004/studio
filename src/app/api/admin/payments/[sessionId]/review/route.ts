import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { hasuraPost } from '@/server/hasura-http';
import { SUPER_ADMIN_EMAIL, SUPER_ADMIN_ID } from '@/server/auth/super-admin-mfa';
import {
  getCentralPayOrigin,
  getPayAdminApiKey,
  parseCreditsFromItemId,
  PLAN_UUID_MAP,
} from '@/server/payments/central-pay';
import { CREDIT_PLANS, getPlanCreditsConfig } from '@/server/credits/credits.config';
import { emitSiemEvent, getClientIpFromRequest } from '@/lib/siem';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sqlText(val: string): string {
  const b64 = Buffer.from(String(val ?? ''), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlUuid(val: string, label: string): string {
  const clean = String(val || '').trim();
  if (!UUID_RE.test(clean)) throw new Error(`Invalid ${label} UUID`);
  return `'${clean}'::uuid`;
}

function resolvePlanFromMeta(paymentMethod: string, dbPlanId: string) {
  const planMatch = /\(studio_plan:([a-z0-9_-]+)\)/i.exec(paymentMethod || '');
  const key = planMatch?.[1]?.toLowerCase();
  if (key && CREDIT_PLANS[key]) return CREDIT_PLANS[key];
  const reverseKey = Object.entries(PLAN_UUID_MAP).find(([, uuid]) => uuid === dbPlanId)?.[0];
  return getPlanCreditsConfig(reverseKey || key);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const userId = getUserId(req);
    if (!userId || userId !== SUPER_ADMIN_ID) {
      return NextResponse.json({ error: 'Forbidden: Super Admin access required' }, { status: 403 });
    }

    const { sessionId } = await context.params;
    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action === 'approve' || body.action === 'reject' ? body.action : null;
    if (!action) {
      return NextResponse.json({ error: 'action must be "approve" or "reject"' }, { status: 400 });
    }

    const adminNote = typeof body.adminNote === 'string' ? body.adminNote.trim() : '';
    if (action === 'reject' && adminNote.length < 3) {
      return NextResponse.json(
        { error: 'Rejection reason (minimum 3 characters) is mandatory.' },
        { status: 400 }
      );
    }

    const reviewedBy =
      typeof body.reviewedBy === 'string' && body.reviewedBy.trim()
        ? body.reviewedBy.trim()
        : SUPER_ADMIN_EMAIL;

    // Handle local Studio manual payment orders (man_*) atomically inside PostgreSQL
    if (sessionId.startsWith('man_')) {
      const graphqlUrl = (
        process.env.HASURA_GRAPHQL_URL ||
        process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
        ''
      ).trim();
      const adminSecret = (process.env.HASURA_ADMIN_SECRET || '').trim();
      if (!graphqlUrl || !adminSecret) {
        return NextResponse.json({ error: 'Database configuration missing' }, { status: 500 });
      }
      const sqlUrl = graphqlUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');

      const findRes = await hasuraPost(
        graphqlUrl,
        {
          query: `
            query FindManualOrder($orderId: String!) {
              Voice_Studio_payments(where: { transaction_id: { _eq: $orderId } }, limit: 1) {
                id user_id plan_id amount status payment_method paymob_transaction_id
              }
            }
          `,
          variables: { orderId: sessionId },
        },
        { 'x-hasura-admin-secret': adminSecret },
        { requestTimeoutMs: 8000 }
      );
      const existing = JSON.parse(findRes.text)?.data?.Voice_Studio_payments?.[0];
      if (!existing) {
        return NextResponse.json({ error: 'Manual payment order not found' }, { status: 404 });
      }
      if (existing.status === 'paid' || existing.status === 'successful') {
        return NextResponse.json({ error: 'Order already approved and credited' }, { status: 409 });
      }

      const paymentIdSql = sqlUuid(existing.id, 'payment');
      const planIdSql = sqlUuid(existing.plan_id, 'plan');

      if (action === 'reject') {
        const rejectSql = `
          BEGIN;
          UPDATE "Voice_Studio".payments
          SET status = 'rejected',
              payment_method = left(COALESCE(payment_method, '') || ' | rejected:' || ${sqlText(adminNote)}, 250)
          WHERE id = ${paymentIdSql}
            AND status = 'pending_review';
          COMMIT;
        `;
        await hasuraPost(
          sqlUrl,
          { type: 'run_sql', args: { source: 'default', read_only: false, sql: rejectSql } },
          { 'x-hasura-admin-secret': adminSecret },
          { requestTimeoutMs: 8000 }
        );
      } else {
        const now = new Date();
        const periodStr = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
        const creditsMatch = /\(studio_credits:(credits:\d+)\)/i.exec(existing.payment_method || '');
        const isCredits = Boolean(creditsMatch);
        let atomicApproveSql: string;

        if (isCredits) {
          const creditsToGrant = Math.max(
            1,
            parseCreditsFromItemId(creditsMatch?.[1] || '') ||
              Math.round(Number(existing.amount || 0) / 0.15)
          );
          atomicApproveSql = `
            BEGIN;
            WITH transitioned AS (
              UPDATE "Voice_Studio".payments
              SET status = 'paid',
                  payment_method = left(COALESCE(payment_method, '') || ' | approved_by:' || ${sqlText(reviewedBy)}, 250)
              WHERE id = ${paymentIdSql}
                AND status = 'pending_review'
              RETURNING id, user_id
            ),
            wallet_upsert AS (
              INSERT INTO "Voice_Studio".credit_wallets (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
              SELECT user_id, '${periodStr}'::date, 'free', ${creditsToGrant}, 0, 0
              FROM transitioned
              ON CONFLICT (user_id, period) DO UPDATE
              SET monthly_credits = "Voice_Studio".credit_wallets.monthly_credits + ${creditsToGrant},
                  updated_at = NOW()
              RETURNING id
            )
            INSERT INTO "Voice_Studio".credit_ledger (user_id, credits, entry_type, operation, reference_id, metadata)
            SELECT
              t.user_id,
              ${creditsToGrant},
              'grant',
              'manual_payment_approval',
              t.id,
              jsonb_build_object(
                'orderId', ${sqlText(sessionId)},
                'reviewedBy', ${sqlText(reviewedBy)},
                'adminNote', ${sqlText(adminNote)},
                'credits', ${creditsToGrant}
              )
            FROM transitioned t
            WHERE NOT EXISTS (
              SELECT 1 FROM "Voice_Studio".credit_ledger l
              WHERE l.reference_id = t.id AND l.operation = 'manual_payment_approval'
            );
            COMMIT;
          `;
        } else {
          const resolvedPlan = resolvePlanFromMeta(existing.payment_method || '', existing.plan_id);
          const startDate = now.toISOString().split('T')[0];
          const endDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
          const safeCredits = Math.max(0, Math.round(Number(resolvedPlan.monthlyCredits) || 0));

          atomicApproveSql = `
            BEGIN;
            WITH transitioned AS (
              UPDATE "Voice_Studio".payments
              SET status = 'paid',
                  payment_method = left(COALESCE(payment_method, '') || ' | approved_by:' || ${sqlText(reviewedBy)}, 250)
              WHERE id = ${paymentIdSql}
                AND status = 'pending_review'
              RETURNING id, user_id
            ),
            sub_upsert AS (
              INSERT INTO "Voice_Studio".subscriptions (user_id, plan_id, start_date, end_date, remaining_chars, active, auto_renew)
              SELECT user_id, ${planIdSql}, '${startDate}'::date, '${endDate}'::date, 999999, true, false
              FROM transitioned
              ON CONFLICT (user_id) DO UPDATE
              SET plan_id = EXCLUDED.plan_id,
                  start_date = EXCLUDED.start_date,
                  end_date = EXCLUDED.end_date,
                  active = true
              RETURNING id
            ),
            wallet_upsert AS (
              INSERT INTO "Voice_Studio".credit_wallets (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
              SELECT user_id, '${periodStr}'::date, ${sqlText(resolvedPlan.name)}, ${safeCredits}, 0, 0
              FROM transitioned
              ON CONFLICT (user_id, period) DO UPDATE
              SET plan = EXCLUDED.plan,
                  monthly_credits = EXCLUDED.monthly_credits,
                  updated_at = NOW()
              RETURNING id
            )
            INSERT INTO "Voice_Studio".credit_ledger (user_id, credits, entry_type, operation, reference_id, metadata)
            SELECT
              t.user_id,
              ${safeCredits},
              'grant',
              'manual_payment_approval',
              t.id,
              jsonb_build_object(
                'orderId', ${sqlText(sessionId)},
                'reviewedBy', ${sqlText(reviewedBy)},
                'adminNote', ${sqlText(adminNote)},
                'plan', ${sqlText(resolvedPlan.name)}
              )
            FROM transitioned t
            WHERE NOT EXISTS (
              SELECT 1 FROM "Voice_Studio".credit_ledger l
              WHERE l.reference_id = t.id AND l.operation = 'manual_payment_approval'
            );
            COMMIT;
          `;
        }

        const txRes = await hasuraPost(
          sqlUrl,
          { type: 'run_sql', args: { source: 'default', read_only: false, sql: atomicApproveSql } },
          { 'x-hasura-admin-secret': adminSecret },
          { requestTimeoutMs: 12_000 }
        );
        if (!txRes.ok) {
          return NextResponse.json({ error: 'Atomic approval failed' }, { status: 500 });
        }
      }

      emitSiemEvent({
        event_id: `manual-review-${sessionId}-${action}`,
        event_type: 'admin_payment_review',
        username: reviewedBy,
        outcome: 'success',
        service: 'muejam-studio-pay',
        http_status: 200,
        http_method: 'POST',
        path: `/api/admin/payments/${sessionId}/review`,
        source_ip: getClientIpFromRequest(req),
        details: { orderId: sessionId, action, adminNote },
      });

      return NextResponse.json({
        ok: true,
        orderId: sessionId,
        status: action === 'approve' ? 'paid' : 'rejected',
        reviewedBy,
      });
    }

    // Forward central Muejam Pay session reviews to the gateway admin API
    const endpoint = `${getCentralPayOrigin()}/api/v1/admin/transactions/${encodeURIComponent(sessionId)}/review`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-muejam-api-key': getPayAdminApiKey(),
      },
      body: JSON.stringify({
        action,
        adminNote,
        reviewedBy,
      }),
    });

    const data = await res.json().catch(() => ({ error: 'Invalid response from Muejam Pay' }));
    emitSiemEvent({
      event_id: `central-review-${sessionId}-${action}`,
      event_type: 'admin_payment_review',
      username: reviewedBy,
      outcome: res.ok ? 'success' : 'failed',
      service: 'muejam-studio-pay',
      http_status: res.status,
      http_method: 'POST',
      path: `/api/admin/payments/${sessionId}/review`,
      source_ip: getClientIpFromRequest(req),
      details: { sessionId, action, adminNote },
    });
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    console.error('[Admin Payment Review] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to review transaction' },
      { status: 500 }
    );
  }
}
