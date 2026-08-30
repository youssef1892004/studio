# Muejam Studio — Payment Reconciliation Specifications

This document defines the mathematical invariants and reconciliation rules between Paymob transactions, payments, subscriptions, credit wallets, and the credit ledger.

---

## 1. Core Invariants

1. **Successful Payment → Exactly One Grant**:
   - `COUNT(credit_ledger WHERE reference_id = payment.id AND entry_type = 'grant') == 1`.
2. **Failed Payment → Zero Grants**:
   - `COUNT(credit_ledger WHERE reference_id = failed_payment.id) == 0`.
3. **Period Alignment**:
   - `credit_wallets.period == billing_period(payment.created_at)`.
4. **Plan Allocation Accuracy**:
   - `credit_ledger.credits == PLANS.find(p => p.id == payment.plan).monthlyCredits`.

---

## 2. Automated Reconciliation Test

The automated regression suite [`scripts/test-payment-reconciliation.ts`](../../scripts/test-payment-reconciliation.ts) executes these assertions continuously to ensure complete financial and accounting integrity.
