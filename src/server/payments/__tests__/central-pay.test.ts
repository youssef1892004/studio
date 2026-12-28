import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildCentralPayRedirectUrl,
  parseCreditsFromItemId,
  resolveCreditsPurchase,
  resolvePlanPurchase,
  signCentralPayInit,
  verifyCentralPayWebhookSignature,
} from '../central-pay';

test('signCentralPayInit matches exact HMAC-SHA256 contract', () => {
  const secret = 'test-shared-secret';
  const sig = signCentralPayInit({
    orderId: 'stu_order_123',
    userId: '11111111-2222-3333-4444-555555555555',
    itemId: 'creator',
    amountEgp: 249,
    secret,
  });

  const expected = crypto
    .createHmac('sha256', secret)
    .update('stu_order_123|11111111-2222-3333-4444-555555555555|creator|249|EGP')
    .digest('hex');

  assert.equal(sig, expected);
});

test('verifyCentralPayWebhookSignature validates authentic payload and rejects tampered payload', () => {
  const secret = 'test-shared-secret';
  const sig = crypto
    .createHmac('sha256', secret)
    .update('stu_order_123|paid|tx_999')
    .digest('hex');

  assert.equal(
    verifyCentralPayWebhookSignature({
      orderId: 'stu_order_123',
      status: 'paid',
      transactionId: 'tx_999',
      sig,
      secret,
    }),
    true
  );

  assert.equal(
    verifyCentralPayWebhookSignature({
      orderId: 'stu_order_123',
      status: 'paid',
      transactionId: 'tx_tampered',
      sig,
      secret,
    }),
    false
  );
});

test('buildCentralPayRedirectUrl builds signed pay.muejam.com URL for studio_plan and studio_credits', () => {
  const plan = resolvePlanPurchase('creator', 'monthly');
  assert.ok(plan);
  assert.equal(plan.amountEgp, 249);

  const planUrl = buildCentralPayRedirectUrl({
    product: 'studio_plan',
    orderId: 'ord_1',
    userId: 'user_1',
    itemId: plan.planId,
    title: plan.title,
    amountEgp: plan.amountEgp,
    returnUrl: 'https://studio.muejam.com/ar/payment-success?orderId=ord_1',
    webhookUrl: 'https://studio.muejam.com/api/payments/central/webhook',
    sig: 'deadbeef',
  });
  const parsedPlanUrl = new URL(planUrl);
  assert.equal(parsedPlanUrl.origin, 'https://pay.muejam.com');
  assert.equal(parsedPlanUrl.pathname, '/pay');
  assert.equal(parsedPlanUrl.searchParams.get('product'), 'studio_plan');
  assert.equal(parsedPlanUrl.searchParams.get('currency'), 'EGP');
  assert.equal(parsedPlanUrl.searchParams.get('sig'), 'deadbeef');

  const credits = resolveCreditsPurchase(1500);
  assert.ok(credits);
  assert.equal(credits.itemId, 'credits:1500');
  assert.equal(credits.amountEgp, 199);
  assert.equal(parseCreditsFromItemId(credits.itemId), 1500);
});
