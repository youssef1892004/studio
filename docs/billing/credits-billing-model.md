# Muejam Studio — Credits & Billing Model

This document explains the Unified Credits consumption engine, monthly allocations, feature pricing, wallet/ledger relationships, and atomic database functions.

---

## 1. Credit Tiers & Allocations

| Plan | Monthly Credits | Soft Limit Warning | Hard Limit Block |
|---|---:|---|---|
| **FREE** | 100 | 80% (80 credits) | 100% (100 credits) |
| **STARTER** | 1,000 | 80% (800 credits) | 100% (1,000 credits) |
| **CREATOR** | 2,500 | 80% (2,000 credits) | 100% (2,500 credits) |
| **PRO** | 6,000 | 80% (4,800 credits) | 100% (6,000 credits) |
| **BUSINESS** | Custom (e.g. 25,000) | 80% | 100% |

---

## 2. Feature Pricing Table

| Operation | Base Cost | Rule |
|---|---:|---|
| `content_audit` | 10 Credits | Flat 10 credits per audit |
| `analyze_transcript` | 10 Credits | Flat 10 credits per analysis |
| `rewrite_script` | 10 Credits | Flat 10 credits per rewrite |
| `chat` | 5 Credits | Flat 5 credits per AI prompt |
| `transcription` | 10 Credits / min | `Math.ceil(durationSeconds / 60) * 10` (Minimum 10) |
| `voice_generation` | 1 Credit / 10 chars | `Math.ceil(characterCount / 10)` (Minimum 1) |

---

## 3. Database Entities & Relationships

### A. `Voice_Studio.credit_wallets`
Stores the active balance for each user per calendar month:
- `user_id`: UUID
- `period`: DATE (`YYYY-MM-01`)
- `plan`: VARCHAR (`free`, `starter`, `creator`, `pro`, `business`)
- `monthly_credits`: INT (Total allocation granted for this month)
- `used_credits`: INT (Settled consumption)
- `reserved_credits`: INT (In-flight pending reservations)

### B. `Voice_Studio.credit_reservations`
Tracks individual in-flight operations with row locking:
- `id`: UUID (Primary Key)
- `user_id`: UUID
- `operation`: VARCHAR
- `credits`: INT
- `status`: VARCHAR (`reserved`, `settled`, `released`)
- `created_at`: TIMESTAMPTZ
- `expires_at`: TIMESTAMPTZ (Defaults to `NOW() + INTERVAL '15 minutes'`)

### C. `Voice_Studio.credit_ledger`
Immutable transaction audit trail:
- `id`: UUID
- `user_id`: UUID
- `operation`: VARCHAR
- `entry_type`: VARCHAR (`grant`, `reservation`, `settlement`, `release`, `refund`)
- `credits`: INT
- `reference_id`: UUID (e.g. payment ID or reservation ID)
- `metadata`: JSONB
- `created_at`: TIMESTAMPTZ

---

## 4. Atomic PostgreSQL Engine Functions

All credit modifications execute through atomic PL/pgSQL functions:

1. **`reserve_credits(user_id, period, plan, default_monthly_credits, operation, requested_credits, reference_id)`**:
   - Performs `SELECT ... FOR UPDATE` on `credit_wallets` row.
   - Preserves custom `monthly_credits` (e.g. 25,000 for Business users) without overwriting.
   - Validates `(used_credits + reserved_credits + requested_credits) <= monthly_credits`.
   - If valid, increments `reserved_credits` and creates a `reserved` record in `credit_reservations`.
2. **`settle_credits(reservation_id, final_credits, metadata)`**:
   - Decrements `reserved_credits` by initial reservation amount and increments `used_credits` by `final_credits`.
   - Marks reservation as `settled` and logs to `credit_ledger`. Idempotent on repeated calls.
3. **`release_credits(reservation_id, reason)`**:
   - Decrements `reserved_credits` by reservation amount without modifying `used_credits`.
   - Marks reservation as `released`. Idempotent on repeated calls.
4. **`recover_stale_credit_reservations()`**:
   - Finds any reservation with `status = 'reserved'` and `expires_at < NOW()`.
   - Releases the reserved amount back to the user's available balance and marks reservation as `released`.
