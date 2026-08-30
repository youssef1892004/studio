# Muejam Studio — End-to-End Production Architecture

This document visualizes the complete end-to-end dataflow sequence of Muejam Studio.

---

## 1. End-to-End User Journey Dataflow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Frontend as Next.js Client (/pricing, /studio)
    participant APIServer as Next.js Server (/api/*)
    participant HasuraDB as PostgreSQL (Voice_Studio)
    participant Compute as AI & Transcription Providers
    participant Paymob as Paymob Payment Gateway

    User->>Frontend: 1. Logs in / Registers
    Frontend->>APIServer: GET /api/user/subscription
    APIServer->>HasuraDB: Fetch active subscription & credit wallet
    HasuraDB-->>Frontend: Returns Free plan (100 Credits)

    User->>Frontend: 2. Requests Video Content Audit
    Frontend->>APIServer: POST /api/ai/content-audit
    APIServer->>HasuraDB: SELECT reserve_credits(10) [Row Lock FOR UPDATE]
    HasuraDB-->>APIServer: Reservation Granted (ID: res_123)
    APIServer->>Compute: Invoke DeepSeek V4 Pro
    Compute-->>APIServer: DeepSeek Analysis JSON + Usage Tokens
    APIServer->>HasuraDB: SELECT settle_credits(res_123, 10)
    APIServer->>HasuraDB: INSERT INTO ai_usage (tokens, cost_usd)
    APIServer-->>Frontend: Return AI Feedback Report

    User->>Frontend: 3. Runs out of credits -> Clicks Upgrade
    Frontend->>APIServer: POST /api/payments/paymob (plan_id: 'creator')
    APIServer->>HasuraDB: Authoritative price lookup -> INSERT INTO payments (pending)
    APIServer->>Paymob: Create Order & Payment Key
    Paymob-->>Frontend: Redirect to Payment Form / Iframe
    User->>Paymob: Submits 3D-Secure Payment
    Paymob->>APIServer: POST /api/payments/paymob-callback (HMAC verified)
    APIServer->>HasuraDB: UPDATE payments (successful) -> UPSERT credit_wallets (2,500 Credits)
    APIServer->>HasuraDB: INSERT INTO credit_ledger (type: grant)
    APIServer-->>Paymob: 200 OK
    Frontend->>APIServer: GET /api/usage
    APIServer-->>Frontend: Updated Balance: 2,490 Credits Available
```
