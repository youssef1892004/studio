# Muejam Studio — Production Operations, Security & Reliability Guide

Welcome to the central operations, architecture, and production readiness guide for **Muejam Studio**.

---

## 1. System Architecture Overview

Muejam Studio is a scalable SaaS video and audio production platform built on Next.js, PostgreSQL/Hasura, Wasabi S3 object storage, and external AI/transcription compute nodes.

```mermaid
graph TD
    Client[Web Browser / Next.js Client] --> AppServer[Next.js App Server]
    AppServer --> HasuraDB[PostgreSQL & Hasura GraphQL Engine]
    AppServer --> WasabiS3[Wasabi S3 Object Storage]
    AppServer --> PaymobGW[Paymob Payment Gateway]
    AppServer --> DeepSeek[DeepSeek V4 Pro API]
    AppServer --> ElevenLabs[ElevenLabs Voice API]
    AppServer --> RunPod[RunPod Whisper GPU Cluster]
    AppServer --> Kimi[Wasabi Async Transcription Engine]
```

---

## 2. Production Documentation Package Index

The complete operations, security, and disaster recovery specifications are organized in this directory:

- [**Security Audit & Findings**](security-audit.md): Security analysis of authentication, authorization, rate limiting, and secrets.
- [**API Security Model**](api-security.md): Route categorization, ownership verification, validation rules, and provider matrix.
- [**File & Media Security**](file-media-security.md): Upload safeguards, MIME verification, FFmpeg child_process isolation, and SSRF prevention.
- [**Structured Observability**](observability.md): Standardized logging taxonomy, error handling boundaries, and health check endpoints.
- [**Deployment & Infrastructure**](deployment.md): Next.js build requirements, environment variables, startup order, and container setup.
- [**Disaster Recovery & Incident Playbooks**](disaster-recovery.md): Data recovery, stale reservation cleanup, payment reconciliation, and rollback.
- [**End-to-End Architecture**](e2e-architecture.md): Complete dataflow sequence from authentication and credit consumption to checkout and renewal.
- [**Production Readiness Report**](production-readiness-report.md): Formal audit report with findings, severity classifications, and production readiness verdict.

---

## 3. Health & Monitoring Endpoints

- **Fast Liveness Check**: `GET /api/health`
  - Returns `200 OK` with `status: 'ok'`, `uptime`, `timestamp`, and `version`.
  - Zero external dependency calls; safe for ingress and load-balancer probes.
- **Deep Readiness Check**: `GET /api/health/deep`
  - Tests PostgreSQL/Hasura connectivity and reports database latency.
  - Returns `200 OK` when healthy, `503 Service Unavailable` when degraded.

---

## 4. Master Verification Suites

To verify platform stability, security, and billing integrity:

```bash
# Type-check
npx tsc --noEmit

# End-to-End Production User Journey Suite
npx tsx scripts/test-production-e2e.ts

# Production Security & Abuse Protection Suite
npx tsx scripts/test-production-security.ts

# Master Subscription Lifecycle Suite
npx tsx scripts/test-subscription-lifecycle.ts

# Concurrency & Idempotency Suite
npx tsx scripts/test-concurrency-idempotency.ts
```
