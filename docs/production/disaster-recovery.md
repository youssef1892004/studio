# Muejam Studio — Disaster Recovery & Operational Runbooks

This document specifies the disaster recovery procedures, incident playbooks, data reconciliation, and manual operational workflows.

---

## 1. Stale Reservation Cleanup

### Procedure
- If an external compute node (e.g. DeepSeek or RunPod) crashes mid-request, reserved credits are safely locked.
- The stored function `"Voice_Studio".recover_stale_credit_reservations()` scans for reservations with `status = 'reserved' AND expires_at < NOW()`.
- **Scheduled Invocation Requirement**: A cron scheduler or serverless worker should call `SELECT "Voice_Studio".recover_stale_credit_reservations();` every 5 minutes.

---

## 2. Payment Reconciliation & Webhook Replays

### Webhook Drop Playbook
1. If a customer was charged in Paymob but the webhook was dropped due to network disruption:
2. Retrieve the Paymob Transaction ID from the Paymob Dashboard.
3. Check `"Voice_Studio"."payments"` where `transaction_id = <orderId>`.
4. Update `status = 'successful'`, `paymob_transaction_id = <paymobTxnId>`.
5. Execute the credit grant query for the customer's active period (`YYYY-MM-01`).
6. Insert the corresponding `grant` record in `"Voice_Studio"."credit_ledger"`.

---

## 3. Database Backup & Restore

- **PostgreSQL Database**: Nightly automated logical `pg_dump` snapshots and Point-In-Time Recovery (PITR) WAL archiving.
- **Hasura Metadata**: Version-controlled metadata files tracked under `hasura/metadata`.
- **Wasabi S3 Media**: Multi-zone object storage bucket versioning enabled.
