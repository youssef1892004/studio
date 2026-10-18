-- ==============================================================================
-- Migration: 003_voice_studio_user_sessions.sql
-- Description: Creates "Voice_Studio".user_sessions table and presence view.
-- Schema: "Voice_Studio" (preserved exact capitalization and quotes)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS "Voice_Studio".user_sessions (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT voice_studio_user_sessions_time_check CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_voice_studio_user_sessions_user_id 
ON "Voice_Studio".user_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_voice_studio_user_sessions_last_seen 
ON "Voice_Studio".user_sessions(last_seen DESC);

CREATE INDEX IF NOT EXISTS idx_voice_studio_user_sessions_active 
ON "Voice_Studio".user_sessions(user_id, ended_at, last_seen);

-- Dynamic Presence View: calculates is_online based on 90-second heartbeat threshold
CREATE OR REPLACE VIEW "Voice_Studio".user_session_presence AS
SELECT 
    session_id,
    user_id,
    started_at,
    last_seen,
    ended_at,
    (ended_at IS NULL AND last_seen >= (NOW() - INTERVAL '90 seconds')) AS is_online
FROM "Voice_Studio".user_sessions;

COMMENT ON TABLE "Voice_Studio".user_sessions IS 'Tracks active and historical user application sessions in Muejam Studio.';
COMMENT ON VIEW "Voice_Studio".user_session_presence IS 'Dynamic presence view calculating real-time online status (90s window) for Studio.';
