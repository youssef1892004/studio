const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function checkInconsistencies() {
  console.log("Reloading metadata...");
  await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "reload_metadata", args: {} })
  });

  console.log("Checking for inconsistencies...");
  const resp = await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({ type: "get_inconsistent_metadata", args: {} })
  });
  const data = await resp.json();
  console.log(JSON.stringify(data, null, 2));
}

checkInconsistencies();
