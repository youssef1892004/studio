# Muejam Studio — Structured Observability & Telemetry

This document outlines the logging taxonomy, error boundaries, telemetry recording, and health check monitoring.

---

## 1. Structured Event Taxonomy

Critical system events are tagged and formatted consistently in server stdout/stderr logs:

| Event Tag | Description | Payload Data |
|---|---|---|
| `[AUTH_FAILURE]` | Failed JWT verification or missing Bearer token | Endpoint, IP |
| `[CREDIT_RESERVE]` | Atomic credit reservation initiated | `user_id`, `operation`, `credits`, `reservation_id` |
| `[CREDIT_SETTLE]` | Successful operation settlement | `reservation_id`, `final_credits`, `metadata` |
| `[CREDIT_RELEASE]` | Operation failed / credits released | `reservation_id`, `reason` |
| `[AI_USAGE_RECORDED]` | DeepSeek telemetry recorded in Hasura | `user_id`, `operation`, `tokens`, `cost_usd` |
| `[TRANSCRIPTION_JOB]` | RunPod / Kimi job submitted & completed | `jobId`, `provider`, `durationSeconds` |
| `[VOICE_GENERATION]` | ElevenLabs generation completed & saved | `user_id`, `charCount`, `assetId` |
| `[PAYMENT_CALLBACK]` | Paymob webhook received & verified | `transaction_id`, `order_id`, `status` |
| `[SUBSCRIPTION_GRANT]`| Monthly credits granted upon payment | `user_id`, `plan`, `monthly_credits` |

---

## 2. Telemetry Privacy & Data Protection

- **Internal Cost Telemetry**: DeepSeek USD token costs are stored internally in `"Voice_Studio"."ai_usage"` for unit economics accounting.
- **Normal User Privacy**: Provider USD costs, raw token counts, and internal API keys are strictly filtered out of client-facing responses.
- **Sensitive Key Redaction**: Error handlers strip Authorization headers and secret tokens from logged error messages.

---

## 3. Health Checks & Uptime Probing

- **`GET /api/health`** (Liveness Probe):
  - Returns `{ status: "ok", uptime: <seconds>, timestamp: "<iso>", version: "1.0.0" }`.
- **`GET /api/health/deep`** (Readiness Probe):
  - Queries Hasura/PostgreSQL and measures roundtrip query latency in milliseconds.
  - Returns HTTP 200 with `{ status: "healthy", latencyMs: <n>, checks: { database: "healthy" } }`.
