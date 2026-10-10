# Muejam Studio — Upgrade & Downgrade Policy

This document captures the implemented behavior for plan upgrades, plan downgrades, and explicitly marks areas requiring product policy decisions.

---

## 1. Plan Upgrades (Implemented)

### Behavior
- **Trigger**: A user on an active tier (e.g. `STARTER` or `CREATOR`) selects a higher tier (e.g. `CREATOR` or `PRO`) on `/pricing` and completes checkout.
- **Immediate Effect**:
  1. Paymob processes full payment for the new tier.
  2. Verified callback updates `Voice_Studio.credit_wallets` for the current period with the new tier's `monthly_credits` (e.g. upgraded to 6,000 for `PRO`).
  3. A `grant` entry is inserted into `Voice_Studio.credit_ledger` with `operation = 'subscription_upgrade'`.
  4. The user's active subscription `end_date` is extended by 30 days.

---

## 2. Plan Downgrades (Implemented & Decision Notes)

### Current Implementation Behavior
- When a user cancels their subscription or disables auto-renew (`auto_renew = false`):
  - The subscription remains `active = true` until its established `end_date`.
  - The user continues to enjoy their current tier's remaining credits and features until the end of the billing period.
  - When `end_date` elapses (`end_date <= now()`), the subscription becomes `EXPIRED`.
  - On the first request of the next month, the user's wallet automatically initializes to the default `FREE` tier (100 credits/month).

---

## 3. Product Policy: Items Marked `DECISION REQUIRED`

The following items are documented as **DECISION REQUIRED** for future billing roadmap phases:

> [!IMPORTANT]
> ### 1. Mid-Cycle Prorated Upgrades
> - **Current Implementation**: Users pay the standard plan price upon upgrading, and their monthly credit allocation is immediately increased to the new tier's total.
> - **DECISION REQUIRED**: Should Muejam implement prorated credit/price adjustments for mid-cycle upgrades (e.g. deducting remaining days value from the new invoice)?

> [!IMPORTANT]
> ### 2. Unused Credit Rollover Policy
> - **Current Implementation**: Monthly credits reset at the start of each monthly billing cycle (`YYYY-MM-01`). Unused credits do not roll over to the next period.
> - **DECISION REQUIRED**: Should unused credits roll over up to a maximum cap for paid plans?

> [!IMPORTANT]
> ### 3. Mid-Cycle Immediate Downgrades vs End-of-Period
> - **Current Implementation**: End-of-period downgrade. Cancelling keeps current credits active until `end_date`.
> - **DECISION REQUIRED**: Confirm if end-of-period downgrade remains the canonical policy for all tiers.
