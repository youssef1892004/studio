/**
 * scripts/apply-youtube-migrations.js
 * Deployment & Migration CLI for YouTube Publishing Integration
 * 
 * Usage:
 *   node scripts/apply-youtube-migrations.js --dry-run   (Inspect planned changes safely)
 *   node scripts/apply-youtube-migrations.js --live      (Apply migrations to database)
 *   node scripts/apply-youtube-migrations.js --rollback  (Rollback YouTube tables)
 */

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
let env = {};
if (fs.existsSync('.env.local')) {
  env = dotenv.parse(fs.readFileSync('.env.local'));
} else if (fs.existsSync('.env')) {
  env = dotenv.parse(fs.readFileSync('.env'));
}

const HASURA_URL = process.env.HASURA_GRAPHQL_URL || env.HASURA_GRAPHQL_URL || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || env.HASURA_ADMIN_SECRET || env.NEXT_PUBLIC_HASURA_ADMIN_SECRET;

const QUERY_URL = HASURA_URL ? HASURA_URL.replace('/v1/graphql', '/v2/query') : null;
const METADATA_URL = HASURA_URL ? HASURA_URL.replace('/v1/graphql', '/v1/metadata') : null;

const args = process.argv.slice(2);
const isLive = args.includes('--live');
const isRollback = args.includes('--rollback');
const isDryRun = !isLive && !isRollback;

async function runSql(sql) {
  if (!QUERY_URL || !HASURA_ADMIN_SECRET) {
    throw new Error('HASURA_GRAPHQL_URL and HASURA_ADMIN_SECRET must be configured.');
  }
  const res = await fetch(QUERY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET
    },
    body: JSON.stringify({
      type: 'run_sql',
      args: { source: 'default', sql }
    })
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}

async function callMetadata(body) {
  if (!METADATA_URL || !HASURA_ADMIN_SECRET) {
    throw new Error('HASURA_GRAPHQL_URL and HASURA_ADMIN_SECRET must be configured.');
  }
  const res = await fetch(METADATA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET
    },
    body: JSON.stringify(body)
  });
  return await res.json();
}

async function main() {
  console.log('===============================================================');
  console.log('Muejam Studio — YouTube Integration Database & Hasura Migration');
  console.log('===============================================================\n');

  const migrationFile = isRollback
    ? path.join(__dirname, '../migrations/001_create_youtube_tables_rollback.sql')
    : path.join(__dirname, '../migrations/001_create_youtube_tables.sql');

  const metadataFile = path.join(__dirname, '../docs/hasura_metadata_youtube.json');

  if (!fs.existsSync(migrationFile)) {
    console.error(`Migration file not found: ${migrationFile}`);
    process.exit(1);
  }

  const sqlContent = fs.readFileSync(migrationFile, 'utf8');

  if (isDryRun) {
    console.log('[MODE]: DRY-RUN (Safe audit, no live modifications)\n');
    console.log(`Target Hasura Endpoint: ${HASURA_URL || 'Not specified'}`);
    console.log(`Migration SQL: ${path.basename(migrationFile)} (${sqlContent.length} bytes)`);
    console.log('\n--- SQL Preview ---');
    console.log(sqlContent.substring(0, 500) + '...\n');
    console.log('--- Hasura Metadata Preview ---');
    if (fs.existsSync(metadataFile)) {
      const meta = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
      console.log(`Tables to track: ${meta.tables.map(t => `${t.table.schema}.${t.table.name}`).join(', ')}`);
      meta.tables.forEach(t => {
        console.log(`  - ${t.table.name}: ${t.select_permissions?.[0]?.role || 'none'} select perms (columns: ${t.select_permissions?.[0]?.permission.columns.length})`);
      });
    }
    console.log('\nTo execute live changes, run with: node scripts/apply-youtube-migrations.js --live');
    return;
  }

  if (isRollback) {
    console.log('[MODE]: ROLLBACK (Dropping YouTube tables)');
    await runSql(sqlContent);
    console.log('✅ Rollback SQL executed successfully.');
    return;
  }

  if (isLive) {
    console.log('[MODE]: LIVE EXECUTION');
    console.log('1. Executing SQL migrations...');
    await runSql(sqlContent);
    console.log('✅ PostgreSQL tables created / verified.');

    console.log('2. Tracking tables and applying Hasura permissions...');
    const meta = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));

    for (const tableDef of meta.tables) {
      const tableName = tableDef.table.name;
      const schemaName = tableDef.table.schema;

      // Track table
      try {
        await callMetadata({
          type: 'pg_track_table',
          args: { source: 'default', table: { schema: schemaName, name: tableName } }
        });
        console.log(`✅ Tracked table: ${schemaName}.${tableName}`);
      } catch (e) {
        console.log(`ℹ️ Table tracking: ${e.message}`);
      }

      // Track relationships
      if (tableDef.object_relationships) {
        for (const rel of tableDef.object_relationships) {
          try {
            await callMetadata({
              type: 'pg_create_object_relationship',
              args: {
                source: 'default',
                table: { schema: schemaName, name: tableName },
                name: rel.name,
                using: rel.using
              }
            });
            console.log(`✅ Created object relationship '${rel.name}' on ${tableName}`);
          } catch (e) {}
        }
      }

      // Apply select permissions
      if (tableDef.select_permissions) {
        for (const perm of tableDef.select_permissions) {
          try {
            await callMetadata({
              type: 'pg_drop_select_permission',
              args: { source: 'default', table: { schema: schemaName, name: tableName }, role: perm.role }
            });
          } catch (e) {}

          const res = await callMetadata({
            type: 'pg_create_select_permission',
            args: {
              source: 'default',
              table: { schema: schemaName, name: tableName },
              role: perm.role,
              permission: perm.permission
            }
          });
          if (res.error) {
            console.error(`Error setting select perm on ${tableName}:`, res.error);
          } else {
            console.log(`✅ Set select permission on ${tableName} for role '${perm.role}'`);
          }
        }
      }

      // Apply insert permissions
      if (tableDef.insert_permissions) {
        for (const perm of tableDef.insert_permissions) {
          try {
            await callMetadata({
              type: 'pg_drop_insert_permission',
              args: { source: 'default', table: { schema: schemaName, name: tableName }, role: perm.role }
            });
          } catch (e) {}

          const res = await callMetadata({
            type: 'pg_create_insert_permission',
            args: {
              source: 'default',
              table: { schema: schemaName, name: tableName },
              role: perm.role,
              permission: perm.permission
            }
          });
          if (res.error) {
            console.error(`Error setting insert perm on ${tableName}:`, res.error);
          } else {
            console.log(`✅ Set insert permission on ${tableName} for role '${perm.role}'`);
          }
        }
      }
    }

    console.log('\n✅ All migrations and Hasura metadata applied successfully.');
  }
}

main().catch(err => {
  console.error('\n❌ Migration failed:', err.message);
  process.exit(1);
});
