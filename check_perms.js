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
     const pt = db.tables.find(t => t.table.name === 'projects' && t.table.schema === 'Voice_Studio');
     console.log(JSON.stringify(pt.select_permissions, null, 2));

     const ut = db.tables.find(t => t.table.name === 'usage_logs' && t.table.schema === 'Voice_Studio');
     console.log(JSON.stringify(ut.select_permissions, null, 2));
  }
})
.catch(console.error);
