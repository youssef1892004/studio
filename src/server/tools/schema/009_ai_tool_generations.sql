-- AI Tool Generations persistent schema (idempotent, non-destructive)
CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_tool_generations" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  project_id UUID NULL,
  tool_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  asset_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  credits_used INTEGER NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  provider TEXT NULL,
  model TEXT NULL,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_tool_generations_user_tool_created
  ON "Voice_Studio"."ai_tool_generations" (user_id, tool_id, created_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_tool_generations_user_project
  ON "Voice_Studio"."ai_tool_generations" (user_id, project_id, created_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_tool_generations_user_fav
  ON "Voice_Studio"."ai_tool_generations" (user_id, is_favorite, created_at DESC)
  WHERE archived_at IS NULL AND is_favorite = TRUE;
