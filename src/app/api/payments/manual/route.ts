import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { uploadToS3, isS3StorageConfigured } from '@/lib/s3-server';
import { getManualPaymentConfig } from '@/lib/payments/shared-wallet';
import {
  CREDITS_FALLBACK_PLAN_UUID,
  resolveCreditsPurchase,
  resolvePlanPurchase,
} from '@/server/payments/central-pay';
import { emitSiemEvent, getClientIpFromRequest } from '@/lib/siem';

export const runtime = 'nodejs';

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const EGYPT_PHONE_RE = /^01[0125]\d{8}$/;

const CHECK_DUPLICATE_REF = `
  query CheckDuplicateManualRef($senderRef: String!) {
    Voice_Studio_payments(
      where: {
        paymob_transaction_id: { _eq: $senderRef }
        status: { _in: ["pending_review", "paid", "successful"] }
      }
      limit: 1
    ) {
      id
      status
      transaction_id
    }
  }
`;

const INSERT_MANUAL_PAYMENT = `
  mutation CreateManualStudioPayment(
    $userId: uuid!
    $amount: float8!
    $orderId: String!
    $planId: uuid!
    $paymentMethod: String!
    $senderRef: String!
    $createdAt: timestamptz!
  ) {
    insert_Voice_Studio_payments_one(
      object: {
        user_id: $userId
        amount: $amount
        transaction_id: $orderId
        paymob_transaction_id: $senderRef
        plan_id: $planId
        status: "pending_review"
        currency: "EGP"
        payment_method: $paymentMethod
        created_at: $createdAt
      }
    ) {
      id
      transaction_id
      status
      amount
      currency
      payment_method
      created_at
    }
  }
`;

