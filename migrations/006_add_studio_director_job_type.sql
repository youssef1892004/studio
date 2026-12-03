-- Migration: 006_add_studio_director_job_type.sql
-- Description: Safely extend Voice_Studio.creation_production_jobs.job_type CHECK constraint
--              to allow 'studio_director_generation' alongside 'creative_analysis' and 'video_production'.
-- Safety:
--   - Additive, idempotent, and repeatable (safe to run multiple times).
--   - Does NOT recreate creation_production_jobs or modify any existing rows.
--   - Does NOT create or require legacy ai_generation_jobs / ai_generation_outputs tables.

BEGIN;

DO $$
DECLARE
    v_rel OID;
    v_con RECORD;
BEGIN
    SELECT cls.oid
      INTO v_rel
      FROM pg_class cls
      JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
     WHERE nsp.nspname = 'Voice_Studio'
       AND cls.relname = 'creation_production_jobs';

    IF v_rel IS NULL THEN
        RAISE EXCEPTION 'Required table "Voice_Studio"."creation_production_jobs" does not exist. Apply 003_create_creation_jobs.sql first.';
    END IF;

    -- Drop any existing CHECK constraint on job_type (including Postgres-generated inline constraint names)
    FOR v_con IN
        SELECT c.conname
          FROM pg_constraint c
         WHERE c.conrelid = v_rel
           AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ILIKE '%job_type%'
           AND pg_get_constraintdef(c.oid) NOT ILIKE '%progress_percent%'
    LOOP
        EXECUTE format(
            'ALTER TABLE "Voice_Studio"."creation_production_jobs" DROP CONSTRAINT IF EXISTS %I',
            v_con.conname
        );
    END LOOP;

    ALTER TABLE "Voice_Studio"."creation_production_jobs"
        ADD CONSTRAINT chk_creation_production_jobs_job_type
        CHECK (job_type IN ('creative_analysis', 'video_production', 'studio_director_generation'));
END
$$;

COMMIT;
