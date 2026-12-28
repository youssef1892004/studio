import { NextResponse } from 'next/server';
import { hasuraPost } from '@/server/hasura-http';
import {
  parseCreditsFromItemId,
  PLAN_UUID_MAP,
  sendPaymentReceiptEmail,
  verifyCentralPayWebhookSignature,
} from '@/server/payments/central-pay';
import { CREDIT_PLANS, getPlanCreditsConfig } from '@/server/credits/credits.config';
import { emitSiemEvent, getClientIpFromRequest } from '@/lib/siem';

export const runtime = 'nodejs';

interface CentralWebhookBody {
  orderId: string;
  sessionId?: string;
  product?: 'studio_plan' | 'studio_credits' | string;
  itemId?: string;
  userId?: string;
  amountEgp?: number;
  status: string;
  provider?: string;
  transactionId?: string;
  sig: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sqlText(val: string): string {
  const b64 = Buffer.from(String(val ?? ''), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlUuid(val: string, label: string): string {
  const clean = String(val || '').trim();
  if (!UUID_RE.test(clean)) {
    throw new Error(`Invalid ${label} UUID`);
  }
  return `'${clean}'::uuid`;
}

const CHECK_PAYMENT_QUERY = `
  query CheckCentralPayment($orderId: String!) {
    Voice_Studio_payments(where: { transaction_id: { _eq: $orderId } }, limit: 1) {
      id
      user_id
      plan_id
      amount
      currency
      status
      payment_method
    }
  }
`;

function resolvePlanFromIds(itemId?: string, dbPlanId?: string) {
  if (itemId && CREDIT_PLANS[itemId.toLowerCase()]) {
    return CREDIT_PLANS[itemId.toLowerCase()];
  }
  const reverseKey = Object.entries(PLAN_UUID_MAP).find(([, uuid]) => uuid === dbPlanId)?.[0];
  return getPlanCreditsConfig(reverseKey || itemId);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as CentralWebhookBody;
    const orderId = String(body.orderId || '').trim();
    const status = String(body.status || '').trim().toLowerCase();
    const sessionId = body.sessionId ? String(body.sessionId).trim() : undefined;
    const product = body.product ? String(body.product).trim() : undefined;
    const itemId = body.itemId ? String(body.itemId).trim() : undefined;
    const amountEgp = body.amountEgp;
    const providerLabel = String(body.provider || 'Muejam Pay').trim().slice(0, 120);
    const transactionId = body.transactionId ? String(body.transactionId).trim() : '';
    const sig = String(body.sig || '').trim();

    if (!orderId || !status || !sig) {
      return NextResponse.json({ error: 'Missing required webhook fields' }, { status: 400 });
    }

    if (!['paid', 'failed', 'cancelled', 'expired'].includes(status)) {
      return NextResponse.json({ error: 'Unsupported payment status' }, { status: 400 });
    }

    const isValidSig = verifyCentralPayWebhookSignature({
      orderId,
      status,
      transactionId,
      sig,
    });

    if (!isValidSig) {
      console.error('[Central Webhook] Invalid HMAC signature for order:', orderId);
      emitSiemEvent({
        event_type: 'http_request',
        outcome: 'denied',
        service: 'muejam-studio-pay',
        http_status: 403,
        http_method: 'POST',
        path: '/api/payments/central/webhook',
        source_ip: getClientIpFromRequest(req),
        details: { signature_verified: false, order_id: orderId },
      });
      return NextResponse.json({ error: 'Invalid signature' }, { status: 403 });
    }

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

    // 1. Lookup authoritative stored order (reject unknown orders with HTTP 404)
    const checkRes = await hasuraPost(
      graphqlUrl,
      { query: CHECK_PAYMENT_QUERY, variables: { orderId } },
      { 'x-hasura-admin-secret': adminSecret },
      { requestTimeoutMs: 8000 }
    );
    if (!checkRes.ok) {
      return NextResponse.json({ error: 'Failed to query payment order' }, { status: 500 });
    }
    const checkJson = JSON.parse(checkRes.text);
    const existing = checkJson.data?.Voice_Studio_payments?.[0];

    if (!existing) {
      emitSiemEvent({
        event_type: 'http_request',
        outcome: 'denied',
        service: 'muejam-studio-pay',
        http_status: 404,
        http_method: 'POST',
        path: '/api/payments/central/webhook',
        source_ip: getClientIpFromRequest(req),
        details: { order_id: orderId, reason: 'order_not_found' },
      });
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 2. Idempotent short-circuit for already-paid orders
    if (existing.status === 'paid' || existing.status === 'successful') {
      return NextResponse.json({ ok: true, idempotent: true, message: 'Already processed' }, { status: 200 });
    }

    // 3. Validate amount if provided by gateway payload
    if (
      amountEgp !== undefined &&
      Number.isFinite(Number(amountEgp)) &&
      Math.abs(Number(amountEgp) - Number(existing.amount)) > 0.5
    ) {
      console.error('[Central Webhook] Amount mismatch:', {
        orderId,
        expected: existing.amount,
        received: amountEgp,
      });
      return NextResponse.json({ error: 'Amount mismatch' }, { status: 400 });
    }

    const gatewayTxId = (transactionId || sessionId || orderId).slice(0, 180);
    const paymentIdSql = sqlUuid(existing.id, 'payment');
    const userIdSql = sqlUuid(existing.user_id, 'user');
    const planIdSql = sqlUuid(existing.plan_id, 'plan');

    // 4. Handle non-paid terminal states atomically (never grant credits)
    if (status !== 'paid') {
      const failSql = `
        BEGIN;
        UPDATE "Voice_Studio".payments
        SET status = ${sqlText(status)},
            paymob_transaction_id = ${sqlText(gatewayTxId)},
            payment_method = ${sqlText(providerLabel)}
        WHERE id = ${paymentIdSql}
          AND status NOT IN ('paid', 'successful');
        COMMIT;
      `;
      await hasuraPost(
        sqlUrl,
        { type: 'run_sql', args: { source: 'default', read_only: false, sql: failSql } },
        { 'x-hasura-admin-secret': adminSecret },
        { requestTimeoutMs: 8000 }
      );

      emitSiemEvent({
        event_id: `central-pay-${orderId}-${status}`,
        event_type: 'http_request',
        username: existing.user_id,
        outcome: 'failed',
        service: 'muejam-studio-pay',
        http_status: 200,
        http_method: 'POST',
        path: '/api/payments/central/webhook',
        source_ip: getClientIpFromRequest(req),
        details: { signature_verified: true, order_id: orderId, provider: providerLabel, status },
      });

      return NextResponse.json({ ok: true, status }, { status: 200 });
    }

    // 5. TRUE ATOMIC TRANSACTION for paid orders (payment + wallet/subscription + unique ledger entry)
    const now = new Date();
    const periodStr = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
    const creditsFromItem = parseCreditsFromItemId(itemId || '');
    const isCreditsTopup =
      product === 'studio_credits' ||
      String(existing.payment_method || '').includes('studio_credits') ||
      creditsFromItem !== null;

    let receiptTitle = 'باقة استوديو معجم';
    let atomicSql: string;

    if (isCreditsTopup) {
      const fallbackCredits = Math.max(10, Math.round(Number(existing.amount || 0) / 0.15));
      const creditsToGrant = Math.max(1, Math.round(creditsFromItem || fallbackCredits));
      receiptTitle = `شحن ${creditsToGrant.toLocaleString('en-US')} رصيد إضافي`;

      atomicSql = `
        BEGIN;
        WITH transitioned AS (
          UPDATE "Voice_Studio".payments
          SET status = 'paid',
              paymob_transaction_id = ${sqlText(gatewayTxId)},
              payment_method = ${sqlText(providerLabel)}
          WHERE id = ${paymentIdSql}
            AND status NOT IN ('paid', 'successful')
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
          'credit_topup',
          t.id,
          jsonb_build_object(
            'product', 'studio_credits',
            'credits', ${creditsToGrant},
            'orderId', ${sqlText(orderId)},
            'transactionId', ${sqlText(gatewayTxId)},
            'provider', ${sqlText(providerLabel)}
          )
        FROM transitioned t
        WHERE NOT EXISTS (
          SELECT 1 FROM "Voice_Studio".credit_ledger l
          WHERE l.reference_id = t.id AND l.operation = 'credit_topup'
        );
        COMMIT;
      `;
    } else {
      const resolvedPlan = resolvePlanFromIds(itemId, existing.plan_id);
      receiptTitle = resolvedPlan.displayName;
      const startDate = now.toISOString().split('T')[0];
      const endDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const safeMonthlyCredits = Math.max(0, Math.round(Number(resolvedPlan.monthlyCredits) || 0));

      atomicSql = `
        BEGIN;
        WITH transitioned AS (
          UPDATE "Voice_Studio".payments
          SET status = 'paid',
              paymob_transaction_id = ${sqlText(gatewayTxId)},
              payment_method = ${sqlText(providerLabel)}
          WHERE id = ${paymentIdSql}
            AND status NOT IN ('paid', 'successful')
          RETURNING id, user_id, plan_id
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
          SELECT user_id, '${periodStr}'::date, ${sqlText(resolvedPlan.name)}, ${safeMonthlyCredits}, 0, 0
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
          ${safeMonthlyCredits},
          'grant',
          'subscription_payment',
          t.id,
          jsonb_build_object(
            'plan', ${sqlText(resolvedPlan.name)},
            'monthlyCredits', ${safeMonthlyCredits},
            'orderId', ${sqlText(orderId)},
            'transactionId', ${sqlText(gatewayTxId)},
            'provider', ${sqlText(providerLabel)}
          )
        FROM transitioned t
        WHERE NOT EXISTS (
          SELECT 1 FROM "Voice_Studio".credit_ledger l
          WHERE l.reference_id = t.id AND l.operation = 'subscription_payment'
        );
        COMMIT;
      `;
    }

    const txRes = await hasuraPost(
      sqlUrl,
      { type: 'run_sql', args: { source: 'default', read_only: false, sql: atomicSql } },
      { 'x-hasura-admin-secret': adminSecret },
      { requestTimeoutMs: 12_000 }
    );

    if (!txRes.ok) {
      console.error('[Central Webhook] Atomic DB transaction failed:', txRes.text.slice(0, 300));
      return NextResponse.json({ error: 'Atomic payment settlement failed' }, { status: 500 });
    }

    emitSiemEvent({
      event_id: `central-pay-${orderId}-paid`,
      event_type: 'http_request',
      username: existing.user_id,
      outcome: 'success',
      service: 'muejam-studio-pay',
      http_status: 200,
      http_method: 'POST',
      path: '/api/payments/central/webhook',
      source_ip: getClientIpFromRequest(req),
      details: {
        signature_verified: true,
        order_id: orderId,
        provider: providerLabel,
        status: 'paid',
        amount_egp: Number(existing.amount || 0),
        user_id: userIdSql,
      },
    });

    sendPaymentReceiptEmail({
      userId: existing.user_id,
      orderId,
      transactionId: gatewayTxId,
      itemTitle: receiptTitle,
      amountEgp: Number(existing.amount || 0),
      provider: providerLabel,
    }).catch((err) => {
      console.error('[Central Webhook] Receipt email error:', err);
    });

    return NextResponse.json({ ok: true, status: 'paid', orderId }, { status: 200 });
  } catch (error) {
    console.error('[Central Webhook] Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
