# Muejam Studio — Operations & Launch Readiness Guide

Welcome to the operations, scheduled maintenance, and launch readiness documentation for **Muejam Studio**.

---

## 1. Operations Directory Index

- [**Cron Jobs & Scheduled Runners**](cron-jobs.md): Automated operational tasks, cron endpoints, and execution schedules.
- [**Stale Reservation Recovery**](stale-reservation-recovery.md): Complete lifecycle and automated cleanup of abandoned/crashed credit reservations.
- [**Recurring Billing & Renewal Lifecycle**](recurring-billing.md): Subscription renewal state machine, deterministic billing periods, and documented decisions.
- [**Payment Reconciliation**](payment-reconciliation.md): Invariant rules and integrity audits connecting Paymob transactions to the credit ledger.
- [**Monitoring & Alerting**](monitoring-alerting.md): Health probing, telemetry event tags, alerting thresholds, and escalation paths.
- [**Launch Readiness Checklist**](launch-readiness.md): Formal verification gates, test suite results, and launch status.

---

## 2. Master Operational Verification Commands

```bash
# Type check
npx tsc --noEmit

# 1. Stale Reservation Recovery Tests
npx tsx scripts/test-reservation-recovery.ts

# 2. Payment Reconciliation Tests
npx tsx scripts/test-payment-reconciliation.ts

# 3. Master Launch Readiness Test Suite
npx tsx scripts/test-launch-readiness.ts
```
