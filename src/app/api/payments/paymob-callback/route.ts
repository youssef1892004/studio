// src/app/api/payments/paymob-callback/route.ts
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getPostHogClient } from '@/lib/posthog-server';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { obj } = body;

    // الخطوة 1: استخراج HMAC من الرابط
    const url = new URL(req.url);
    const hmacFromPaymob = url.searchParams.get('hmac');
    if (!hmacFromPaymob) {
        console.warn('Callback received without HMAC parameter.');
        return NextResponse.json({ message: 'HMAC not found' }, { status: 400 });
    }
    
    // الخطوة 2: تجميع البيانات للتحقق من التوقيع
    const concatenatedString = `${obj.amount_cents}${obj.created_at}${obj.currency}${obj.error_occured}${obj.has_parent_transaction}${obj.id}${obj.integration_id}${obj.is_3d_secure}${obj.is_auth}${obj.is_capture}${obj.is_refunded}${obj.is_standalone_payment}${obj.is_voided}${obj.order.id}${obj.owner}${obj.pending}${obj.source_data.pan}${obj.source_data.sub_type}${obj.source_data.type}${obj.success}`;
    console.log("Concatenated string for HMAC:", concatenatedString);

    // الخطوة 3: تشفير البيانات
    const calculatedHmac = crypto
      .createHmac('sha512', process.env.PAYMOB_HMAC_SECRET!)
      .update(concatenatedString)
      .digest('hex');

    // الخطوة 4: مقارنة التوقيعين بطريقة آمنة ضد هجمات التوقيت (Timing Attack Safe)
    const calcBuf = Buffer.from(calculatedHmac, 'hex');
    let receivedBuf: Buffer;
    try {
      receivedBuf = Buffer.from(hmacFromPaymob, 'hex');
    } catch {
      receivedBuf = Buffer.alloc(0);
    }

    const lengthsMatch = calcBuf.length === receivedBuf.length && calcBuf.length > 0;
    const compareBuf = lengthsMatch ? receivedBuf : calcBuf;
    const isHmacValid = crypto.timingSafeEqual(calcBuf, compareBuf) && lengthsMatch;

    if (!isHmacValid) {
      console.error('HMAC verification failed! The request might be tampered with.');
      return NextResponse.json({ message: 'HMAC verification failed' }, { status: 401 });
    }

    // Step 4: Verification success - Check Idempotency First
    const orderId = obj.order.id; // paymob_order_id
    const transactionId = obj.id; // paymob_transaction_id
    const isSuccess = obj.success;
    const newStatus = isSuccess ? "successful" : "failed";

    // Check existing payment status to guarantee idempotency
    const CHECK_EXISTING_PAYMENT = `
      query CheckPayment($orderId: String!) {
        Voice_Studio_payments(where: { transaction_id: { _eq: $orderId } }, limit: 1) {
          id
          user_id
          plan_id
          status
        }
      }
    `;

    const checkRes = await fetch(process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
      },
      body: JSON.stringify({
        query: CHECK_EXISTING_PAYMENT,
        variables: { orderId: orderId.toString() }
      }),
    });
    const checkResult = await checkRes.json();
    const existingPayment = checkResult.data?.Voice_Studio_payments?.[0];

    if (existingPayment && existingPayment.status === 'successful') {
      console.log(`[Paymob Callback] Payment ${orderId} already marked successful. Skipping duplicate processing.`);
      return NextResponse.json({ message: 'Callback received - Payment already processed' }, { status: 200 });
    }

    // 1. Update status in "payments" table
    const UPDATE_PAYMENT = `
      mutation UpdatePayment($orderId: String!, $status: String!, $transactionId: String!) {
        update_Voice_Studio_payments(
          where: { transaction_id: { _eq: $orderId } },
          _set: { 
            status: $status, 
            paymob_transaction_id: $transactionId 
          }
        ) {
          returning {
            id
            user_id
            plan_id
          }
        }
      }
    `;

    const hasuraResponse = await fetch(process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL!, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
        },
        body: JSON.stringify({
            query: UPDATE_PAYMENT,
            variables: {
                orderId: orderId.toString(),
                status: newStatus,
                transactionId: transactionId.toString(),
            },
        }),
    });
    const hasuraResult = await hasuraResponse.json();

    if (hasuraResult.errors) {
        console.error("Failed to update payment in Hasura:", hasuraResult.errors);
    }

    // 2. Activate Subscription and Grant Credits if payment succeeded
    if (isSuccess && (hasuraResult.data?.update_Voice_Studio_payments?.returning[0] || existingPayment)) {
        const payment = hasuraResult.data?.update_Voice_Studio_payments?.returning[0] || existingPayment;
        const paidUserId = payment.user_id;
        const paidPlanId = payment.plan_id;

        // Resolve plan details & monthly credits
        const planUuidMap: Record<string, { planName: string, credits: number }> = {
          'dead6c08-8596-4be0-a0e0-674e88d0687a': { planName: 'free', credits: 100 },
          'e1b2c3d4-5678-90ab-cdef-111111111111': { planName: 'starter', credits: 1000 },
          'd9a1565c-adce-4384-8122-bf0e2c7ad6be': { planName: 'creator', credits: 2500 },
          'a9b3ad82-7c63-4648-b8b1-2e19aa0a5140': { planName: 'pro', credits: 6000 },
          '67a23eef-cd91-4f51-b35e-74d5232c81cc': { planName: 'business', credits: 20000 },
        };
        const resolvedPlan = planUuidMap[paidPlanId] || { planName: 'starter', credits: 1000 };

        const startDate = new Date().toISOString().split('T')[0];
        const endDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        // Activate Hasura subscription object (legacy compatibility)
        const ACTIVATE_SUBSCRIPTION = `
          mutation ActivateSubscription($userId: uuid!, $planId: uuid!, $startDate: date!, $endDate: date!) {
            insert_Voice_Studio_subscriptions(
              objects: {
                user_id: $userId,
                plan_id: $planId,
                start_date: $startDate,
                end_date: $endDate,
                remaining_chars: 999999,
                active: true,
                auto_renew: false
              },
              on_conflict: {
                constraint: Voice_Studio_subscriptions_user_id_key,
                update_columns: [plan_id, start_date, end_date, active]
              }
            ) {
              returning { id }
            }
          }
        `;
        await fetch(process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL!, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
            },
            body: JSON.stringify({
                query: ACTIVATE_SUBSCRIPTION,
                variables: {
                    userId: paidUserId,
                    planId: paidPlanId,
                    startDate: startDate,
                    endDate: endDate,
                },
            }),
        });

        // Grant Unified Credits in credit_wallets and credit_ledger
        const now = new Date();
        const periodStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

        const GRANT_CREDITS_MUTATION = `
          mutation GrantSubscriptionCredits($userId: uuid!, $period: date!, $plan: String!, $monthlyCredits: Int!, $paymentId: uuid!) {
            insert_Voice_Studio_credit_wallets_one(
              object: {
                user_id: $userId,
                period: $period,
                plan: $plan,
                monthly_credits: $monthlyCredits,
                used_credits: 0,
                reserved_credits: 0
              },
              on_conflict: {
                constraint: credit_wallets_user_id_period_key,
                update_columns: [plan, monthly_credits]
              }
            ) {
              id
            }

            insert_Voice_Studio_credit_ledger_one(
              object: {
                user_id: $userId,
                credits: $monthlyCredits,
                entry_type: "grant",
                operation: "subscription_payment",
                reference_id: $paymentId,
                metadata: { plan: $plan, monthlyCredits: $monthlyCredits }
              }
            ) {
              id
            }
          }
        `;

        const grantRes = await fetch(process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL!, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
          },
          body: JSON.stringify({
            query: GRANT_CREDITS_MUTATION,
            variables: {
              userId: paidUserId,
              period: periodStr,
              plan: resolvedPlan.planName,
              monthlyCredits: resolvedPlan.credits,
              paymentId: payment.id,
            }
          })
        });
        const grantResult = await grantRes.json();
        if (grantResult.errors) {
          console.error('[Paymob Callback] Credit grant mutation error:', grantResult.errors);
        } else {
          console.log(`[Paymob Callback] Successfully granted ${resolvedPlan.credits} credits to user ${paidUserId} for plan ${resolvedPlan.planName}`);
        }
    }

    // Track payment outcome in PostHog (server-side)
    const posthog = getPostHogClient();
    if (isSuccess && hasuraResult.data?.update_Voice_Studio_payments?.returning[0]) {
        const payment = hasuraResult.data.update_Voice_Studio_payments.returning[0];
        posthog.capture({
            distinctId: payment.user_id,
            event: 'payment_completed',
            properties: {
                order_id: orderId,
                transaction_id: transactionId,
                plan_id: payment.plan_id,
            },
        });
    } else if (!isSuccess) {
        posthog.capture({
            distinctId: orderId.toString(),
            event: 'payment_failed',
            properties: {
                order_id: orderId,
                transaction_id: transactionId,
            },
        });
    }

    // الخطوة 5: إرسال استجابة 200 OK لإعلام Paymob
    return NextResponse.json({ message: 'Callback received and processed' }, { status: 200 });

  } catch (error) {
    console.error('Callback processing error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}