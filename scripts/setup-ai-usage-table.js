const fs = require('fs');
const path = require('path');

// Load environment variables from .env.local
const envPath = path.join(process.cwd(), '.env.local');
const env = fs.readFileSync(envPath, 'utf8');

const urlLine = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL='));
const secretLine = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET='));

if (!urlLine || !secretLine) {
  console.error("Missing NEXT_PUBLIC_HASURA_GRAPHQL_URL or NEXT_PUBLIC_HASURA_ADMIN_SECRET in .env.local");
  process.exit(1);
}

const url = urlLine.split('=')[1].trim();
const secret = secretLine.split('=')[1].trim();
const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function runSql(sql) {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: "run_sql",
      args: {
        source: "default",
        sql: sql
      }
    })
  });
  const data = await res.json();
  if (data.error) {
    console.error(`[SQL Error]:`, data.error);
    throw new Error(data.error);
  }
  return data;
}

async function trackTable(tableName) {
  const res = await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: "pg_track_table",
      args: {
        source: "default",
        table: {
          schema: "Voice_Studio",
          name: tableName
        }
      }
    })
  });
  const data = await res.json();
  if (data.error && !data.error.includes("already tracked")) {
    console.error(`[Track Error for ${tableName}]:`, data.error);
  } else {
    console.log(`[Success] Tracked table: ${tableName}`);
  }
}

const setupSql = `
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";

  CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_usage" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    project_id UUID NULL,
    operation VARCHAR(50) NOT NULL,
    model VARCHAR(100) NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    prompt_cache_hit_tokens INTEGER NOT NULL DEFAULT 0,
    prompt_cache_miss_tokens INTEGER NOT NULL DEFAULT 0,
    input_cache_hit_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    input_cache_miss_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    output_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    total_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_ai_usage_user_id ON "Voice_Studio"."ai_usage"(user_id);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_created_at ON "Voice_Studio"."ai_usage"(created_at);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON "Voice_Studio"."ai_usage"(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_project_id ON "Voice_Studio"."ai_usage"(project_id);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_operation_created ON "Voice_Studio"."ai_usage"(operation, created_at);
`;

async function main() {
  try {
    console.log("Creating Voice_Studio.ai_usage table...");
    await runSql(setupSql);
    console.log("Table created successfully.");

    console.log("Tracking Voice_Studio.ai_usage in Hasura metadata...");
    await trackTable("ai_usage");

    console.log("Migration completed successfully!");
  } catch (err) {
    console.error("Migration failed:", err);
    process.exit(1);
  }
}

main();
