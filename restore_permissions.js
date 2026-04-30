const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function restorePermissions() {
  console.log("Restoring Permissions for 'user' role on Voice_Studio.projects...");
  
  const projSelect = {
    type: "pg_create_select_permission",
    args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user", permission: { columns: "*", filter: { user_id: { _eq: "X-Hasura-User-Id" } }, allow_aggregations: true } }
  };
  const projInsert = {
    type: "pg_create_insert_permission",
    args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user", permission: { columns: "*", check: { user_id: { _eq: "X-Hasura-User-Id" } }, set: { user_id: "x-hasura-user-id" } } }
  };
  const projUpdate = {
    type: "pg_create_update_permission",
    args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user", permission: { columns: "*", filter: { user_id: { _eq: "X-Hasura-User-Id" } }, check: { user_id: { _eq: "X-Hasura-User-Id" } } } }
  };
  const projDelete = {
    type: "pg_create_delete_permission",
    args: { source: "default", table: { schema: "Voice_Studio", name: "projects" }, role: "user", permission: { filter: { user_id: { _eq: "X-Hasura-User-Id" } } } }
  };

  const usageSelect = {
    type: "pg_create_select_permission",
    args: { source: "default", table: { schema: "Voice_Studio", name: "usage_logs" }, role: "user", permission: { columns: "*", filter: { user_id: { _eq: "X-Hasura-User-Id" } }, allow_aggregations: true } }
  };

  // Safe drop first then add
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
        { type: "pg_drop_select_permission", args: { source: "default", table: { schema: "Voice_Studio", name: "usage_logs" }, role: "user" } },
        projSelect, projInsert, projUpdate, projDelete, usageSelect
      ]
    })
  }).then(r=>r.text()).then(r => console.log("Restore Perms Result:", r)).catch(console.error);
}

restorePermissions();
