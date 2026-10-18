# Muejam Platform: User Activity Tracking & LTS System Updates Documentation

**Document Version:** 1.0.0 (LTS)  
**Last Updated:** October 2026  
**Audience:** Frontend Engineers, Backend/Platform Engineers, Database Administrators, Security & DevOps  

---

## 1. Overview & Architecture Summary

This document provides complete technical documentation for the two major system enhancements recently implemented in Muejam Studio:

1. **Multi-Schema User Activity Tracking System**: A unified, cross-product user session, presence, and account status tracking architecture spanning the `auth`, `libaray`, and `"Voice_Studio"` PostgreSQL schemas without schema pollution.
2. **LTS Core Engine, Media Pipeline & Security Hardening**: Critical stability, memory lifecycle, audio-video synchronization, codec compliance, RTL typography, and threat-prevention updates across the video rendering engine.

```mermaid
graph TD
    Client[Browser / Studio Client] -->|Login Tracking| AuthAPI[POST /api/auth/token]
    Client -->|Heartbeat / Ping| SessionAPI[POST /api/session/heartbeat]
    Client -->|Explicit Logout| LogoutAPI[POST /api/auth/logout]
    
    AuthAPI -->|Upsert User Status| AuthSchema[(auth.user_activity)]
    SessionAPI -->|Record Session| StudioSchema[("Voice_Studio".user_sessions)]
    SessionAPI -->|Record Session| LibrarySchema[(libaray.user_sessions)]
    
    StudioSchema --> StudioPresence[("Voice_Studio".user_presence View)]
    LibrarySchema --> LibraryPresence[(libaray.user_presence View)]
    
    Admin[Admin Dashboard] -->|Cross-Schema Query| Hasura[Hasura GraphQL Engine]
    Hasura --> AuthSchema
    Hasura --> StudioPresence
    Hasura --> LibraryPresence
```

---

## 2. Multi-Schema User Activity Tracking

### 2.1 Database Schema Architecture

The platform strictly isolates product concerns across designated PostgreSQL schemas:

| Schema Name | Purpose | Tracking Entities |
| :--- | :--- | :--- |
| `auth` | Nhost Identity & Authentication | `auth.users`, `auth.user_activity` |
| `libaray` | Muejam Library Content & Media | `libaray.user_sessions`, `libaray.user_presence` |
| `"Voice_Studio"` | Muejam Studio Video Creation Engine | `"Voice_Studio".user_sessions`, `"Voice_Studio".user_presence` |
| `public` | Shared General Utilities | **0 tracking objects** (strictly isolated) |

---

### 2.2 Table & View Definitions

#### `auth.user_activity`
Tracks account lifecycle, suspension status, and the most recent product accessed:
```sql
CREATE TABLE IF NOT EXISTS auth.user_activity (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_product TEXT NOT NULL CHECK (last_login_product IN ('studio', 'library')),
    account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

#### `"Voice_Studio".user_sessions` & `libaray.user_sessions`
Records individual browser/product sessions and keep-alive heartbeats:
```sql
CREATE TABLE IF NOT EXISTS "Voice_Studio".user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    user_agent TEXT,
    ip_address TEXT
);
CREATE INDEX IF NOT EXISTS idx_voice_studio_user_sessions_lookup 
ON "Voice_Studio".user_sessions (user_id, last_seen) WHERE ended_at IS NULL;
```

#### Dynamic Presence Views (`user_presence`)
Presence is evaluated dynamically via SQL views without running costly background cron pollers:
```sql
CREATE OR REPLACE VIEW "Voice_Studio".user_presence AS
SELECT 
    user_id,
    bool_or(
        ended_at IS NULL AND (NOW() - last_seen) <= INTERVAL '90 seconds'
    ) AS is_online,
    MAX(last_seen) AS last_seen
FROM "Voice_Studio".user_sessions
GROUP BY user_id;
```

---

### 2.3 API Endpoints & Server-Side Tracking

#### 1. Login Tracking (`POST /api/auth/token`)
When a user exchanges credentials or authenticates via Nhost/JWT:
- Updates `auth.user_activity` with `last_login_product = 'studio' | 'library'`.
- Sets `last_login_at = NOW()`.
- Validates that `account_status != 'suspended'`.

#### 2. Session Heartbeat (`POST /api/session/heartbeat`)
Client sends periodic pings (every 30 to 45 seconds):
- **Request Body**: `{ "product": "studio" | "library", "sessionId": "UUID" }`
- **Response**: `{ "success": true, "isOnline": true }`
- **Suspension Enforcement**: If the account is marked `suspended`, the API returns `403 Forbidden` and terminates the session.

#### 3. Explicit Termination (`POST /api/auth/logout`)
On user logout:
- Sets `ended_at = NOW()` on the active session row in the appropriate schema.
- Immediately causes `is_online` to compute to `false`.

---

### 2.4 Client-Side Integration

#### Heartbeat Hook (`useHeartbeat`)
Located in `src/hooks/useHeartbeat.ts`:
- Automatically triggers a heartbeat every 30 seconds while the window is active.
- Emits immediate visibility pings when the browser tab transitions from hidden to active.
- Safely cleans up intervals upon unmount to eliminate memory leaks.

#### Session Tracker Component (`SessionTracker`)
Mounted globally in `src/components/ClientLayout.tsx`:
```tsx
import { SessionTracker } from '@/components/SessionTracker';

