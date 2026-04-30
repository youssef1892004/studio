const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

const query = `
query GetProjects($userId: uuid!) {
  Voice_Studio_projects(where: {user_id: {_eq: $userId}}, order_by: {crated_at: desc}) {
    id
    name
    description
    created_at: crated_at
    user_id
  }
}
`;

fetch(url, {
  method: 'POST',
  headers: { 
      'Content-Type': 'application/json', 
      'x-hasura-admin-secret': secret,
      'x-hasura-role': 'user',
      'x-hasura-user-id': '00000000-0000-0000-0000-000000000000'
  },
  body: JSON.stringify({ query, variables: { userId: "00000000-0000-0000-0000-000000000000" } })
})
.then(r => r.json())
.then(d => {
  console.log("Simulated User Query Result:", JSON.stringify(d, null, 2));
})
.catch(console.error);
