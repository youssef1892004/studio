# Muejam Studio — Stale Credit Reservation Recovery

This document specifies the reservation lifecycle, stale reservation definitions, automated cleanup mechanics, and database integrity.

---

## 1. Credit Reservation Lifecycle

```mermaid
stateDiagram-v2
    [*] --> RESERVED: reserve_credits() called
    RESERVED --> SETTLED: settle_credits() called on success
    RESERVED --> RELEASED: release_credits() called on error
    RESERVED --> RELEASED: recover_stale_credit_reservations() after 15 min
```

---

## 2. Recovery Mechanics

1. When a feature initiates (e.g. video transcription or voice generation), `reserve_credits()` locks the user's wallet row in PostgreSQL (`SELECT ... FOR UPDATE`), increments `reserved_credits`, and records an entry in `"Voice_Studio"."credit_reservations"` with `expires_at = NOW() + INTERVAL '15 minutes'`.
2. If the application server crashes or the external API times out without calling `settle_credits` or `release_credits`, the reservation remains in `status = 'reserved'`.
3. The stored function `Voice_Studio.recover_stale_credit_reservations()` scans for `status = 'reserved' AND expires_at < NOW()`, decrements `reserved_credits`, and updates `status = 'released'`.
4. This runner is invoked every 5 minutes by the internal cron route `/api/internal/cron/recover-reservations`.
