import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  buildCentralPayRedirectUrl,
  CentralPayProduct,
  CREDITS_FALLBACK_PLAN_UUID,
  resolveCreditsPurchase,
  resolvePlanPurchase,
  signCentralPayInit,
} from '@/server/payments/central-pay';

const INSERT_PENDING_PAYMENT = `
  mutation CreatePendingCentralPayment(
    $userId: uuid!
    $amount: float8!
    $orderId: String!
    $planId: uuid!
    $paymentMethod: String!
    $createdAt: timestamptz!
  ) {
    insert_Voice_Studio_payments_one(
      object: {
        user_id: $userId
        amount: $amount
        transaction_id: $orderId
        plan_id: $planId
        status: "pending"
        currency: "EGP"
        payment_method: $paymentMethod
        created_at: $createdAt
      }
    ) {
      id
      transaction_id
    }
  }
`;

export async function POST(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'User is not authenticated' }, { status: 401 });
    }

    const body = await req.json();
    const product: CentralPayProduct =
      body.product === 'studio_credits' ? 'studio_credits' : 'studio_plan';
    const locale = body.locale === 'en' ? 'en' : 'ar';

    let itemId: string;
    let title: string;
    let amountEgp: number;
    let dbPlanId: string;

    if (product === 'studio_credits') {
      const resolved = resolveCreditsPurchase(body.credits_amount ?? body.credits);
      if (!resolved) {
        return NextResponse.json({ error: 'Invalid credits amount' }, { status: 400 });
      }
      itemId = resolved.itemId;
      title = resolved.title;
      amountEgp = resolved.amountEgp;
      dbPlanId = CREDITS_FALLBACK_PLAN_UUID;
    } else {
      const planId = String(body.plan_id || '');
      const cycle = body.cycle === 'yearly' ? 'yearly' : 'monthly';
      const resolved = resolvePlanPurchase(planId, cycle);
      if (!resolved) {
        return NextResponse.json({ error: 'Invalid or unsupported plan' }, { status: 400 });
      }
      if (resolved.amountEgp <= 0) {
        return NextResponse.json(
          { error: 'Free plan does not require payment processing' },
          { status: 400 }
        );
      }
      itemId = resolved.planId;
      title = resolved.title;
      amountEgp = resolved.amountEgp;
      dbPlanId = resolved.dbPlanId;
    }

    const orderId = `stu_${crypto.randomUUID().replace(/-/g, '')}`;
    const graphqlUrl = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
    const adminSecret = process.env.HASURA_ADMIN_SECRET;
    if (!graphqlUrl || !adminSecret) {
      return NextResponse.json({ error: 'Database configuration missing' }, { status: 500 });
    }

    const hasuraRes = await fetch(graphqlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        query: INSERT_PENDING_PAYMENT,
        variables: {
          userId,
          amount: amountEgp,
          orderId,
          planId: dbPlanId,
          paymentMethod: `Muejam Pay (${product})`,
          createdAt: new Date().toISOString(),
        },
      }),
    });

    const hasuraJson = await hasuraRes.json();
    if (hasuraJson.errors) {
      console.error('[Central Pay Initiate] Failed to insert pending payment:', hasuraJson.errors);
      return NextResponse.json({ error: 'Could not create local payment order' }, { status: 500 });
    }

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') ||
      new URL(req.url).origin;
    const returnUrl = `${origin}/${locale}/payment-success?orderId=${encodeURIComponent(orderId)}`;
    const webhookUrl = `${origin}/api/payments/central/webhook`;

    const sig = signCentralPayInit({
      orderId,
      userId,
      itemId,
      amountEgp,
    });

    const redirectUrl = buildCentralPayRedirectUrl({
      product,
      orderId,
      userId,
      itemId,
      title,
      amountEgp,
      returnUrl,
      webhookUrl,
      sig,
    });

    return NextResponse.json({
      orderId,
      product,
      itemId,
      amountEgp,
      currency: 'EGP',
      redirectUrl,
    });
  } catch (error) {
    console.error('[Central Pay Initiate] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to initiate payment' },
      { status: 500 }
    );
  }
}
