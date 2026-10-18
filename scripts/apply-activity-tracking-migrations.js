/**
 * Master migration runner for User Activity Tracking across auth, libaray, and Voice_Studio schemas.
 * Idempotently executes SQL migrations and ensures Hasura tracking, relationships, and permissions.
 */

const fs = require('fs');
const path = require('path');

const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const secret = process.env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';

const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function runSql(sql) {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: 'run_sql',
      args: { source: 'default', sql }
    })
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(`[SQL Error]: ${data.error}`);
  }
  return data;
}

async function sendMetadata(body) {
  const res = await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify(body)
  });
  return res.json();
}

async function migrate() {
  console.log('--- Step 1: Check public schema for legacy activity objects ---');
  const checkPublicSql = `
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name IN ('user_activity', 'user_sessions', 'user_session_presence');
  `;
  const publicCheck = await runSql(checkPublicSql);
  if (publicCheck.result && publicCheck.result.length > 1) {
    console.warn('[Warning] Found objects in public schema:', publicCheck.result);
  } else {
    console.log('[Clean] No activity tracking objects found in public schema.');
  }

  console.log('\n--- Step 2: Applying SQL Migrations ---');
  const migrationFiles = [
    'migrations/001_auth_user_activity.sql',
    'migrations/002_libaray_user_sessions.sql',
    'migrations/003_voice_studio_user_sessions.sql'
  ];

  for (const file of migrationFiles) {
    const fullPath = path.join(process.cwd(), file);
    if (!fs.existsSync(fullPath)) {
      console.error(`Migration file missing: ${file}`);
      process.exit(1);
    }
    const sql = fs.readFileSync(fullPath, 'utf8');
    console.log(`Executing ${file}...`);
    await runSql(sql);
    console.log(`[Success] Applied ${file}`);
  }

  console.log('\n--- Step 3: Tracking Tables & Views in Hasura ---');
  const tablesToTrack = [
    { schema: 'auth', name: 'user_activity' },
    { schema: 'libaray', name: 'user_sessions' },
    { schema: 'libaray', name: 'user_session_presence' },
    { schema: 'Voice_Studio', name: 'user_sessions' },
    { schema: 'Voice_Studio', name: 'user_session_presence' }
  ];

  for (const t of tablesToTrack) {
    const res = await sendMetadata({
      type: 'pg_track_table',
      args: { source: 'default', table: t }
    });
    if (res.error && !res.error.includes('already tracked')) {
      console.warn(`[Track Error for ${t.schema}.${t.name}]:`, res.error);
    } else {
      console.log(`[Success] Tracked table/view: ${t.schema}.${t.name}`);
    }
  }

  console.log('\n--- Step 4: Configuring Relationships & Permissions ---');
  const config = [
    // Relationships
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'auth', name: 'user_activity' },
        name: 'user',
        using: { foreign_key_constraint_on: 'user_id' }
      }
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'auth', name: 'users' },
        name: 'activity',
        using: {
          manual_configuration: {
            remote_table: { schema: 'auth', name: 'user_activity' },
            column_mapping: { id: 'user_id' }
          }
        }
      }
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'Voice_Studio', name: 'user_sessions' },
        name: 'user',
        using: { foreign_key_constraint_on: 'user_id' }
      }
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'Voice_Studio', name: 'user_session_presence' },
        name: 'user',
        using: {
          manual_configuration: {
            remote_table: { schema: 'auth', name: 'users' },
            column_mapping: { user_id: 'id' }
          }
        }
      }
    },
    {
      type: 'pg_create_array_relationship',
      args: {
        source: 'default',
        table: { schema: 'auth', name: 'users' },
        name: 'studio_sessions',
        using: {
          manual_configuration: {
            remote_table: { schema: 'Voice_Studio', name: 'user_session_presence' },
            column_mapping: { id: 'user_id' }
          }
        }
      }
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'libaray', name: 'user_sessions' },
        name: 'user',
        using: { foreign_key_constraint_on: 'user_id' }
      }
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'libaray', name: 'user_session_presence' },
        name: 'user',
        using: {
          manual_configuration: {
            remote_table: { schema: 'auth', name: 'users' },
            column_mapping: { user_id: 'id' }
          }
        }
      }
    },
    {
      type: 'pg_create_array_relationship',
      args: {
        source: 'default',
        table: { schema: 'auth', name: 'users' },
        name: 'library_sessions',
        using: {
          manual_configuration: {
            remote_table: { schema: 'libaray', name: 'user_session_presence' },
            column_mapping: { id: 'user_id' }
          }
        }
      }
    },
    // Permissions
    {
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'auth', name: 'user_activity' },
        role: 'user',
        permission: {
          columns: ['user_id', 'last_login_at', 'last_login_product', 'account_status', 'created_at', 'updated_at'],
          filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
        }
      }
    },
    {
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'Voice_Studio', name: 'user_sessions' },
        role: 'user',
        permission: {
          columns: ['session_id', 'user_id', 'started_at', 'last_seen', 'ended_at', 'created_at'],
          filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
        }
      }
    },
    {
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'Voice_Studio', name: 'user_session_presence' },
        role: 'user',
        permission: {
          columns: ['session_id', 'user_id', 'started_at', 'last_seen', 'ended_at', 'is_online'],
          filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
        }
      }
    },
    {
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'libaray', name: 'user_sessions' },
        role: 'user',
        permission: {
          columns: ['session_id', 'user_id', 'started_at', 'last_seen', 'ended_at', 'created_at'],
          filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
        }
      }
    },
    {
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'libaray', name: 'user_session_presence' },
        role: 'user',
        permission: {
          columns: ['session_id', 'user_id', 'started_at', 'last_seen', 'ended_at', 'is_online'],
          filter: { user_id: { _eq: 'X-Hasura-User-Id' } }
        }
      }
    }
  ];

  for (const c of config) {
    const res = await sendMetadata(c);
    const identifier = c.args.name || c.args.role;
    if (res.error && !res.error.includes('already exists') && !res.error.includes('already defined')) {
      console.warn(`[Config Notice for ${c.args.table.schema}.${c.args.table.name} (${identifier})]:`, res.error);
    } else {
      console.log(`[Success] Configured ${c.args.table.schema}.${c.args.table.name} (${identifier})`);
    }
  }

  console.log('\n✅ All migrations and metadata configurations successfully completed.');
}

migrate().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
