-- Migration: 002_create_ai_generation_jobs.sql
-- Description: Create ai_generation_jobs and ai_generation_outputs tables in Voice_Studio schema
-- Provides persistent background generation tracking, intermediate outputs, and durable job history
-- Idempotent and version-controlled

BEGIN;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Table: Voice_Studio.ai_generation_jobs
-- Tracks full lifecycle of AI video director generations, current stage, progress, prompt, and results
CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_generation_jobs" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'ai_director',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (
        status IN (
            'queued',
            'running',
            'waiting_provider',
            'saving',
            'completed',
            'partial',
            'failed',
            'cancel_requested',
            'cancelled'
        )
    ),
    stage TEXT NOT NULL DEFAULT 'understanding',
    stage_label TEXT NOT NULL DEFAULT 'فهم فكرة الفيديو',
    progress NUMERIC NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    prompt TEXT NOT NULL,
    configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
    result JSONB,
    error_code TEXT,
    error_message TEXT,
    worker_id TEXT,
    worker_lease TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    started_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_project_id ON "Voice_Studio"."ai_generation_jobs"(project_id);
CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_user_id ON "Voice_Studio"."ai_generation_jobs"(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_status ON "Voice_Studio"."ai_generation_jobs"(status);
CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_created_at ON "Voice_Studio"."ai_generation_jobs"(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_project_created ON "Voice_Studio"."ai_generation_jobs"(project_id, created_at DESC);

-- 2. Table: Voice_Studio.ai_generation_outputs
-- Stores discrete media outputs (Wasabi S3 voiceover MP3s, generated images, motion scene blueprints)
CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_generation_outputs" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID NOT NULL REFERENCES "Voice_Studio"."ai_generation_jobs"(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
    output_type TEXT NOT NULL CHECK (
        output_type IN (
            'narration_audio',
            'motion_document',
            'generated_image',
            'scene_manifest',
            'timeline_bundle',
            'other'
        )
    ),
    s3_key TEXT,
    storage_url TEXT,
    canonical_asset_id UUID,
    media_metadata JSONB DEFAULT '{}'::jsonb,
    duration NUMERIC,
    dimensions JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_generation_outputs_job_id ON "Voice_Studio"."ai_generation_outputs"(job_id);
CREATE INDEX IF NOT EXISTS idx_ai_generation_outputs_project_id ON "Voice_Studio"."ai_generation_outputs"(project_id);
CREATE INDEX IF NOT EXISTS idx_ai_generation_outputs_type ON "Voice_Studio"."ai_generation_outputs"(output_type);

COMMIT;

