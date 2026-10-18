-- ==============================================================================
-- Migration: 002_libaray_user_sessions.sql
-- Description: Creates libaray.user_sessions table and presence view.
-- Schema: libaray (preserved exact schema name)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS libaray.user_sessions (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT libaray_user_sessions_time_check CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_libaray_user_sessions_user_id 
ON libaray.user_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_libaray_user_sessions_last_seen 
ON libaray.user_sessions(last_seen DESC);

CREATE INDEX IF NOT EXISTS idx_libaray_user_sessions_active 
ON libaray.user_sessions(user_id, ended_at, last_seen);

-- Dynamic Presence View: calculates is_online based on 90-second heartbeat threshold
CREATE OR REPLACE VIEW libaray.user_session_presence AS
SELECT 
    session_id,
    user_id,
    started_at,
    last_seen,
    ended_at,
    (ended_at IS NULL AND last_seen >= (NOW() - INTERVAL '90 seconds')) AS is_online
FROM libaray.user_sessions;

COMMENT ON TABLE libaray.user_sessions IS 'Tracks active and historical user application sessions in Muejam Library.';
COMMENT ON VIEW libaray.user_session_presence IS 'Dynamic presence view calculating real-time online status (90s window) for Library.';
