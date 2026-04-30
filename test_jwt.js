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

const token = jwt.sign(claims, jwtSecret, {
  algorithm: 'HS256',
  expiresIn: '1d',
});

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
      'Authorization': `Bearer ${token}`
  },
  body: JSON.stringify({ query, variables: { userId: "00000000-0000-0000-0000-000000000000" } })
})
.then(r => r.json())
.then(d => {
  console.log("JWT Query Result:", JSON.stringify(d, null, 2));
})
.catch(console.error);