export function ClientLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SessionTracker product="studio" />
      {children}
    </>
  );
}
```

---

### 2.5 Administrative Suspension Cascade

When an administrator updates `account_status = 'suspended'` in `auth.user_activity`:
1. Database triggers or administrative mutations immediately set `ended_at = NOW()` across all active sessions in `"Voice_Studio".user_sessions` and `libaray.user_sessions`.
2. All subsequent session requests from that `user_id` are blocked with `403 Forbidden`.
3. Presence immediately reflects `is_online = false`.

---

## 3. Core Engine, Video Pipeline & Stability Updates (LTS)

### 3.1 Rate Limiter Memory Safety (`src/lib/rate-limiter.ts`)
* **Problem**: In-memory rate limiting `Map` grew without bound under high-volume scanning or distributed requests, risking Node.js process Out-of-Memory (OOM).
* **Fix**:
  1. Implemented a 5-minute background TTL eviction loop utilizing `cleanupTimer.unref()` so tests and serverless routines do not hang.
  2. Enforced a hard capacity ceiling (`MAX_STORE_SIZE = 10,000`). If exceeded, expired items are purged immediately; if still full, the oldest 10% of entries are evicted in FIFO order.

### 3.2 Audio-Video Synchronization & 48 kHz Standard (`src/lib/composition/audio-pipeline.ts`)
* **Problem**: The media engine defaulted to $44,100\text{ Hz}$ audio. At $24\text{ fps}$ (cinema standard), $\frac{44100}{24} = 1837.5$ samples/frame. This fractional $0.5$ sample/frame caused cumulative audio-video lip-sync drift of $\approx 163\text{ ms}$ over 10 minutes.
* **Fix**:
  1. Standardized default audio sample rate to **$48,000\text{ Hz}$**, which divides into exact integers across all standard video frame rates:
     $$\text{24 fps} \rightarrow 2,000 \text{ samples} \quad|\quad \text{25 fps} \rightarrow 1,920 \text{ samples}$$
     $$\text{30 fps} \rightarrow 1,600 \text{ samples} \quad|\quad \text{60 fps} \rightarrow 800 \text{ samples}$$
  2. Implemented absolute integer sample-index timestamping:
     $$t_i = \text{round}\left( \frac{i \times 10^6}{f_s} \right)\,\mu\text{s}$$
     Eliminates cumulative floating-point calculation drift.

### 3.3 ISO/IEC 14496-3 AAC AudioSpecificConfig (`src/lib/composition/trusted-mp4-muxer.ts`)
* **Problem**: The MP4 muxer generated hardcoded sample-rate indices, causing hardware decoders to reject AAC streams or pitch-shift audio.
* **Fix**: Integrated the full ISO/IEC 14496-3 Table 1.16 4-bit `samplingFrequencyIndex` lookup table covering all 13 official sample rates from $96\text{ kHz}$ down to $7.35\text{ kHz}$.

### 3.4 Download Blob Revocation Race Condition (`downloadBlob.ts`)
* **Problem**: Calling `URL.revokeObjectURL(url)` immediately after `a.click()` terminated client blob streaming before the browser download manager could spool large video exports (50MB–500MB).
* **Fix**: Defer blob revocation by 15 seconds (`setTimeout(..., 15000)`), guaranteeing uninterrupted file saving.

### 3.5 Subtitle Layout & Arabic RTL Visual Weighting (`src/lib/subtitleLayout.ts`)
* **Problem**: Standard character count line-splitting caused Arabic text to overflow bounding boxes due to expansive cursive ligatures.
* **Fix**: Formulated visual weight equation $W(S) = \sum w(c)$, assigning $1.25\times$ weight to Arabic unicode characters ($\text{U+0600}$ to $\text{U+06FF}$) compared to standard ASCII, perfectly aligning Arabic line wraps with design constraints.
* Guarded `calculateResponsiveFontSize` against non-positive container heights ($H_C \le 0$).

### 3.6 Deterministic Layer IDs (`src/lib/timeline-adapters.ts`)
* **Problem**: Auto-generated layers used non-deterministic `uuidv4().slice(0, 8)` suffixes. Every state update generated new IDs, triggering React infinite re-render loops and auto-save thrashing.
* **Fix**: Replaced random suffixes with deterministic monotonic indices (`visual-layer-${vIndex}`, `audio-layer-${aIndex}`).

### 3.7 Upload Security & SSRF Defense-in-Depth (`src/app/api/upload/route.ts`)
* **SSRF Protection**: URL ingestion validates IP addresses and blocks loopback (`127.0.0.0/8`, `::1`), private networks (RFC 1918), and Cloud Provider metadata services (`169.254.169.254`).
* **Authoritative MIME Enforcement**: Uploaded file extensions are derived from verified MIME types (`video/mp4` $\rightarrow$ `.mp4`), preventing executable file masquerading.

---

## 4. Verification & Testing Reference

All updates are accompanied by automated verification test scripts located in `scripts/`:

| Test Script | Target Domain | Status |
| :--- | :--- | :--- |
| `node scripts/test-all-recent-updates.js` | Rate Limiter, A/V Math, ASC Bitstream, Typography, SSRF, MIME | **30 / 30 Passed** |
| `node scripts/test-user-activity-tracking.js` | Multi-Schema Database Presence, Heartbeats, Suspension, Isolation | **13 / 13 Passed** |
| `node scripts/verify-lts-core-integrity.js` | Core Invariants, Integer Divisibility, Memory Bounding | **8 / 8 Passed** |

---

## 5. Maintenance & Operational Guidelines

1. **Database Migrations**: When altering schemas, never add user tracking tables to `public`. Always target `auth`, `libaray`, or `"Voice_Studio"` respectively.
2. **Video Export Profiles**: Always preserve `audioSampleRate: 48000` in export renderers to guarantee zero A/V drift.
3. **Admin Secret Handling**: In development or serverless routes, rely on `getHasuraConfig()` to properly resolve environment variables with fallback protection.
