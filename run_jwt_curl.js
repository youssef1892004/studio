const fs = require('fs');
const jwt = require('jsonwebtoken'); // Assuming jsonwebtoken is installed
const { execSync } = require('child_process');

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

console.log("Token:", token);

// Execute curl
const cmd = `curl -s -X POST ${url} -H "Content-Type: application/json" -H "Authorization: Bearer ${token}" -d '${JSON.stringify({ query, variables: { userId: "00000000-0000-0000-0000-000000000000" } })}'`;
console.log(execSync(cmd).toString());
