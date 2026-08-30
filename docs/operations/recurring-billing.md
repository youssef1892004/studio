# Muejam Studio — Recurring Billing & Renewal Lifecycle

This document describes the recurring subscription renewal lifecycle, deterministic billing period handling, and documented business decisions.

---

## 1. Renewal State Machine

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: Initial Plan Activation
    ACTIVE --> RENEWAL_DUE: end_date <= NOW() & auto_renew=true
    RENEWAL_DUE --> ACTIVE: Renewal Payment Succeeded (Credits Granted)
    RENEWAL_DUE --> PAST_DUE: Renewal Payment Failed
    PAST_DUE --> ACTIVE: Retry Payment Succeeded
    PAST_DUE --> EXPIRED: Retries Exhausted -> Fallback to Free (100 Credits)
```

---

## 2. Invariant Rules

- **Deterministic Billing Periods**: All subscription periods and credit wallets are normalized to `YYYY-MM-01` via [`src/server/billing/billing-period.ts`](../../src/server/billing/billing-period.ts).
- **Single Grant Guarantee**: Exactly one credit grant entry is recorded in `"Voice_Studio"."credit_ledger"` for each successful renewal payment in a given billing period.

---

## 3. Documented Product Policies (`DECISION REQUIRED`)

> [!IMPORTANT]
> ### 1. Paymob Automated Tokenized Renewals
> - **Current Implementation**: Payments are created and processed on a per-order basis. Users can renew manually or via custom invoicing.
> - **DECISION REQUIRED**: Schedule integration with Paymob's subscription tokenization engine when automated card rebilling is activated.

> [!IMPORTANT]
> ### 2. Retry Intervals & Grace Period
> - **Current Implementation**: When a subscription passes its `end_date`, it falls back to the default `FREE` tier on subsequent month access.
> - **DECISION REQUIRED**: Define the business grace period length (e.g. 3 days vs 7 days) and max retry count before marking a subscription as `EXPIRED`.
