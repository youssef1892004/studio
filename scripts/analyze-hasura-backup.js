const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

let env = {};
if (fs.existsSync('.env.local')) {
  env = dotenv.parse(fs.readFileSync('.env.local'));
}

const HASURA_GRAPHQL_URL = env.HASURA_GRAPHQL_URL || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const HASURA_ADMIN_SECRET = env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';
const METADATA_URL = HASURA_GRAPHQL_URL.replace('/v1/graphql', '/v1/metadata');

const backupPath = path.resolve('docs/hasura_metadata_2026_08_16_18_09_09_009.json');

async function getLiveMetadata() {
  const res = await fetch(METADATA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET,
    },
    body: JSON.stringify({ type: 'export_metadata', version: 2, args: {} })
  });
  return res.json();
}

function tableKey(tableObj) {
  if (typeof tableObj === 'string') return tableObj;
  return `${tableObj.schema || 'public'}.${tableObj.name}`;
}

async function run() {
  console.log('Loading backup metadata from:', backupPath);
  const backupRaw = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const backupMeta = backupRaw.metadata || backupRaw;

  console.log('Fetching live metadata from:', METADATA_URL);
  const liveRaw = await getLiveMetadata();
  const liveMeta = liveRaw.metadata || liveRaw;

  const backupSources = backupMeta.sources || [];
  const liveSources = liveMeta.sources || [];

  const liveSourceMap = new Map();
  for (const s of liveSources) {
    liveSourceMap.set(s.name, s);
  }

  console.log(`\n======================================================`);
  console.log(`COMPARISON REPORT: BACKUP (AUG 2026) VS CURRENT LIVE`);
  console.log(`======================================================\n`);

  for (const bSource of backupSources) {
    const sName = bSource.name;
    const lSource = liveSourceMap.get(sName);
    if (!lSource) {
      console.log(`⚠️ Source "${sName}" is completely MISSING in live Hasura!`);
      continue;
    }

    console.log(`Checking Source: "${sName}" (Kind: ${bSource.kind})`);
    const bTables = bSource.tables || [];
    const lTables = lSource.tables || [];

    const lTableMap = new Map();
    for (const t of lTables) {
      lTableMap.set(tableKey(t.table), t);
    }

    const missingTables = [];
    const tablesWithDiffs = [];

    for (const bt of bTables) {
      const key = tableKey(bt.table);
      const lt = lTableMap.get(key);

      if (!lt) {
        missingTables.push(key);
        continue;
      }

      // Check relationships
      const bObjRels = (bt.object_relationships || []).map(r => r.name);
      const lObjRels = (lt.object_relationships || []).map(r => r.name);
      const missingObjRels = bObjRels.filter(r => !lObjRels.includes(r));

      const bArrRels = (bt.array_relationships || []).map(r => r.name);
      const lArrRels = (lt.array_relationships || []).map(r => r.name);
      const missingArrRels = bArrRels.filter(r => !lArrRels.includes(r));

      // Check permissions
      const bSelPerms = (bt.select_permissions || []).map(p => p.role);
      const lSelPerms = (lt.select_permissions || []).map(p => p.role);
      const missingSelPerms = bSelPerms.filter(p => !lSelPerms.includes(p));

      const bInsPerms = (bt.insert_permissions || []).map(p => p.role);
      const lInsPerms = (lt.insert_permissions || []).map(p => p.role);
      const missingInsPerms = bInsPerms.filter(p => !lInsPerms.includes(p));

      const bUpdPerms = (bt.update_permissions || []).map(p => p.role);
      const lUpdPerms = (lt.update_permissions || []).map(p => p.role);
      const missingUpdPerms = bUpdPerms.filter(p => !lUpdPerms.includes(p));

      const bDelPerms = (bt.delete_permissions || []).map(p => p.role);
      const lDelPerms = (lt.delete_permissions || []).map(p => p.role);
      const missingDelPerms = bDelPerms.filter(p => !lDelPerms.includes(p));

      if (
        missingObjRels.length > 0 ||
        missingArrRels.length > 0 ||
        missingSelPerms.length > 0 ||
        missingInsPerms.length > 0 ||
        missingUpdPerms.length > 0 ||
        missingDelPerms.length > 0
      ) {
        tablesWithDiffs.push({
          table: key,
          missingObjRels,
          missingArrRels,
          missingSelPerms,
          missingInsPerms,
          missingUpdPerms,
          missingDelPerms,
        });
      }
    }

    console.log(`\n1. Tables in Backup: ${bTables.length} | Tables in Live: ${lTables.length}`);
    if (missingTables.length > 0) {
      console.log(`\n❌ UNTRACKED / MISSING TABLES (${missingTables.length}):`);
      for (const t of missingTables) {
        console.log(`   - ${t}`);
      }
    } else {
      console.log(`✅ All ${bTables.length} tables from backup are tracked in live Hasura!`);
    }

    if (tablesWithDiffs.length > 0) {
      console.log(`\n⚠️ TABLES WITH MISSING RELATIONSHIPS OR PERMISSIONS (${tablesWithDiffs.length}):`);
      for (const diff of tablesWithDiffs) {
        console.log(`\n📌 Table: ${diff.table}`);
        if (diff.missingObjRels.length > 0) console.log(`   - Missing Object Relationships: ${diff.missingObjRels.join(', ')}`);
        if (diff.missingArrRels.length > 0) console.log(`   - Missing Array Relationships: ${diff.missingArrRels.join(', ')}`);
        if (diff.missingSelPerms.length > 0) console.log(`   - Missing Select Perms for roles: ${diff.missingSelPerms.join(', ')}`);
        if (diff.missingInsPerms.length > 0) console.log(`   - Missing Insert Perms for roles: ${diff.missingInsPerms.join(', ')}`);
        if (diff.missingUpdPerms.length > 0) console.log(`   - Missing Update Perms for roles: ${diff.missingUpdPerms.join(', ')}`);
        if (diff.missingDelPerms.length > 0) console.log(`   - Missing Delete Perms for roles: ${diff.missingDelPerms.join(', ')}`);
      }
    } else {
      console.log(`✅ No missing relationships or permissions found for existing tables.`);
    }
  }

  // Check actions & custom types
  const bActions = backupMeta.actions || [];
  const lActions = liveMeta.actions || [];
  const bActionNames = bActions.map(a => a.name);
  const lActionNames = lActions.map(a => a.name);
  const missingActions = bActionNames.filter(a => !lActionNames.includes(a));
  console.log(`\n2. Hasura Actions:`);
  console.log(`   - In Backup: ${bActions.length} | In Live: ${lActions.length}`);
  if (missingActions.length > 0) {
    console.log(`   ❌ Missing Actions: ${missingActions.join(', ')}`);
  } else {
    console.log(`   ✅ All actions matched.`);
  }

  // Check custom types
  const bCustomTypes = (backupMeta.custom_types && backupMeta.custom_types.objects) || [];
  const lCustomTypes = (liveMeta.custom_types && liveMeta.custom_types.objects) || [];
  console.log(`\n3. Custom Types:`);
  console.log(`   - In Backup: ${bCustomTypes.length} | In Live: ${lCustomTypes.length}`);

  // Check remote schemas
  const bRemote = backupMeta.remote_schemas || [];
  const lRemote = liveMeta.remote_schemas || [];
  console.log(`\n4. Remote Schemas:`);
  console.log(`   - In Backup: ${bRemote.length} | In Live: ${lRemote.length}`);

  // Check REST endpoints
  const bRest = backupMeta.rest_endpoints || [];
  const lRest = liveMeta.rest_endpoints || [];
  console.log(`\n5. REST Endpoints:`);
  console.log(`   - In Backup: ${bRest.length} | In Live: ${lRest.length}`);
}

run().catch(console.error);
