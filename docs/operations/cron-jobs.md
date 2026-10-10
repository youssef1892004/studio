# Muejam Studio — Scheduled Cron Jobs & Operational Runners

This document details the scheduled maintenance endpoints, authentication requirements, execution frequencies, and error recovery playbooks.

---

## 1. Scheduled Operational Tasks

| Job Name | Target Endpoint / Function | Recommended Frequency | Auth Requirement | Purpose |
|---|---|---|---|---|
| **Stale Reservation Recovery** | `POST /api/internal/cron/recover-reservations` | Every 5 Minutes (`*/5 * * * *`) | `Bearer <CRON_SECRET>` or `x-cron-secret` | Releases abandoned credit reservations where `expires_at < NOW()`. |
| **Subscription Renewal Check** | [`RenewalService.getSubscriptionsDueForRenewal()`](../../src/server/billing/renewal.service.ts) | Daily (`0 0 * * *`) | Server-Side | Identifies subscriptions due for renewal. |

---

## 2. Cron Endpoint Security & Headers

- **Endpoint**: `POST /api/internal/cron/recover-reservations`
- **Required Headers**:
  - `Authorization: Bearer <CRON_SECRET>` OR
  - `x-cron-secret: <CRON_SECRET>`
- **Constant-Time Comparison**: Employs `crypto.timingSafeEqual()` to reject timing attacks.
- **Output**: Returns standard JSON:
  ```json
  {
    "status": "ok",
    "recovered": 2,
    "duration_ms": 38,
    "timestamp": "2026-08-30T10:45:00.000Z"
  }
  ```
