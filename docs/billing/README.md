# Muejam Studio — Billing, Subscription & Unified Credits Architecture

Welcome to the technical billing and credit system documentation for **Muejam Studio**.

---

## 1. High-Level Architecture Overview

Muejam Studio employs a **single user-facing consumption currency** called **Credits**. Users never manage multiple disparate meters (tokens, seconds, USD budgets); instead, all AI features, transcription, and ElevenLabs voice generation draw from a unified, monthly-reset credit wallet with PostgreSQL row-level locking.

```mermaid
graph TD
    A[Pricing Page / PricingClient] --> B[Checkout Page / CheckoutClient]
    B --> C[POST /api/payments/paymob]
    C --> D[Paymob Payment Gateway]
    D --> E[POST /api/payments/paymob-callback]
    E --> F[HMAC SHA512 Verification]
    F --> G[Idempotency Check]
    G --> H[Activate Subscription]
    H --> I[Upsert Voice_Studio.credit_wallets]
    I --> J[Insert Voice_Studio.credit_ledger Grant]
    J --> K[Unified Credits Wallet Active]
    K --> L[Feature Execution: AI / Transcription / ElevenLabs]
    L --> M[PostgreSQL reserve_credits -> settle_credits]
```

---

## 2. Core Subscription Plans

Authoritative source of truth: [`src/constants/plans.ts`](../../src/constants/plans.ts).

| Plan Tier | Monthly Credits | Price (EGP / USD) | Billing Cycle | Main Target |
|---|---:|---:|---|---|
| **FREE** | **100** | 0 EGP / $0 | Free Tier | Casual explorers |
| **STARTER** | **1,000** | 150 EGP (~$3) | Monthly / Yearly | Creators starting out |
| **CREATOR** (Most Popular) | **2,500** | $5 (~249 EGP) | Monthly / Yearly | Active content creators |
| **PRO** | **6,000** | $10 (~499 EGP) | Monthly / Yearly | Power creators & studios |
| **BUSINESS** | **Custom** (e.g. 25,000+) | Custom | Custom Invoice | Media organizations & agencies |

---

## 3. Feature Pricing (Credit Costs)

Central configuration: [`src/server/credits/credits.pricing.ts`](../../src/server/credits/credits.pricing.ts).

| Feature / Operation | Credit Cost | Rule / Formula |
|---|---:|---|
| **AI Content Audit** | 10 Credits | Flat fee per video audit |
| **Transcript Analysis** | 10 Credits | Flat fee per analysis run |
| **Script Rewrite** | 10 Credits | Flat fee per rewrite operation |
| **AI Chat Assistant** | 5 Credits | Flat fee per assistant prompt |
| **Full Transcription** | 10 Credits / min | `Math.ceil(durationSeconds / 60) * 10` |
| **Voice Generation** | 1 Credit / 10 chars | `Math.ceil(characterCount / 10)` |

---

## 4. Documentation Index

Detailed documentation files in this directory:

- [**Subscription Lifecycle Specification**](subscription-lifecycle.md): State machine (`FREE`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`), database schema, transitions, and billing period isolation.
- [**Paymob Payment & Callback Flow**](paymob-flow.md): End-to-end checkout, HMAC SHA512 signature verification, server-side price authorization, callback idempotency, and concurrent callback protection.
- [**Credits & Billing Model**](credits-billing-model.md): Detailed explanation of `credit_wallets`, `credit_ledger`, `credit_reservations`, atomic PostgreSQL functions, and internal economic telemetry.
- [**Upgrade & Downgrade Policy**](upgrade-downgrade-policy.md): Current implementation behavior, immediate vs end-of-period semantics, and explicit `DECISION REQUIRED` items.
- [**Billing Failure & Recovery**](billing-failure-recovery.md): Handling of failed transactions, delayed callbacks, stale reservation recovery, and payment retries.
- [**Production Audit Report**](production-audit-report.md): Formal verification report with findings, security controls, test suite results, and final production readiness verdict.

---

## 5. Primary Code & Schema Locations

- **Centralized Plans Constants**: [`src/constants/plans.ts`](../../src/constants/plans.ts)
- **Credit Engine Service**: [`src/server/credits/credits.service.ts`](../../src/server/credits/credits.service.ts)
- **Credit Pricing Rules**: [`src/server/credits/credits.pricing.ts`](../../src/server/credits/credits.pricing.ts)
- **Credit Hook**: [`src/hooks/useCredits.ts`](../../src/hooks/useCredits.ts)
- **Paymob Initiation Route**: [`src/app/api/payments/paymob/route.ts`](../../src/app/api/payments/paymob/route.ts)
- **Paymob Callback Route**: [`src/app/api/payments/paymob-callback/route.ts`](../../src/app/api/payments/paymob-callback/route.ts)
- **User Subscription Route**: [`src/app/api/user/subscription/route.ts`](../../src/app/api/user/subscription/route.ts)
- **Usage & History Routes**: [`src/app/api/usage/route.ts`](../../src/app/api/usage/route.ts), [`src/app/api/usage/history/route.ts`](../../src/app/api/usage/history/route.ts)
- **Database Setup & Stored Functions**: [`scripts/setup-credits-system.js`](../../scripts/setup-credits-system.js)

---

## 6. Regression & Master Test Suites

To execute the full verification suite:

```bash
# Type safety check
npx tsc --noEmit

# Master subscription & billing lifecycle regression suite
npx tsx scripts/test-subscription-lifecycle.ts

# Paymob security & callback idempotency suite
npx tsx scripts/test-paymob-credits.ts

# Concurrency, row locking & stale recovery suite
npx tsx scripts/test-concurrency-idempotency.ts

# Credits UI & API verification suite
npx tsx scripts/test-credits-ui-api.ts
```
