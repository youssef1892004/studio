-- ==============================================================================
-- Migration: 004_rollback.sql
-- Description: Complete idempotent rollback script for user activity tracking.
-- ==============================================================================

-- 1. Drop Views
DROP VIEW IF EXISTS "Voice_Studio".user_session_presence CASCADE;
DROP VIEW IF EXISTS libaray.user_session_presence CASCADE;

-- 2. Drop Tables
DROP TABLE IF EXISTS "Voice_Studio".user_sessions CASCADE;
DROP TABLE IF EXISTS libaray.user_sessions CASCADE;
DROP TABLE IF EXISTS auth.user_activity CASCADE;

-- 3. Drop Triggers & Functions
DROP FUNCTION IF EXISTS auth.set_user_activity_updated_at() CASCADE;
