const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
  body: JSON.stringify({ query: 'query { __schema { mutationType { fields { name } } } }' })
})
.then(r => r.json())
.then(d => {
  const fields = d.data.__schema.mutationType.fields.map(f => f.name);
  console.log(fields.filter(f => f.toLowerCase().includes('user')));
});
