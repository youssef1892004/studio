# Muejam Studio — Deployment & Infrastructure Specification

This document details the build process, environment configuration, startup sequence, and runtime container architecture.

---

## 1. Build & Compilation Verification

The application is built and compiled using standard Next.js and TypeScript pipelines:

```bash
# Type Safety Verification
npx tsc --noEmit

# Production Build
npm run build
```

---

## 2. Environment Configuration Matrix

The following environment variables are required for a production deployment:

### Application & Authentication
- `INTERNAL_APP_URL`: Base application URL (e.g. `https://studio.muejam.com`).
- `HASURA_GRAPHQL_JWT_SECRET`: JSON object containing secret key and algorithm (`{"type":"HS256","key":"..."}`).

### Database & Hasura
- `HASURA_GRAPHQL_URL`: Hasura GraphQL endpoint (e.g. `https://graphql.muejam.com/v1/graphql`).
- `HASURA_ADMIN_SECRET`: Hasura admin secret key.
- `NEXT_PUBLIC_HASURA_GRAPHQL_URL`: Public Hasura endpoint for client subscriptions.

### Payment Gateway (Paymob)
- `PAYMOB_API_KEY`: Paymob server API authentication key.
- `PAYMOB_HMAC_SECRET`: SHA512 secret for callback signature verification.
- `PAYMOB_INTEGRATION_ID`: Paymob Credit Card integration ID.
- `PAYMOB_WALLET_INTEGRATION_ID`: Paymob Mobile Wallet integration ID.
- `PAYMOB_IFRAME_ID`: Paymob payment iframe ID.

### Storage (Wasabi S3)
- `AWS_ACCESS_KEY_ID`: Wasabi access key ID.
- `AWS_SECRET_ACCESS_KEY`: Wasabi secret access key.
- `AWS_S3_BUCKET_NAME`: Target S3 bucket name (e.g. `voicestudio`).
- `AWS_REGION`: Wasabi bucket region (e.g. `eu-south-1`).
- `AWS_S3_ENDPOINT`: Wasabi endpoint URL (`https://s3.eu-south-1.wasabisys.com`).

### Compute Providers
- `DEEPSEEK_API_KEY`: DeepSeek API key for AI text generation.
- `DEEPSEEK_MODEL`: Model identifier (e.g. `deepseek-v4-pro`).
- `ELEVENLABS_API_KEY`: ElevenLabs API key for voice generation.
- `RUNPOD_API_KEY`: RunPod API key for GPU transcription.
- `RUNPOD_ENDPOINT_URL`: RunPod serverless transcription endpoint.

---

## 3. Container & Process Lifecycle

1. **Database Migrations**: Execute PostgreSQL migration scripts ([`scripts/setup-credits-system.js`](../../scripts/setup-credits-system.js)) before application boot.
2. **Next.js Server**: Starts via `npm run start` on port 3000.
3. **Ingress Probes**:
   - Liveness Probe: `GET /api/health`
   - Readiness Probe: `GET /api/health/deep`
