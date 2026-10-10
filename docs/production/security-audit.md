# Muejam Studio — Production Security Audit

This document details the security evaluation of Muejam Studio, covering authentication, authorization, input validation, rate limiting, and environment secrets.

---

## 1. Authentication & Identity Authority

- **Server-Side Identity**: Server routes enforce identity resolution using `getUserId(req)` from [`src/lib/server-auth.ts`](../../src/lib/server-auth.ts).
- **No Client Trust**: Client-supplied `userId`, `user_id`, `plan`, `price`, or `credits` parameters in request bodies or query parameters are discarded.
- **JWT Signature Verification**: Hasura HS256 JWT claims are decoded and verified server-side against `HASURA_GRAPHQL_JWT_SECRET`.

---

## 2. API Authorization & User Isolation

- **Credit Operations**: Every call to `reserve_credits`, `settle_credits`, and `release_credits` filters strictly by the authenticated `user_id`.
- **Payment Flow**: Paymob orders are keyed to the authenticated user's ID. Webhooks match against database records and cannot grant credits to arbitrary users.
- **Database Row-Level Isolation**: PostgreSQL `credit_wallets` and `credit_ledger` tables strictly partition balances by `(user_id, period)`.

---

## 3. Rate Limiting & Abuse Protection

- **Implementation**: [`src/lib/rate-limiter.ts`](../../src/lib/rate-limiter.ts) implements an in-memory sliding-window rate limiter as defense-in-depth.
- **Deployment Scope**: Per-instance protection (in-memory). For future horizontally scaled multi-container clusters, a distributed Redis store is recommended.
- **Defense-in-Depth Model**:
  1. Authentication & JWT Validation
  2. Rate Limiting Throttling
  3. Pre-Flight Credit Reservation (PostgreSQL row locking)
  4. External Compute Execution (DeepSeek, ElevenLabs, RunPod)
  5. Settlement / Failure Release

---

## 4. Environment & Secrets Audit

| Secret Name | Scope | Client Exposure Risk | Status |
|---|---|---|---|
| `PAYMOB_API_KEY` | Server Only | None | ✅ SAFE |
| `PAYMOB_HMAC_SECRET` | Server Only | None | ✅ SAFE |
| `ELEVENLABS_API_KEY` | Server Only | None | ✅ SAFE |
| `DEEPSEEK_API_KEY` | Server Only | None | ✅ SAFE |
| `RUNPOD_API_KEY` | Server Only | None | ✅ SAFE |
| `AWS_SECRET_ACCESS_KEY` | Server Only | None | ✅ SAFE |
| `HASURA_GRAPHQL_JWT_SECRET`| Server Only | None | ✅ SAFE |

All server secrets remain strictly unexposed to client bundles.
