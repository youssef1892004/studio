-- Rollback: 001_create_youtube_tables_rollback.sql
-- Description: Drop youtube_publish_jobs and youtube_channels tables from Voice_Studio schema

BEGIN;

DROP TABLE IF EXISTS "Voice_Studio"."youtube_publish_jobs" CASCADE;
DROP TABLE IF EXISTS "Voice_Studio"."youtube_channels" CASCADE;

COMMIT;
