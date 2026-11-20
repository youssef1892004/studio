-- Muejam Studio — Persistent Idempotency & Plan Cache for AI Creative Brain
-- Prevents duplicate DeepSeek V4 Pro generation calls and duplicate billing across
-- double-clicks, simultaneous HTTP requests, retries, refreshes, and multiple instances.

CREATE TABLE IF NOT EXISTS "Voice_Studio"."creative_plan_requests" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  request_fingerprint TEXT NOT NULL,
  user_id UUID NOT NULL,
  project_id UUID,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed')),
  revision_number INT NOT NULL DEFAULT 1,
  is_explicit_regeneration BOOLEAN NOT NULL DEFAULT FALSE,
  plan_json JSONB,
  validation_json JSONB,
  telemetry_json JSONB,
  error_code TEXT,
  error_message TEXT,
  lease_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '12 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_creative_plan_req_cache_lookup
  ON "Voice_Studio"."creative_plan_requests" (user_id, request_fingerprint, completed_at DESC)
  WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_creative_plan_req_active_lookup
  ON "Voice_Studio"."creative_plan_requests" (user_id, request_fingerprint, updated_at DESC)
  WHERE status = 'running';
