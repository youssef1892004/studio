const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

fetch(metadataUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
  body: JSON.stringify({ type: "drop_inconsistent_metadata", args: {} })
})
.then(r => r.json())
.then(d => {
  console.log("Drop Inconsistent Metadata Result:", d);
})
.catch(console.error);
