const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function fixSchema() {
  console.log("1. Reverting SQL column renames to match hardcoded queries...");
  const sql = `
    ALTER TABLE "Voice_Studio"."projects" 
      RENAME COLUMN "title" TO "name";
    ALTER TABLE "Voice_Studio"."projects"
      RENAME COLUMN "created_at" TO "crated_at";
  `;
  
  await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "run_sql", args: { source: "default", sql, cascade: true } })
  }).then(r=>r.json()).then(r => console.log("SQL Result:", r)).catch(console.error);

  console.log("2. Reloading Hasura Metadata to sync columns...");
  await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "reload_metadata", args: { reload_remote_schemas: true, reload_sources: true } })
  }).then(r=>r.json()).then(r => console.log("Reload Metadata Result:", r)).catch(console.error);

  console.log("3. Untracking inconsistencies (just in case) ...");
  await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "drop_inconsistent_metadata", args: {} })
  }).then(r=>r.json()).then(r => console.log("Drop Inconsistencies Result:", r)).catch(console.error);

}

fixSchema();
