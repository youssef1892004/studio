# Muejam Studio — API Security & Provider Matrix

This document provides the security categorization and provider matrix for all production API routes under `src/app/api/`.

---

## 1. Route Classification Matrix

| Route | Category | Auth Method | Rate Limited | Credit Governed | External Provider Cost |
|---|---|---|---|---|---|
| `GET /api/health` | **PUBLIC** | None | No | No | None |
| `GET /api/health/deep` | **PUBLIC** | None | Yes | No | Low (Hasura Query) |
| `POST /api/ai/content-audit` | **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (10 Credits) | DeepSeek V4 Pro |
| `POST /api/ai/analyze-transcript`| **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (10 Credits) | DeepSeek V4 Pro |
| `POST /api/ai/rewrite-script` | **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (10 Credits) | DeepSeek V4 Pro |
| `POST /api/ai/chat` | **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (5 Credits) | DeepSeek V4 Pro |
| `POST /api/transcript` | **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (10 Credits/min) | RunPod / Kimi |
| `POST /api/voice/generate` | **AUTHENTICATED** | `getUserId(req)` | Yes | Yes (1 Credit/10 chars)| ElevenLabs |
| `POST /api/payments/paymob` | **AUTHENTICATED** | `getUserId(req)` | Yes | No (Creation) | Paymob Gateway |
| `POST /api/payments/paymob-callback`| **WEBHOOK** | HMAC SHA512 | No | Grants Credits | Paymob Webhook |
| `GET /api/usage` | **AUTHENTICATED** | `getUserId(req)` | Yes | No | None |
| `GET /api/usage/history` | **AUTHENTICATED** | `getUserId(req)` | Yes | No | None |
| `GET /api/user/subscription` | **AUTHENTICATED** | `getUserId(req)` | Yes | No | None |
| `GET /api/asset-proxy` | **AUTHENTICATED/INTERNAL**| URL Validation | Yes | No | Wasabi S3 |

---

## 2. API Input Validation & Sanitization

- **UUID Validation**: All UUID parameters are parsed and cast safely (e.g. `$userId::uuid` in PostgreSQL queries).
- **String & Length Constraints**: Script text for voice generation is normalized and constrained against huge payloads.
- **Duration Pre-flight Check**: Transcription requests calculate estimated duration from metadata or formData before invoking GPU nodes.
- **Error Normalization**: External provider error responses (HTML 502s, Cloudflare pages, raw stack traces) are caught, sanitized, and normalized before returning to clients.
