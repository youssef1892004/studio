const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

fetch(metadataUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
  body: JSON.stringify({ type: "export_metadata", args: {} })
})
.then(r => r.json())
.then(d => {
  if (d.sources && d.sources.length > 0) {
     const db = d.sources[0];
     const tables = db.tables.filter(t => t.table.schema === 'Voice_Studio');
     console.log(`Found ${tables.length} tables in Voice_Studio schema.`);
     tables.forEach(t => {
        const roles = t.select_permissions ? t.select_permissions.map(p => p.role).join(', ') : 'no roles';
        console.log(`Table: ${t.table.name} -> Select Permissions Roles: [${roles}]`);
     });
  } else {
     console.log("No sources found", d);
  }
})
.catch(console.error);
