-- Migration: 003_create_creation_jobs.sql
-- Description: Durable PostgreSQL job queue & atomic project aiMetadata merger
-- for Muejam Studio AI Creation Chat background orchestration.

BEGIN;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS "Voice_Studio"."creation_production_jobs" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    job_type TEXT NOT NULL CHECK (job_type IN ('creative_analysis', 'video_production')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (
        status IN (
            'queued',
            'running',
            'completed',
            'failed',
            'cancel_requested',
            'cancelled'
        )
    ),
    execution_mode TEXT NOT NULL DEFAULT 'server_worker',
    idempotency_key TEXT,
    current_step_key TEXT,
    progress_percent NUMERIC NOT NULL DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
    steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    checkpoint_json JSONB,
    result_summary JSONB,
    error_code TEXT,
    error_message TEXT,
    worker_id TEXT,
    worker_lease TIMESTAMP WITH TIME ZONE,
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    started_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_creation_jobs_project_idempotency
    ON "Voice_Studio"."creation_production_jobs"(project_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_creation_jobs_project_created
    ON "Voice_Studio"."creation_production_jobs"(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creation_jobs_user_status
    ON "Voice_Studio"."creation_production_jobs"(user_id, status);

CREATE INDEX IF NOT EXISTS idx_creation_jobs_queue_lease
    ON "Voice_Studio"."creation_production_jobs"(status, worker_lease, created_at ASC);

CREATE OR REPLACE FUNCTION "Voice_Studio".merge_project_ai_metadata_atomic(
    p_project_id UUID,
    p_ai_patch JSONB
) RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_blocks JSONB;
    v_meta JSONB;
    v_merged_analyses JSONB;
    v_new_meta JSONB;
    v_new_blocks JSONB;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(p_project_id::text));

    SELECT blocks_json
      INTO v_blocks
      FROM "Voice_Studio"."projects"
     WHERE id = p_project_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    v_blocks := COALESCE(v_blocks, '{}'::jsonb);
    IF jsonb_typeof(v_blocks) <> 'object' THEN
        v_blocks := '{}'::jsonb;
    END IF;

    v_meta := COALESCE(v_blocks->'aiMetadata', '{}'::jsonb);
    IF jsonb_typeof(v_meta) <> 'object' THEN
        v_meta := '{}'::jsonb;
    END IF;

    v_new_meta := v_meta || COALESCE(p_ai_patch, '{}'::jsonb);

    IF (p_ai_patch ? 'assetAnalyses') AND jsonb_typeof(p_ai_patch->'assetAnalyses') = 'object' THEN
        v_merged_analyses := COALESCE(v_meta->'assetAnalyses', '{}'::jsonb);
        IF jsonb_typeof(v_merged_analyses) <> 'object' THEN
            v_merged_analyses := '{}'::jsonb;
        END IF;
        v_merged_analyses := v_merged_analyses || (p_ai_patch->'assetAnalyses');
        v_new_meta := jsonb_set(v_new_meta, '{assetAnalyses}', v_merged_analyses, true);
    END IF;

    v_new_blocks := jsonb_set(v_blocks, '{aiMetadata}', v_new_meta, true);
    IF COALESCE(v_new_blocks->>'schemaRevision', '') = '' THEN
        v_new_blocks := jsonb_set(v_new_blocks, '{schemaRevision}', '"2.1"'::jsonb, true);
    END IF;
    IF COALESCE(v_new_blocks->>'version', '') = '' THEN
        v_new_blocks := jsonb_set(v_new_blocks, '{version}', '"2.0"'::jsonb, true);
    END IF;

    UPDATE "Voice_Studio"."projects"
       SET blocks_json = v_new_blocks
     WHERE id = p_project_id;

    RETURN TRUE;
END;
$$;

COMMIT;
