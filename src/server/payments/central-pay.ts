import crypto from 'node:crypto';
import { PLANS } from '@/constants/plans';
import { transporter } from '@/lib/mailer';
import { hasuraPost } from '@/server/hasura-http';

export type CentralPayProduct = 'studio_plan' | 'studio_credits';

export const DEFAULT_CENTRAL_PAY_URL = 'https://pay.muejam.com/pay';
export const DEFAULT_SUPPORT_WHATSAPP = '01555222467';
export const REFUND_POLICY_AR =
  'المحتوى الرقمي والباقات والرصيد تُفعّل فورياً ولا تقبل الاسترجاع بعد إتمام الشراء.';
export const REFUND_POLICY_EN =
  'Digital content, plans, and credits are activated immediately and are non-refundable once purchased.';

export interface CreditTopupPack {
  id: string;
  credits: number;
  amountEgp: number;
  titleAr: string;
  titleEn: string;
}

export const CREDIT_TOPUP_PACKS: CreditTopupPack[] = [
  {
    id: 'credits_500',
    credits: 500,
    amountEgp: 75,
    titleAr: 'شحن 500 رصيد إضافي - استوديو معجم',
    titleEn: '500 Extra Credits - Muejam Studio',
  },
  {
    id: 'credits_1500',
    credits: 1500,
    amountEgp: 199,
    titleAr: 'شحن 1,500 رصيد إضافي - استوديو معجم',
    titleEn: '1,500 Extra Credits - Muejam Studio',
  },
  {
    id: 'credits_5000',
    credits: 5000,
    amountEgp: 499,
    titleAr: 'شحن 5,000 رصيد إضافي - استوديو معجم',
    titleEn: '5,000 Extra Credits - Muejam Studio',
  },
];

// Maps internal plan IDs to existing Voice_Studio.Plans UUIDs in Postgres.
// Note: starter/test map to the base paid plan UUID when no separate row exists in Voice_Studio.Plans.
export const PLAN_UUID_MAP: Record<string, string> = {
  free: 'dead6c08-8596-4be0-a0e0-674e88d0687a',
  test: 'd9a1565c-adce-4384-8122-bf0e2c7ad6be',
  starter: 'd9a1565c-adce-4384-8122-bf0e2c7ad6be',
  creator: 'd9a1565c-adce-4384-8122-bf0e2c7ad6be',
  pro: 'a9b3ad82-7c63-4648-b8b1-2e19aa0a5140',
  business: '67a23eef-cd91-4f51-b35e-74d5232c81cc',
};

export const CREDITS_FALLBACK_PLAN_UUID = 'dead6c08-8596-4be0-a0e0-674e88d0687a';

export function getCentralPayBaseUrl(): string {
  const raw = process.env.CENTRAL_PAY_URL || DEFAULT_CENTRAL_PAY_URL;
  return raw.replace(/\/+$/, '');
}

export function getCentralPayOrigin(): string {
  const url = new URL(getCentralPayBaseUrl());
  return url.origin;
}

export function getCentralPaySecret(): string {
  const secret = process.env.CENTRAL_PAY_SECRET;
  if (!secret) {
    throw new Error('CENTRAL_PAY_SECRET is not configured');
  }
  return secret;
}

export function getPayAdminApiKey(): string {
  const key = process.env.PAY_ADMIN_API_KEY;
  if (!key) {
    throw new Error('PAY_ADMIN_API_KEY is not configured');
  }
  return key;
}

export function getSupportWhatsapp(): string {
  return process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || DEFAULT_SUPPORT_WHATSAPP;
}

