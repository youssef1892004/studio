# Muejam Studio — Production Launch Execution Runbook (Sprint الأخير)

This document provides the definitive operational blueprint to transition **Muejam Studio v1.0** from Technical Readiness to Live Production Operation.

---

## 1. Production Environment Configuration (`.env.production`)

Refer to [`.env.production.example`](../../.env.production.example) for exact variable keys.

### Pre-Flight Secrets Checklist
- [ ] **Paymob Live Credentials**: Replace Sandbox keys with Live `PAYMOB_API_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_ID`, and `PAYMOB_IFRAME_ID`.
- [ ] **Cron Authorization**: Set a secure 32+ character random string for `CRON_SECRET`.
- [ ] **Database Connection**: Set production `HASURA_GRAPHQL_URL` and `HASURA_ADMIN_SECRET`.
- [ ] **Wasabi Bucket**: Ensure production bucket `AWS_S3_BUCKET_NAME` is configured with private ACL and CORS settings.
- [ ] **AI Provider Keys**: Configure live `DEEPSEEK_API_KEY`, `ELEVENLABS_API_KEY`, and `RUNPOD_API_KEY`.
- [ ] **Client Bundle Verification**: Ensure no sensitive keys (`AWS_SECRET_ACCESS_KEY`, `PAYMOB_API_KEY`, `HASURA_ADMIN_SECRET`) are prefixed with `NEXT_PUBLIC_`.

---

## 2. Setting Up the Production Cron Scheduler

The internal recovery route is ready at `/api/internal/cron/recover-reservations`. It must be invoked on a 5-minute recurring schedule by your production scheduler:

### Cron Schedule Specification
- **URL**: `https://studio.muejam.com/api/internal/cron/recover-reservations`
- **Method**: `POST`
- **Frequency**: Every 5 Minutes (`*/5 * * * *`)
- **Headers**:
  ```http
  Authorization: Bearer <CRON_SECRET>
  Content-Type: application/json
  ```

### Verification Command (cURL)
```bash
curl -X POST https://studio.muejam.com/api/internal/cron/recover-reservations \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -H "Content-Type: application/json"
```
**Expected Response**:
```json
{
  "status": "ok",
  "recovered": 0,
  "duration_ms": 35,
  "timestamp": "2026-08-30T11:00:00.000Z"
}
```

---

## 3. Real Paymob Production Verification Checklist

Execute this live smoke test sequence after swapping credentials to Live mode:

```mermaid
graph TD
    Pricing[1. Select Plan on /pricing] --> Checkout[2. Submit Details on /checkout]
    Checkout --> Paymob[3. Complete 3D-Secure Payment]
    Paymob --> Callback[4. Paymob Sends Webhook to /api/payments/paymob-callback]
    Callback --> HMAC[5. Server Verifies HMAC SHA512 Signature]
    HMAC --> Status[6. Update Voice_Studio.payments status=successful]
    Status --> Wallet[7. Upsert Voice_Studio.credit_wallets with Tier Credits]
    Wallet --> Ledger[8. Insert Voice_Studio.credit_ledger entry_type=grant]
    Ledger --> Studio[9. Return to Studio with Active Credits]
```

### Live Test Scenarios
1. **Successful Payment**: Complete a real 150 EGP payment -> Verify 1,000 monthly credits granted, ledger record created, and `/subscription` shows active plan.
2. **Failed Payment**: Attempt transaction with invalid test card -> Verify payment recorded as `failed`, zero credits granted, and user remains on Free plan.
3. **Duplicate Webhook**: Replay Paymob webhook -> Verify server returns `200 OK` as an idempotent no-op without double-crediting.
4. **Cross-User Isolation**: Verify User A's transaction never mutates User B's credit wallet.

---

## 4. Database Backup & Disaster Recovery Drill

