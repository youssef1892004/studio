const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function fixSchema() {
  console.log("1. Running SQL to alter Voice_Studio.projects...");
  // Drop book_URL, Rename name -> title, crated_at -> created_at, add missing columns
  const sql = `
    ALTER TABLE "Voice_Studio"."projects" 
      RENAME COLUMN "name" TO "title";
    ALTER TABLE "Voice_Studio"."projects"
      RENAME COLUMN "crated_at" TO "created_at";
    ALTER TABLE "Voice_Studio"."projects"
      DROP COLUMN IF EXISTS "book_URL";
      
    ALTER TABLE "Voice_Studio"."projects"
      ADD COLUMN IF NOT EXISTS "video_url" TEXT,
      ADD COLUMN IF NOT EXISTS "audio_url" TEXT,
      ADD COLUMN IF NOT EXISTS "status" TEXT,
      ADD COLUMN IF NOT EXISTS "layers_json" JSONB,
      ADD COLUMN IF NOT EXISTS "thumbnail_url" TEXT,
      ADD COLUMN IF NOT EXISTS "aspect_ratio" NUMERIC,
      ADD COLUMN IF NOT EXISTS "preset_id" TEXT,
      ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT NOW();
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

  console.log("3. Granting Full Selection Permissions to 'user' role for projects...");
  const projPerms = {
    type: "pg_create_select_permission",
    args: {
      source: "default",
      table: { schema: "Voice_Studio", name: "projects" },
      role: "user",
      permission: {
        columns: "*",
        filter: { "user_id": { "_eq": "X-Hasura-User-Id" } },
        allow_aggregations: true
      }
    }
  };
  
  const insertPerms = {
    type: "pg_create_insert_permission",
    args: {
      source: "default",
      table: { schema: "Voice_Studio", name: "projects" },
      role: "user",
      permission: {
        check: { "user_id": { "_eq": "X-Hasura-User-Id" } },
        set: { "user_id": "x-hasura-user-id" },
        columns: "*"
      }
    }
  };

  const updatePerms = {
    type: "pg_create_update_permission",
    args: {
      source: "default",
      table: { schema: "Voice_Studio", name: "projects" },
      role: "user",
      permission: {
        filter: { "user_id": { "_eq": "X-Hasura-User-Id" } },
        check: { "user_id": { "_eq": "X-Hasura-User-Id" } },
        columns: "*"
      }
    }
  };

  const deletePerms = {
    type: "pg_create_delete_permission",
    args: {
      source: "default",
      table: { schema: "Voice_Studio", name: "projects" },
      role: "user",
      permission: {
        filter: { "user_id": { "_eq": "X-Hasura-User-Id" } }
      }
    }
  };

  // We should first drop the existing faulty select permission for 'user'
  await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: "bulk",
      args: [
        { type: "pg_drop_select_permission", args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user" } },
        { type: "pg_drop_insert_permission", args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user" } },
        { type: "pg_drop_update_permission", args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user" } },
        { type: "pg_drop_delete_permission", args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user" } },
        projPerms, insertPerms, updatePerms, deletePerms
      ]
    })
  }).then(r=>r.json()).then(r => console.log("Perms Result:", r)).catch(console.error);
}

fixSchema();
