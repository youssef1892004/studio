# Muejam Studio — Production Monitoring & Alerting Playbook

This document specifies the health monitoring probes, operational telemetry, alert severity conditions, and incident escalation paths.

---

## 1. Health Monitoring Probes

- **Liveness Probe**: `GET /api/health`
  - Expected: HTTP 200 with `{ "status": "ok", "uptime": <n> }`.
  - Alert trigger: HTTP status != 200 or response time > 1,500ms.
- **Readiness Probe**: `GET /api/health/deep`
  - Expected: HTTP 200 with `{ "status": "healthy", "checks": { "database": "healthy" } }`.
  - Alert trigger: HTTP status != 200 or database check returns `unhealthy`.

---

## 2. Actionable Alert Conditions

| Severity | Alert Name | Condition / Metric | Actionable Response |
|---|---|---|---|
| 🚨 **CRITICAL** | **Database Unavailable** | `/api/health/deep` returns 503 / DB check fails | Verify Hasura & PostgreSQL connection pool and restart database instance. |
| 🚨 **CRITICAL** | **Credit Grant Failure** | Paymob callback returns success but ledger grant fails | Query Paymob transaction ID and run reconciliation grant script. |
| 🚨 **CRITICAL** | **Cron Auth Breach Spike**| > 10 unauthorized requests to `/api/internal/cron/*` | Verify WAF rules and rotate `CRON_SECRET`. |
| ⚠️ **WARNING** | **Spike in Stale Reservations**| Stale recovery recovers > 20 reservations in 5 min | Check external compute status (DeepSeek, ElevenLabs, RunPod). |
| ⚠️ **WARNING** | **High Payment Failure Rate** | Payment failure rate > 25% over 1 hour | Check Paymob gateway status and card issuing bank network health. |
| ⚠️ **WARNING** | **Elevated API Latency** | `/api/health/deep` latency > 1,000ms | Inspect Hasura slow query log and active database connections. |
