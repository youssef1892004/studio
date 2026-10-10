# Muejam Studio — Subscription Lifecycle Specification

This document specifies the canonical subscription state machine, allowed and invalid transitions, database tables affected, billing period isolation, and credit consequences.

---

## 1. Canonical State Machine

Muejam Studio supports five canonical subscription lifecycle states:

```mermaid
stateDiagram-v2
    [*] --> FREE: User Registration
    FREE --> PENDING_PAYMENT: Initiate Checkout
    PENDING_PAYMENT --> ACTIVE: Paymob Callback (Successful)
    PENDING_PAYMENT --> FREE: Paymob Callback (Failed / Cancelled)
    ACTIVE --> ACTIVE: Successful Monthly Renewal / Upgrade
    ACTIVE --> CANCELED: User Disables Auto-Renew
    CANCELED --> ACTIVE: User Re-Enables Auto-Renew
    CANCELED --> EXPIRED: Period Ends (end_date <= now)
    ACTIVE --> PAST_DUE: Renewal Payment Failed
    PAST_DUE --> ACTIVE: Retry Payment Successful
    PAST_DUE --> EXPIRED: Grace Period Ends
    EXPIRED --> FREE: Fallback to Free (100 Credits)
```

---

## 2. State Definitions

| State | Definition | Monthly Credits | Access Level |
|---|---|---|---|
| **`FREE`** | Default unsubscribed tier for any registered user without an active paid subscription. | 100 Credits | Baseline tools, 100 credits/mo. |
| **`ACTIVE`** | Paid plan actively in effect (`end_date > now()` and `active = true`). | Tier Allocation (1,000 / 2,500 / 6,000 / Custom) | Full access to all tools. |
| **`PAST_DUE`** | Payment failure during renewal attempt; grace period active before fallback. | Tier Allocation | Temporary access pending retry. |
| **`CANCELED`** | Auto-renew disabled (`auto_renew = false`), but current paid period has not yet expired. | Tier Allocation | Full access until `end_date`. |
| **`EXPIRED`** | Paid period elapsed (`end_date <= now()`); system transitions user back to `FREE`. | 100 Credits | Reverts to baseline Free tier. |

---

## 3. Allowed & Invalid Transitions

### Allowed Transitions

1. **`FREE` → `PENDING_PAYMENT`**: Triggered when user selects a plan on `/checkout` and submits payment form.
2. **`PENDING_PAYMENT` → `ACTIVE`**: Triggered by verified Paymob HMAC webhook callback with `success = true`.
   - Consequence: Upserts `"Voice_Studio"."credit_wallets"` for current period (`YYYY-MM-01`) with tier monthly credits; inserts `grant` record in `"Voice_Studio"."credit_ledger"`.
3. **`ACTIVE` → `ACTIVE` (Upgrade)**: User purchases a higher tier plan.
   - Consequence: Immediate wallet update (`ON CONFLICT DO UPDATE SET plan = $newPlan, monthly_credits = $newCredits`) and ledger grant entry.
4. **`ACTIVE` → `CANCELED`**: User disables auto-renew in billing settings (`auto_renew = false`).
   - Consequence: Retains current credits and active status until `end_date`.
5. **`CANCELED` → `EXPIRED` → `FREE`**: When `end_date` passes without renewal, next month wallet auto-initializes with 100 credits.

### Invalid Transitions

- **`PENDING_PAYMENT` → `ACTIVE` via client-side request**: Strictly rejected. Only verified server-side Paymob callback can activate a subscription.
- **Double credit grant on duplicate callback**: Strictly rejected. If payment is already `status = 'successful'`, callback returns `HTTP 200 OK` as an idempotent no-op.
- **Negative credit balance on exhaustion**: Strictly rejected by database function `Voice_Studio.reserve_credits`.

---

## 4. Database Records Affected

Every state transition orchestrates updates across four core tables in schema `"Voice_Studio"`:

1. **`payments`**: Records payment attempts (`pending`, `successful`, `failed`), currency, amount in cents, Paymob transaction ID, and plan UUID.
2. **`subscriptions`**: Stores `start_date`, `end_date`, `active` flag, `auto_renew` flag, and foreign key `plan_id`.
3. **`credit_wallets`**: Stores row-level locked monthly balances (`monthly_credits`, `used_credits`, `reserved_credits`, `period`).
4. **`credit_ledger`**: Immutable audit log storing every grant, reservation, settlement, and release.

---

## 5. Billing Period Isolation (`YYYY-MM-01`)

- Wallets are strictly partitioned by calendar month: `YYYY-MM-01` (e.g. `2026-08-01`, `2026-09-01`).
- Reservations made in the current month deduct solely from the current month's wallet.
- On the 1st of a new month, a new wallet row is generated on first access or payment renewal.
- Historical wallets and ledger entries are strictly immutable.
