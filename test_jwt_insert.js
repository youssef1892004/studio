const fs = require('fs');
const jwt = require('jsonwebtoken'); // Assuming jsonwebtoken is installed

const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const jwtSecretRaw = env.split('\n').find(l => l.startsWith('HASURA_GRAPHQL_JWT_SECRET=')).split('=')[1].trim();
const jwtSecret = JSON.parse(jwtSecretRaw).key;

const claims = {
  "https://hasura.io/jwt/claims": {
    "x-hasura-allowed-roles": ["user"],
    "x-hasura-default-role": "user",
    "x-hasura-user-id": "00000000-0000-0000-0000-000000000000",
  },
  iat: Math.floor(Date.now() / 1000) - 30,
};
const token = jwt.sign(claims, jwtSecret, { algorithm: 'HS256', expiresIn: '1d' });

const insertMutation = `
mutation {
  insert_Voice_Studio_projects(objects: {user_id: "00000000-0000-0000-0000-000000000000", name: "test", crated_at: "2023-01-01T00:00:00Z"}) {
    returning { id name crated_at: created_at }
  }
}
`;

fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
  body: JSON.stringify({ query: insertMutation })
})
.then(r => r.json())
.then(d => console.log("Insert Result:", JSON.stringify(d, null, 2)))
.catch(console.error);
