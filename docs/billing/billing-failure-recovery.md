# Muejam Studio — Billing Failure & Recovery Mechanisms

This document specifies the fault-tolerant recovery mechanisms for failed transactions, delayed callbacks, stale credit reservations, and operational failures.

---

## 1. Failed Payments & Retries

### A. Failure Handling
- If a Paymob checkout transaction fails (e.g. insufficient card funds, 3D-Secure timeout, cancelled OTP):
  - Paymob sends a callback with `success = false`.
  - The webhook handler updates `"Voice_Studio"."payments"` with `status = 'failed'`.
  - **Zero credits are granted.**
  - **No subscription is activated.**
  - The user remains in their current subscription state (e.g. `FREE`).

### B. Retry Flow
- The user can return to `/checkout` or `/subscription` at any time to re-attempt checkout with a different card or mobile wallet.
- When a retry transaction succeeds, a new `successful` payment record is stored, subscription is activated, and credits are granted atomically.

---

## 2. Duplicate & Delayed Webhook Callbacks

### A. Duplicate Callbacks
- Paymob may send identical webhook POST requests multiple times for reliability.
- **Protection**: Before processing mutations, the callback checks `"Voice_Studio"."payments"` where `transaction_id = $orderId`. If `status === 'successful'`, the callback returns `HTTP 200 OK` immediately without granting duplicate credits.

### B. Delayed Callbacks
- If a webhook is delayed, the user's browser redirection displays order processing status while waiting for the webhook confirmation.
- Once the webhook arrives, the credit wallet is updated for the period matching the payment date.

---

## 3. Stale Credit Reservation Recovery

- If a server process crashes or an external provider (e.g. RunPod or ElevenLabs) experiences a network timeout after `reserve_credits` was called:
  - The credit reservation table has an `expires_at` timestamp (default: 15 minutes).
  - The stored database function `"Voice_Studio".recover_stale_credit_reservations()` scans for `status = 'reserved' AND expires_at < NOW()`.
  - It automatically rolls back the `reserved_credits` on the user's wallet and marks the reservation as `released`.
  - No user credits are lost due to unhandled provider timeouts.

---

## 4. Operational Recovery Playbook

| Scenario | Symptom | Automated Recovery | Manual Action |
|---|---|---|---|
| **External AI API Timeout** | User saw error during content audit | `release_credits` called in route `catch` block; or recovered by stale reservation cleanup after 15 min. | None needed. |
| **Paymob Webhook Network Drop** | User paid but credits did not update | Paymob retries webhook up to 5 times. | Admin can query Paymob transaction ID and trigger manual grant query if needed. |
| **Credit Exhaustion** | 429 status code returned | System prompts user to upgrade via `CreditsLimitModal`. | User upgrades plan on `/pricing`. |
