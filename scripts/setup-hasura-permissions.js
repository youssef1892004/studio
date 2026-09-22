const fs = require('fs');
const dotenv = require('dotenv');

let env = {};
if (fs.existsSync('.env.local')) {
  env = dotenv.parse(fs.readFileSync('.env.local'));
}

const HASURA_GRAPHQL_URL = env.HASURA_GRAPHQL_URL || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const HASURA_ADMIN_SECRET = env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';
const METADATA_URL = HASURA_GRAPHQL_URL.replace('/v1/graphql', '/v1/metadata');

async function callMetadata(body) {
  const res = await fetch(METADATA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET
    },
    body: JSON.stringify(body)
  });
  return res.json();
}

async function dropAndCreatePermission(table, type, args) {
  const dropType = type.replace('create', 'drop');
  // Attempt drop first in case it exists
  try {
    await callMetadata({
      type: dropType,
      args: {
        source: 'default',
        table: { schema: 'Voice_Studio', name: table },
        role: 'user'
      }
    });
  } catch (e) {}

  const result = await callMetadata({
    type,
    args: {
      source: 'default',
      table: { schema: 'Voice_Studio', name: table },
      role: 'user',
      ...args
    }
  });
  
  if (result.error || result.errors) {
    console.error(`Failed ${type} on ${table}:`, JSON.stringify(result));
  } else {
    console.log(`✅ Success: ${type} on Voice_Studio.${table}`);
  }
}

async function main() {
  console.log('=== Configuring Hasura Permissions for Role: user ===');

  // 1. Voice_Studio.projects
  console.log('\n--- Configuring projects ---');
  await dropAndCreatePermission('projects', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: { user_id: { _eq: 'X-Hasura-User-Id' } },
      allow_aggregations: true
    }
  });
  await dropAndCreatePermission('projects', 'pg_create_insert_permission', {
    permission: {
      columns: '*',
      check: { user_id: { _eq: 'X-Hasura-User-Id' } }
    }
  });
  await dropAndCreatePermission('projects', 'pg_create_update_permission', {
    permission: {
      columns: '*',
      filter: { user_id: { _eq: 'X-Hasura-User-Id' } },
      check: null
    }
  });
  await dropAndCreatePermission('projects', 'pg_create_delete_permission', {
    permission: {
      filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
    }
  });

  // 2. Voice_Studio.usage_logs
  console.log('\n--- Configuring usage_logs ---');
  await dropAndCreatePermission('usage_logs', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: { user_id: { _eq: 'X-Hasura-User-Id' } },
      allow_aggregations: true
    }
  });
  await dropAndCreatePermission('usage_logs', 'pg_create_insert_permission', {
    permission: {
      columns: '*',
      check: { user_id: { _eq: 'X-Hasura-User-Id' } }
    }
  });

  // 3. Voice_Studio.blocks
  console.log('\n--- Configuring blocks ---');
  await dropAndCreatePermission('blocks', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: {},
      allow_aggregations: true
    }
  });
  await dropAndCreatePermission('blocks', 'pg_create_insert_permission', {
    permission: {
      columns: '*',
      check: {}
    }
  });
  await dropAndCreatePermission('blocks', 'pg_create_update_permission', {
    permission: {
      columns: '*',
      filter: {},
      check: null
    }
  });
  await dropAndCreatePermission('blocks', 'pg_create_delete_permission', {
    permission: {
      filter: {}
    }
  });

  // 4. Voice_Studio.Asset
  console.log('\n--- Configuring Asset ---');
  await dropAndCreatePermission('Asset', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: {},
      allow_aggregations: true
    }
  });
  await dropAndCreatePermission('Asset', 'pg_create_insert_permission', {
    permission: {
      columns: '*',
      check: {}
    }
  });
  await dropAndCreatePermission('Asset', 'pg_create_update_permission', {
    permission: {
      columns: '*',
      filter: {},
      check: null
    }
  });
  await dropAndCreatePermission('Asset', 'pg_create_delete_permission', {
    permission: {
      filter: {}
    }
  });

  // 5. Voice_Studio.voices
  console.log('\n--- Configuring voices ---');
  await dropAndCreatePermission('voices', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: {},
      allow_aggregations: true
    }
  });

  // 6. Voice_Studio.effects
  console.log('\n--- Configuring effects ---');
  await dropAndCreatePermission('effects', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: {},
      allow_aggregations: true
    }
  });

  // 7. Voice_Studio.Plans
  console.log('\n--- Configuring Plans ---');
  await dropAndCreatePermission('Plans', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: {},
      allow_aggregations: true
    }
  });

  // 8. Voice_Studio.subscriptions
  console.log('\n--- Configuring subscriptions ---');
  await dropAndCreatePermission('subscriptions', 'pg_create_select_permission', {
    permission: {
      columns: '*',
      filter: { user_id: { _eq: 'X-Hasura-User-Id' } },
      allow_aggregations: true
    }
  });

  // Verify by running GraphQL query as role "user"
  console.log('\n--- Verifying GraphQL Query as Role: user ---');
  const testUserId = '00000000-0000-0000-0000-000000000000';
  const testQuery = `
    query TestUserAccess($userId: uuid!, $startDate: timestamptz!) {
      Voice_Studio_projects(where: {user_id: {_eq: $userId}}) {
        id
        name
        user_id
      }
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

  const gqlRes = await fetch(HASURA_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET,
      'x-hasura-role': 'user',
      'x-hasura-user-id': testUserId
    },
    body: JSON.stringify({
      query: testQuery,
      variables: {
        userId: testUserId,
        startDate: new Date(Date.now() - 30 * 86400000).toISOString()
      }
    })
  });

  const gqlData = await gqlRes.json();
  console.log('Verification response status:', gqlRes.status);
  console.log('Verification response data:', JSON.stringify(gqlData, null, 2));

  if (gqlData.errors) {
    console.error('❌ Verification FAILED with errors!');
  } else {
    console.log('🎉 Verification PASSED! Voice_Studio_projects and aggregates are accessible to role "user"!');
  }
}

main().catch(console.error);
