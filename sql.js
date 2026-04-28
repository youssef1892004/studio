const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();
const queryUrl = url.replace('/v1/graphql', '/v2/query');

fetch(queryUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
  body: JSON.stringify({
    type: "run_sql",
    args: {
      source: "default",
      sql: "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'Voice_Studio' AND table_name = 'projects';"
    }
  })
})
.then(r => r.json())
.then(console.log)
.catch(console.error);