export function signCentralPayInit(params: {
  orderId: string;
  userId: string;
  itemId: string;
  amountEgp: number;
  secret?: string;
}): string {
  const secret = params.secret ?? getCentralPaySecret();
  const payload = `${params.orderId}|${params.userId}|${params.itemId}|${params.amountEgp}|EGP`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyCentralPayWebhookSignature(params: {
  orderId: string;
  status: string;
  transactionId?: string | null;
  sig: string;
  secret?: string;
}): boolean {
  const secret = params.secret ?? getCentralPaySecret();
  const payload = `${params.orderId}|${params.status}|${params.transactionId || ''}`;
  const expectedHex = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const receivedHex = String(params.sig || '').trim().toLowerCase();

  let expectedBuf: Buffer;
  let receivedBuf: Buffer;
  try {
    expectedBuf = Buffer.from(expectedHex, 'hex');
    receivedBuf = Buffer.from(receivedHex, 'hex');
  } catch {
    return false;
  }

  if (expectedBuf.length === 0 || expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function resolvePlanPurchase(planId: string, cycle: 'monthly' | 'yearly' = 'monthly') {
  const normalized = planId.trim().toLowerCase();
  const target = PLANS.find((p) => p.id === normalized);
  if (!target) return null;

  const isYearly = cycle === 'yearly';
  const amountEgp = isYearly ? target.priceYearly.egp : target.priceMonthly.egp;
  const dbPlanId = PLAN_UUID_MAP[target.id] || CREDITS_FALLBACK_PLAN_UUID;

  return {
    planId: target.id,
    dbPlanId,
    monthlyCredits: target.monthlyCredits,
    amountEgp,
    cycle,
    title: `Muejam Studio - ${target.id.toUpperCase()} (${isYearly ? 'Yearly' : 'Monthly'})`,
  };
}

export function resolveCreditsPurchase(creditsInput: number) {
  const credits = Math.round(Number(creditsInput));
  if (!Number.isFinite(credits) || credits <= 0) return null;

  const pack = CREDIT_TOPUP_PACKS.find((p) => p.credits === credits);
  if (pack) {
    return {
      credits: pack.credits,
      amountEgp: pack.amountEgp,
      itemId: `credits:${pack.credits}`,
      title: pack.titleAr,
    };
  }

  // Fallback rate: 0.15 EGP per credit (minimum 10 EGP) for custom credit amounts
  const amountEgp = Math.max(10, Math.round(credits * 0.15));
  return {
    credits,
    amountEgp,
    itemId: `credits:${credits}`,
    title: `شحن ${credits.toLocaleString()} رصيد - استوديو معجم`,
  };
}

export function parseCreditsFromItemId(itemId: string): number | null {
  const match = /^credits:(\d+)$/.exec(String(itemId || '').trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function buildCentralPayRedirectUrl(params: {
  product: CentralPayProduct;
  orderId: string;
  userId: string;
  itemId: string;
  title: string;
  amountEgp: number;
  returnUrl: string;
  webhookUrl: string;
  sig: string;
}): string {
  const url = new URL(getCentralPayBaseUrl());
  url.searchParams.set('product', params.product);
  url.searchParams.set('orderId', params.orderId);
  url.searchParams.set('userId', params.userId);
  url.searchParams.set('itemId', params.itemId);
  url.searchParams.set('title', params.title);
  url.searchParams.set('amount', String(params.amountEgp));
  url.searchParams.set('currency', 'EGP');
  url.searchParams.set('returnUrl', params.returnUrl);
  url.searchParams.set('webhookUrl', params.webhookUrl);
  url.searchParams.set('sig', params.sig);
  return url.toString();
}

export async function createCentralPaySessionServerSide(params: {
  product: CentralPayProduct;
  orderId: string;
  userId: string;
  itemId: string;
  title: string;
  amountEgp: number;
  returnUrl: string;
  webhookUrl: string;
  sig: string;
}): Promise<{ sessionId?: string; payUrl?: string } | null> {
  const endpoint = `${getCentralPayOrigin()}/api/v1/sessions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-muejam-api-key': getPayAdminApiKey(),
    },
    body: JSON.stringify({
      product: params.product,
      orderId: params.orderId,
      userId: params.userId,
      itemId: params.itemId,
      title: params.title,
      amount: params.amountEgp,
      amountEgp: params.amountEgp,
      currency: 'EGP',
      returnUrl: params.returnUrl,
      webhookUrl: params.webhookUrl,
      sig: params.sig,
    }),
  });

  if (!res.ok) {
    return null;
  }

  return res.json().catch(() => null);
}

export async function sendPaymentReceiptEmail(params: {
  userId: string;
  orderId: string;
  transactionId: string;
  itemTitle: string;
  amountEgp: number;
  provider: string;
}): Promise<void> {
  if (!process.env.MAIL_HOST) return;

  const graphqlUrl = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
  const adminSecret = process.env.HASURA_ADMIN_SECRET;
  if (!graphqlUrl || !adminSecret) return;

  const sqlUrl = graphqlUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const escapedUserId = params.userId.replace(/[^a-f0-9-]/gi, '');
  const userRes = await hasuraPost(
    sqlUrl,
    {
      type: 'run_sql',
      args: {
        source: 'default',
        read_only: true,
        sql: `SELECT email, display_name FROM auth.users WHERE id = '${escapedUserId}'::uuid LIMIT 1;`,
      },
    },
    { 'x-hasura-admin-secret': adminSecret },
    { requestTimeoutMs: 5000 }
  );

  if (!userRes.ok) return;
  const parsed = JSON.parse(userRes.text);
  const row = parsed?.result?.[1];
  const email = row?.[0];
  const displayName = row?.[1] || 'عميلنا العزيز';
  if (!email) return;

  const whatsapp = getSupportWhatsapp();
  const fromAddress = process.env.MAIL_FROM || process.env.MAIL_USER || 'no-reply@muejam.com';

  await transporter.sendMail({
    from: `"Muejam Studio" <${fromAddress}>`,
    to: email,
    subject: `إيصال الدفع - ${params.itemTitle} (#${params.transactionId})`,
    html: `
      <div dir="rtl" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 12px;">
        <h2 style="color: #60a5fa; margin-top: 0;">تم تأكيد عملية الدفع بنجاح</h2>
        <p>مرحباً ${displayName}،</p>
        <p>شكراً لاستخدامك <strong>استوديو معجم (Muejam Studio)</strong>. تفاصيل عمليتك:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #1e293b; border-radius: 8px;">
          <tr><td style="padding: 10px 14px; color: #94a3b8;">المنتج / الباقة</td><td style="padding: 10px 14px; font-weight: bold;">${params.itemTitle}</td></tr>
          <tr><td style="padding: 10px 14px; color: #94a3b8;">المبلغ المدفوع</td><td style="padding: 10px 14px; font-weight: bold;">${params.amountEgp} EGP</td></tr>
          <tr><td style="padding: 10px 14px; color: #94a3b8;">رقم المعاملة (Transaction ID)</td><td style="padding: 10px 14px; font-family: monospace;">${params.transactionId}</td></tr>
          <tr><td style="padding: 10px 14px; color: #94a3b8;">رقم الطلب (Order ID)</td><td style="padding: 10px 14px; font-family: monospace;">${params.orderId}</td></tr>
          <tr><td style="padding: 10px 14px; color: #94a3b8;">وسيلة الدفع</td><td style="padding: 10px 14px;">${params.provider}</td></tr>
        </table>
        <div style="background: #1e293b; border-right: 4px solid #f59e0b; padding: 12px 16px; margin: 16px 0; font-size: 13px; color: #fde68a;">
          <strong>سياسة الاسترجاع:</strong> ${REFUND_POLICY_AR}
        </div>
        <p style="font-size: 13px; color: #cbd5e1;">
          للدعم الفني المباشر عبر واتساب: <strong>${whatsapp}</strong>
        </p>
      </div>
    `,
  });
}