### A. Nightly Backup Command (PostgreSQL)
```bash
pg_dump -h <DB_HOST> -U <DB_USER> -d <DB_NAME> -n "Voice_Studio" -F c -b -v -f /backups/muejam_backup_$(date +%Y%m%d_%H%M%S).dump
```

### B. Recovery Drill Steps
1. Restore dump file to a staging/recovery instance:
   ```bash
   pg_restore -h <STAGING_HOST> -U <DB_USER> -d <STAGING_DB> -v /backups/muejam_backup_latest.dump
   ```
2. Run data integrity verification queries:
   - Check user count: `SELECT COUNT(*) FROM "Voice_Studio"."credit_wallets";`
   - Check financial ledger consistency: `SELECT SUM(credits) FROM "Voice_Studio"."credit_ledger" WHERE entry_type = 'grant';`
   - Check active subscriptions: `SELECT COUNT(*) FROM "Voice_Studio"."subscriptions" WHERE active = true;`

---

## 5. Production Health Monitoring & Alerts

### Endpoints
- **Liveness**: `GET /api/health` -> Fast status check for ingress/load balancer.
- **Readiness**: `GET /api/health/deep` -> Verifies database latency and connectivity.

### Alert Configuration Matrix
| Alert Level | Trigger Condition | Automated Action | Team Response |
|---|---|---|---|
| 🚨 **CRITICAL** | `/api/health/deep` returns 503 for 2 consecutive checks | Trigger PagerDuty / Telegram Alert | Check PostgreSQL connection pool and Hasura container health. |
| 🚨 **CRITICAL** | Successful payment in `payments` but 0 grants in `credit_ledger` | Trigger Discord/Slack billing webhook | Execute manual grant reconciliation script. |
| 🚨 **CRITICAL** | > 10 unauthorized requests to `/api/internal/cron/*` in 5 min | Webhook alert | Check IP source and rotate `CRON_SECRET`. |
| ⚠️ **WARNING** | Stale reservation cleanup recovers > 20 reservations in 5 min | Slack notification | Check RunPod / ElevenLabs compute node latency. |
| ⚠️ **WARNING** | Payment failure rate > 25% over 1 hour | Slack notification | Check Paymob bank processing network status. |

---

## 6. Official Business Rules Decision Matrix

The following commercial policies are codified as the official standard for **Muejam Studio v1.0 Launch**:

| Business Rule | Canonical Production Policy | Implementation Reference |
|---|---|---|
| **Credit Rollover** | **No Rollover** (Unused credits expire at end of month) | Reset at start of new calendar period (`YYYY-MM-01`). |
| **Monthly Reset** | **1st of Each Month** (`YYYY-MM-01`) | [`src/server/billing/billing-period.ts`](../../src/server/billing/billing-period.ts) |
| **Plan Upgrades** | **Immediate Full Tier Allocation** | Full monthly credits granted upon payment; period extended by 30 days. |
| **Plan Downgrades** | **End-of-Period** | User retains active credits and tier features until `end_date`. |
| **Proration** | **None in v1.0** (Standard tier price charged upon upgrade) | Documented as future enhancement. |
| **Renewal Policy** | **Manual / User-Triggered in v1.0** | Automatic card rebilling scheduled for future Paymob tokenization phase. |
| **Grace Period** | **End-of-Month Access** | Subscription reverts to default `FREE` (100 credits) on subsequent period. |
| **Business Plan** | **Custom Allocations Preserved** (e.g. 25,000+ Credits) | Row locking in `reserve_credits` preserves custom `monthly_credits`. |

---

## 7. Launch Candidate (LC) Final Verification Gate

Before enabling production DNS traffic:

```bash
# 1. Type Safety Gate
npx tsc --noEmit

# 2. Master Launch Readiness Test Gate
npx tsx scripts/test-launch-readiness.ts

# 3. Master Subscription Lifecycle Suite
npx tsx scripts/test-subscription-lifecycle.ts
```

**Status**: **ALL TESTS PASSED — READY FOR LIVE TRAFFIC** 🚀
