const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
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
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

  CREATE TABLE IF NOT EXISTS "Voice_Studio"."audio_assets" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    duration NUMERIC,
    format VARCHAR(50) DEFAULT 'mp3',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS "Voice_Studio"."voice_generations" (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
    audio_asset_id UUID REFERENCES "Voice_Studio"."audio_assets"(id) ON DELETE SET NULL,
    text_content TEXT NOT NULL,
    voice_id VARCHAR(255) NOT NULL,
    voice_name VARCHAR(255),
    provider VARCHAR(50) DEFAULT 'elevenlabs',
    model_id VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
  );
`;

async function main() {
  try {
    console.log("Creating tables...");
    await runSql(setupSql);
    console.log("Tables created successfully.");

    console.log("Tracking tables in Hasura...");
    await trackTable("audio_assets");
    await trackTable("voice_generations");

    console.log("Done!");
  } catch (err) {
    console.error("Migration failed:", err);
  }
}

main();
