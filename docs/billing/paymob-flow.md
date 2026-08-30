# Muejam Studio — Paymob Payment & Callback Flow

This document details the end-to-end payment integration with Paymob, server-side price authorization, HMAC SHA512 signature validation, callback idempotency, and credit grant mutations.

---

## 1. End-to-End Payment Flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as Client (/checkout)
    participant PaymobRoute as POST /api/payments/paymob
    participant PaymobGW as Paymob API Gateway
    participant CallbackRoute as POST /api/payments/paymob-callback
    participant HasuraDB as PostgreSQL (Voice_Studio)

    User->>Browser: Selects Plan & Payment Method (Card/Wallet)
    Browser->>PaymobRoute: POST { plan_id, cycle, payment_method, ... }
    Note over PaymobRoute: 1. Resolve getUserId(req)<br/>2. Authoritative price lookup in PLANS constant<br/>3. Ignore client amount_cents
    PaymobRoute->>HasuraDB: INSERT INTO payments (status='pending')
    PaymobRoute->>PaymobGW: Create Auth Token -> Order -> Payment Key
    PaymobGW-->>PaymobRoute: Payment Key / Redirection URL / Iframe
    PaymobRoute-->>Browser: { payment_key, iframe_url }
    Browser->>PaymobGW: User Completes 3D-Secure / OTP Payment
    PaymobGW->>CallbackRoute: POST Webhook (Transaction Object + HMAC)
    Note over CallbackRoute: 1. Verify HMAC SHA512<br/>2. Check payment status in DB
    alt Payment is already successful
        CallbackRoute-->>PaymobGW: 200 OK (Idempotent No-Op)
    else Payment is pending & success == true
        CallbackRoute->>HasuraDB: UPDATE payments status='successful'
        CallbackRoute->>HasuraDB: INSERT/UPDATE subscriptions (active=true)
        CallbackRoute->>HasuraDB: UPSERT credit_wallets (monthly_credits = Plan Allocation)
        CallbackRoute->>HasuraDB: INSERT credit_ledger (entry_type='grant')
        CallbackRoute-->>PaymobGW: 200 OK (Processed & Granted)
    else Payment failed
        CallbackRoute->>HasuraDB: UPDATE payments status='failed'
        CallbackRoute-->>PaymobGW: 200 OK (No Credits Granted)
    end
```

---

## 2. Server-Side Price Authorization

To prevent client-side price tampering or credit inflation:

- The client payload only supplies:
  - `plan_id`: e.g. `'starter'`, `'creator'`, `'pro'`
  - `cycle`: `'monthly'` or `'yearly'`
  - `payment_method`: `'card'` or `'wallet'`
- The server route [`src/app/api/payments/paymob/route.ts`](../../src/app/api/payments/paymob/route.ts) maps the `plan_id` to the authoritative [`PLANS`](../../src/constants/plans.ts) configuration:
  - Resolves `amount_cents` strictly server-side (e.g. `15000` for 150 EGP).
  - Any client-submitted `amount_cents`, `price`, or `credits` parameters are completely discarded.

---

## 3. HMAC SHA512 Signature Validation

Paymob webhooks include an `hmac` query parameter or body property computed across concatenated transaction properties:

```typescript
const concatenatedString = [
  amount_cents,
  created_at,
  currency,
  error_occured,
  has_parent_transaction,
  id,
  integration_id,
  is_3d_secure,
  is_auth,
  is_capture,
  is_refunded,
  is_standalone_payment,
  is_voided,
  order_id,
  owner,
  pending,
  source_data_pan,
  source_data_sub_type,
  source_data_type,
  success
].join('');

const calculatedHmac = crypto
  .createHmac('sha512', process.env.PAYMOB_HMAC_SECRET!)
  .update(concatenatedString)
  .digest('hex');
```

If `calculatedHmac !== receivedHmac`, the webhook request is immediately rejected with `HTTP 400 Bad Request`.

---

## 4. Idempotency & Concurrent Callback Protection

To prevent double-crediting or duplicate subscription activations:

1. **Pre-mutation Database Check**: The callback checks `"Voice_Studio"."payments"` for the matching `transaction_id`.
2. **Idempotency Guard**: If `status === 'successful'`, the callback returns `HTTP 200 OK` immediately without executing the credit grant mutation.
3. **Database-Level Unique Constraints**: `"Voice_Studio"."credit_wallets"` enforces a unique constraint on `(user_id, period)`. Any concurrent upsert safely performs `ON CONFLICT (user_id, period) DO UPDATE SET plan = $plan, monthly_credits = $monthlyCredits`.
