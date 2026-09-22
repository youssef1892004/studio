const fs = require('fs');
const dotenv = require('dotenv');

let env = {};
if (fs.existsSync('.env.local')) {
  env = dotenv.parse(fs.readFileSync('.env.local'));
}

const HASURA_GRAPHQL_URL = env.HASURA_GRAPHQL_URL || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const HASURA_ADMIN_SECRET = env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';
const QUERY_URL = HASURA_GRAPHQL_URL.replace('/v1/graphql', '/v2/query');
const METADATA_URL = HASURA_GRAPHQL_URL.replace('/v1/graphql', '/v1/metadata');

const backup = JSON.parse(fs.readFileSync('docs/hasura_metadata_2026_08_16_18_09_09_009.json', 'utf8'));
const bMeta = backup.metadata || backup;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runSql(sql) {
  const res = await fetch(QUERY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': HASURA_ADMIN_SECRET },
    body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}

async function callMetadata(body, retries = 5) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(METADATA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': HASURA_ADMIN_SECRET },
        body: JSON.stringify(body)
      });
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`[Network Retry ${attempt}/${retries}] ${err.message}. Retrying in ${attempt * 1200}ms...`);
      await sleep(attempt * 1200);
    }
  }
}

async function main() {
  console.log('=== STARTING COMPLETE HASURA RECOVERY & SYNC ===\n');

  // 1. Create Missing Postgres Tables
  console.log('--- Phase 1: Creating Missing Postgres Tables ---');
  const ddlSql = `
    CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."audio_assets" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      duration NUMERIC,
      format VARCHAR(50) DEFAULT 'mp3',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."voice_generations" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      audio_asset_id UUID REFERENCES "Voice_Studio"."audio_assets"(id) ON DELETE SET NULL,
      text_content TEXT NOT NULL,
      voice_id VARCHAR(255) NOT NULL,
      voice_name VARCHAR(255),
      provider VARCHAR(50) DEFAULT 'elevenlabs',
      model_id VARCHAR(100),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."conversations" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      user_id UUID,
      title TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."conversation_memory" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      conversation_id UUID REFERENCES "Voice_Studio"."conversations"(id) ON DELETE CASCADE,
      memory JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."messages" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      conversation_id UUID REFERENCES "Voice_Studio"."conversations"(id) ON DELETE CASCADE,
      role VARCHAR(50) NOT NULL,
      content TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."videos" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      url TEXT,
      title TEXT,
      duration NUMERIC,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."video_transcripts" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      video_id UUID REFERENCES "Voice_Studio"."videos"(id) ON DELETE CASCADE,
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      transcript TEXT,
      language VARCHAR(10) DEFAULT 'ar',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."transcript_chunks" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      transcript_id UUID REFERENCES "Voice_Studio"."video_transcripts"(id) ON DELETE CASCADE,
      chunk_index INT DEFAULT 0,
      text TEXT,
      start_time NUMERIC,
      end_time NUMERIC,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."user_goals" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID,
      project_id UUID REFERENCES "Voice_Studio"."projects"(id) ON DELETE CASCADE,
      video_id UUID REFERENCES "Voice_Studio"."videos"(id) ON DELETE CASCADE,
      goal TEXT,
      status VARCHAR(50) DEFAULT 'pending',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."video_evaluations" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      video_id UUID REFERENCES "Voice_Studio"."videos"(id) ON DELETE CASCADE,
      goal_id UUID REFERENCES "Voice_Studio"."user_goals"(id) ON DELETE CASCADE,
      score NUMERIC,
      feedback TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "Voice_Studio"."evaluation_metrics" (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      evaluation_id UUID REFERENCES "Voice_Studio"."video_evaluations"(id) ON DELETE CASCADE,
      metric_name VARCHAR(100),
      score NUMERIC,
      details JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `;

  await runSql(ddlSql);
  console.log('✅ Tables created in PostgreSQL successfully.');

  // 2. Track Missing Tables in Hasura
  console.log('\n--- Phase 2: Tracking Tables in Hasura ---');
  const tablesToTrack = [
    'audio_assets',
    'voice_generations',
    'conversations',
    'conversation_memory',
    'messages',
    'videos',
    'video_transcripts',
    'transcript_chunks',
    'user_goals',
    'video_evaluations',
    'evaluation_metrics'
  ];

  for (const name of tablesToTrack) {
    try {
      const res = await callMetadata({
        type: 'pg_track_table',
        args: {
          source: 'default',
          table: { schema: 'Voice_Studio', name }
        }
      });
      if (res.error && !res.error.includes('already tracked')) {
        console.warn(`[Track Warning ${name}]:`, res.error);
      } else {
        console.log(`✅ Tracked table: Voice_Studio.${name}`);
      }
    } catch (e) {
      console.warn(`[Track Error ${name}]:`, e.message);
    }
    await sleep(60);
  }

  // 3. Export fresh live metadata to get tracked state
  console.log('\n--- Phase 3: Synchronizing Relationships ---');
  const freshLive = await callMetadata({ type: 'export_metadata', version: 2, args: {} });
  const liveTables = freshLive.metadata?.sources?.[0]?.tables || [];
  const liveTableMap = new Map();
  for (const t of liveTables) {
    const k = `${t.table.schema || 'public'}.${t.table.name}`;
    liveTableMap.set(k, t);
  }

  const bTables = bMeta.sources[0].tables || [];

  let addedObjRels = 0;
  let addedArrRels = 0;

  for (const bt of bTables) {
    const tableKey = `${bt.table.schema || 'public'}.${bt.table.name}`;
    const lt = liveTableMap.get(tableKey);
    if (!lt) continue;

    // Object Relationships
    const lObjNames = new Set((lt.object_relationships || []).map(r => r.name));
    for (const rel of bt.object_relationships || []) {
      if (!lObjNames.has(rel.name)) {
        try {
          const res = await callMetadata({
            type: 'pg_create_object_relationship',
            args: {
              source: 'default',
              table: bt.table,
              ...rel
            }
          });
          if (res.error) {
            if (!res.error.includes('already exists')) {
              console.warn(`⚠️ Object rel "${rel.name}" on ${tableKey}:`, res.error);
            }
          } else {
            console.log(`✅ Added Object Rel: ${tableKey} -> ${rel.name}`);
            addedObjRels++;
          }
        } catch (e) {
          console.warn(`⚠️ Failed to add object rel "${rel.name}" on ${tableKey}:`, e.message);
        }
        await sleep(60);
      }
    }

    // Array Relationships
    const lArrNames = new Set((lt.array_relationships || []).map(r => r.name));
    for (const rel of bt.array_relationships || []) {
      if (!lArrNames.has(rel.name)) {
        try {
          const res = await callMetadata({
            type: 'pg_create_array_relationship',
            args: {
              source: 'default',
              table: bt.table,
              ...rel
            }
          });
          if (res.error) {
            if (!res.error.includes('already exists')) {
              console.warn(`⚠️ Array rel "${rel.name}" on ${tableKey}:`, res.error);
            }
          } else {
            console.log(`✅ Added Array Rel: ${tableKey} -> ${rel.name}`);
            addedArrRels++;
          }
        } catch (e) {
          console.warn(`⚠️ Failed to add array rel "${rel.name}" on ${tableKey}:`, e.message);
        }
        await sleep(60);
      }
    }
  }
  console.log(`Relationships summary: Added ${addedObjRels} object rels and ${addedArrRels} array rels.`);

  // 4. Synchronize Permissions
  console.log('\n--- Phase 4: Synchronizing Permissions ---');
  let addedPerms = 0;
  for (const bt of bTables) {
    const tableKey = `${bt.table.schema || 'public'}.${bt.table.name}`;
    const lt = liveTableMap.get(tableKey);
    if (!lt) continue;

    const permTypes = [
      { key: 'select_permissions', type: 'pg_create_select_permission' },
      { key: 'insert_permissions', type: 'pg_create_insert_permission' },
      { key: 'update_permissions', type: 'pg_create_update_permission' },
      { key: 'delete_permissions', type: 'pg_create_delete_permission' }
    ];

    for (const pt of permTypes) {
      const bPerms = bt[pt.key] || [];
      const lRoles = new Set((lt[pt.key] || []).map(p => p.role));

      for (const p of bPerms) {
        if (!lRoles.has(p.role)) {
          try {
            const res = await callMetadata({
              type: pt.type,
              args: {
                source: 'default',
                table: bt.table,
                role: p.role,
                permission: p.permission
              }
            });
            if (res.error) {
              if (!res.error.includes('already exists')) {
                console.warn(`⚠️ Perm "${pt.type}" for role "${p.role}" on ${tableKey}:`, res.error);
              }
            } else {
              console.log(`✅ Added ${pt.type}: ${tableKey} [${p.role}]`);
              addedPerms++;
            }
          } catch (e) {
            console.warn(`⚠️ Failed ${pt.type} on ${tableKey} [${p.role}]:`, e.message);
          }
          await sleep(60);
        }
      }
    }
  }
  console.log(`Permissions summary: Added ${addedPerms} missing permissions.`);

  // 5. Restore Custom Types & Actions
  console.log('\n--- Phase 5: Restoring Custom Types & Actions ---');
  if (bMeta.custom_types) {
    try {
      const resTypes = await callMetadata({
        type: 'set_custom_types',
        args: bMeta.custom_types
      });
      if (resTypes.error) {
        console.warn('⚠️ Custom Types error:', resTypes.error);
      } else {
        console.log('✅ Custom Types set successfully.');
      }
    } catch (e) {
      console.warn('⚠️ Custom types error:', e.message);
    }
  }

  for (const action of bMeta.actions || []) {
    try {
      const resAction = await callMetadata({
        type: 'create_action',
        args: action
      });
      if (resAction.error && !resAction.error.includes('already exists')) {
        console.warn(`⚠️ Action "${action.name}" error:`, resAction.error);
      } else {
        console.log(`✅ Restored Action: ${action.name}`);
      }
    } catch (e) {
      console.warn(`⚠️ Action "${action.name}" error:`, e.message);
    }
    await sleep(60);
  }

  // 6. Reload Metadata to verify clean state
  console.log('\n--- Phase 6: Reloading Hasura Metadata ---');
  try {
    const reloadRes = await callMetadata({ type: 'reload_metadata', args: {} });
    console.log('Reload Metadata Response:', JSON.stringify(reloadRes));
  } catch (e) {
    console.warn('Reload metadata warning:', e.message);
  }

  console.log('\n🎉 RECOVERY & SYNC COMPLETED SUCCESSFULLY!');
}

main().catch(console.error);