export async function POST(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const contentType = req.headers.get('content-type') || '';
    let method = '';
    let product: 'studio_plan' | 'studio_credits' = 'studio_plan';
    let planId = '';
    let cycle: 'monthly' | 'yearly' = 'monthly';
    let creditsAmount = 0;
    let senderReference = '';
    let senderWalletNumber = '';
    let receiptFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      method = String(form.get('method') || '').trim().toLowerCase();
      product = form.get('product') === 'studio_credits' ? 'studio_credits' : 'studio_plan';
      planId = String(form.get('plan_id') || '').trim();
      cycle = form.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
      creditsAmount = Number(form.get('credits_amount') || 0);
      senderReference = String(form.get('senderReference') || '').trim();
      senderWalletNumber = String(form.get('senderWalletNumber') || '').replace(/\s+/g, '').trim();
      const maybeFile = form.get('receipt');
      if (maybeFile && typeof maybeFile !== 'string') {
        receiptFile = maybeFile as File;
      }
    } else {
      const body = await req.json().catch(() => ({}));
      method = String(body.method || '').trim().toLowerCase();
      product = body.product === 'studio_credits' ? 'studio_credits' : 'studio_plan';
      planId = String(body.plan_id || '').trim();
      cycle = body.cycle === 'yearly' ? 'yearly' : 'monthly';
      creditsAmount = Number(body.credits_amount ?? body.credits ?? 0);
      senderReference = String(body.senderReference || '').trim();
      senderWalletNumber = String(body.senderWalletNumber || '').replace(/\s+/g, '').trim();
    }

    if (method !== 'instapay' && method !== 'vodafone_cash') {
      return NextResponse.json(
        { error: 'Payment method must be "instapay" or "vodafone_cash".' },
        { status: 400 }
      );
    }

    if (senderReference.length < 3 || senderReference.length > 150) {
      return NextResponse.json(
        { error: 'Please provide a valid transfer transaction reference (3–150 characters).' },
        { status: 400 }
      );
    }

    if (method === 'vodafone_cash' && senderWalletNumber && !EGYPT_PHONE_RE.test(senderWalletNumber)) {
      return NextResponse.json(
        { error: 'Sender Vodafone Cash number must be a valid 11-digit Egyptian mobile number (01X...).' },
        { status: 400 }
      );
    }

    // Resolve authoritative server-side price (never trust browser amount)
    let amountEgp = 0;
    let dbPlanId = CREDITS_FALLBACK_PLAN_UUID;
    let itemTitle = '';
    let itemTag = '';

    if (product === 'studio_credits') {
      const resolved = resolveCreditsPurchase(creditsAmount);
      if (!resolved) {
        return NextResponse.json({ error: 'Invalid credits package.' }, { status: 400 });
      }
      amountEgp = resolved.amountEgp;
      itemTitle = resolved.title;
      itemTag = resolved.itemId;
    } else {
      const resolved = resolvePlanPurchase(planId, cycle);
      if (!resolved || resolved.amountEgp <= 0) {
        return NextResponse.json({ error: 'Invalid paid plan.' }, { status: 400 });
      }
      amountEgp = resolved.amountEgp;
      dbPlanId = resolved.dbPlanId;
      itemTitle = resolved.title;
      itemTag = resolved.planId;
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

    // Duplicate transaction reference protection
    const dupRes = await fetch(graphqlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        query: CHECK_DUPLICATE_REF,
        variables: { senderRef: senderReference },
      }),
    });
    const dupJson = await dupRes.json().catch(() => ({}));
    const existingDup = dupJson?.data?.Voice_Studio_payments?.[0];
    if (existingDup) {
      return NextResponse.json(
        {
          error: 'Duplicate transfer reference: this transaction ID was already submitted.',
          existingOrderId: existingDup.transaction_id,
          existingStatus: existingDup.status,
        },
        { status: 409 }
      );
    }

    // Upload receipt image to Wasabi S3 (never store binaries in PostgreSQL)
    let receiptUrl: string | null = null;
    if (receiptFile && receiptFile.size > 0) {
      if (receiptFile.size > MAX_RECEIPT_BYTES) {
        return NextResponse.json({ error: 'Receipt image must be under 5 MB.' }, { status: 400 });
      }
      if (!ALLOWED_MIME.has(receiptFile.type.toLowerCase())) {
        return NextResponse.json(
          { error: 'Receipt must be a JPEG, PNG, or WebP image.' },
          { status: 400 }
        );
      }
      if (!isS3StorageConfigured()) {
        return NextResponse.json(
          { error: 'Receipt storage (Wasabi S3) is not configured.' },
          { status: 503 }
        );
      }
      const ext = receiptFile.type.includes('png')
        ? 'png'
        : receiptFile.type.includes('webp')
          ? 'webp'
          : 'jpg';
      const buf = Buffer.from(await receiptFile.arrayBuffer());
      receiptUrl = await uploadToS3(buf, receiptFile.type, `receipts/${userId}`, ext);
    }

    const orderId = `man_${crypto.randomUUID().replace(/-/g, '')}`;
    const manualMeta = [
      method === 'instapay' ? 'InstaPay' : 'Vodafone Cash',
      `(${product}:${itemTag})`,
      senderWalletNumber ? `from:${senderWalletNumber}` : '',
      receiptUrl ? `receipt:${receiptUrl}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const hasuraRes = await fetch(graphqlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        query: INSERT_MANUAL_PAYMENT,
        variables: {
          userId,
          amount: amountEgp,
          orderId,
          planId: dbPlanId,
          paymentMethod: manualMeta.slice(0, 240),
          senderRef: senderReference,
          createdAt: new Date().toISOString(),
        },
      }),
    });

    const json = await hasuraRes.json();
    if (json.errors) {
      console.error('[POST /api/payments/manual] Hasura error:', json.errors);
      return NextResponse.json({ error: 'Could not save manual payment request.' }, { status: 500 });
    }

    const cfg = getManualPaymentConfig();
    emitSiemEvent({
      event_id: `manual-pay-${orderId}`,
      event_type: 'manual_payment_submitted',
      username: userId,
      outcome: 'success',
      service: 'muejam-studio-pay',
      http_status: 201,
      http_method: 'POST',
      path: '/api/payments/manual',
      source_ip: getClientIpFromRequest(req),
      details: { orderId, method, product, itemTag, amountEgp, hasReceipt: Boolean(receiptUrl) },
    });

    return NextResponse.json(
      {
        ok: true,
        orderId,
        status: 'pending_review',
        amountEgp,
        currency: 'EGP',
        itemTitle,
        method,
        receiptUrl,
        destinationNumber: method === 'instapay' ? cfg.instapayHandle : cfg.vodafoneCashNumber,
        supportWhatsapp: cfg.supportWhatsapp,
        payment: json.data?.insert_Voice_Studio_payments_one || null,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error('[POST /api/payments/manual] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to submit manual payment' },
      { status: 500 }
    );
  }
}
