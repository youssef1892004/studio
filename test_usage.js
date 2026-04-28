const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const url = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL=')).split('=')[1].trim();
const secret = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET=')).split('=')[1].trim();

const query = `
query GetUserUsage($userId: uuid!, $startDate: timestamptz!) {
  Voice_Studio_projects_aggregate(where: {user_id: {_eq: $userId}}) {
    aggregate {
      count
    }
  }
  usage_logs_aggregate: Voice_Studio_usage_logs_aggregate(where: {user_id: {_eq: $userId}, created_at: {_gte: $startDate}}) {
    aggregate {
      sum {
        chars_used
      }
    }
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
  body: JSON.stringify({ query, variables: { userId: "00000000-0000-0000-0000-000000000000", startDate: new Date().toISOString() } })
})
.then(r => r.json())
.then(d => {
  console.log("Simulated Usage Query Result:", JSON.stringify(d, null, 2));
})
.catch(console.error);
