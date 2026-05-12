const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function fixMissingColumns() {
  console.log("Adding missing columns to auth.users...");
  const sql = `
    ALTER TABLE "auth"."users" 
      ADD COLUMN IF NOT EXISTS "profession" TEXT,
      ADD COLUMN IF NOT EXISTS "onboarding_completed" BOOLEAN DEFAULT FALSE;
  `;
  
  const resp = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "run_sql", args: { source: "default", sql } })
  });
  const data = await resp.json();
  console.log("SQL Result:", JSON.stringify(data, null, 2));

  console.log("Reloading Hasura Metadata...");
  await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "reload_metadata", args: {} })
  });
  console.log("Done.");
}

fixMissingColumns();
