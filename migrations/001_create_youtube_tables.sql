-- Migration: 001_create_youtube_tables.sql
-- Description: Create youtube_channels and youtube_publish_jobs tables in Voice_Studio schema
-- Idempotent and version-controlled migration

BEGIN;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Table: Voice_Studio.youtube_channels
-- Stores connected YouTube channels with securely encrypted OAuth refresh/access tokens
CREATE TABLE IF NOT EXISTS "Voice_Studio"."youtube_channels" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    google_account_id TEXT,
    channel_id TEXT NOT NULL,
    channel_title TEXT NOT NULL,
    thumbnail_url TEXT,
    encrypted_refresh_token TEXT NOT NULL,
    encrypted_access_token TEXT,
    token_expiry TIMESTAMP WITH TIME ZONE,
    scope TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_youtube_channels_user_channel UNIQUE (user_id, channel_id)
);

CREATE INDEX IF NOT EXISTS idx_youtube_channels_user_id ON "Voice_Studio"."youtube_channels"(user_id);
CREATE INDEX IF NOT EXISTS idx_youtube_channels_user_active ON "Voice_Studio"."youtube_channels"(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_youtube_channels_channel_id ON "Voice_Studio"."youtube_channels"(channel_id);

-- 2. Table: Voice_Studio.youtube_publish_jobs
-- Tracks asynchronous video publishing lifecycle and outcomes
CREATE TABLE IF NOT EXISTS "Voice_Studio"."youtube_publish_jobs" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE SET NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL,
    youtube_video_id TEXT,
    title TEXT NOT NULL,
    description TEXT,
    tags TEXT[],
    privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (privacy_status IN ('private', 'unlisted', 'public')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploading', 'processing', 'published', 'failed')),
    upload_progress NUMERIC NOT NULL DEFAULT 0 CHECK (upload_progress >= 0 AND upload_progress <= 100),
    error_code TEXT,
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    published_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_youtube_publish_jobs_user_id ON "Voice_Studio"."youtube_publish_jobs"(user_id);
CREATE INDEX IF NOT EXISTS idx_youtube_publish_jobs_project_id ON "Voice_Studio"."youtube_publish_jobs"(project_id);
CREATE INDEX IF NOT EXISTS idx_youtube_publish_jobs_user_status ON "Voice_Studio"."youtube_publish_jobs"(user_id, status);

COMMIT;
