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

const mutation = `
mutation InsertProjects($desc: String, $projectName: String, $createdAt: timestamptz!, $userId: uuid!) {
  insert_Voice_Studio_projects(objects: {description: $desc, name: $projectName, crated_at: $createdAt, user_id: $userId}) {
    returning {
      id
      name
      description
      created_at: crated_at
      user_id
    }
  }
}
`;

const cmd = `curl -s -X POST ${url} -H "Content-Type: application/json" -H "Authorization: Bearer ${token}" -d '${JSON.stringify({ query: mutation, variables: { desc: "test", projectName: "test", createdAt: "2023-01-01T00:00:00Z", userId: "00000000-0000-0000-0000-000000000000" } })}'`;
console.log(execSync(cmd).toString());
