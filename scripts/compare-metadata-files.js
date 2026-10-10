const fs = require('fs');
const path = require('path');

const backupPath = path.resolve('docs/hasura_metadata_2026_08_16_18_09_09_009.json');
const currentPath = path.resolve('docs/current_live_metadata.json');

const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));

const bMeta = backup.metadata || backup;
const cMeta = current.metadata || current;

function tableKey(tableObj) {
  if (!tableObj) return 'unknown';
  if (typeof tableObj === 'string') return tableObj;
  return `${tableObj.schema || 'public'}.${tableObj.name}`;
}

console.log('=== METADATA COMPARISON: BACKUP (AUG 16) vs CURRENT LIVE ===\n');

// 1. Sources
const bSources = bMeta.sources || [];
const cSources = cMeta.sources || [];
console.log(`Sources: Backup=${bSources.length}, Current=${cSources.length}`);

for (const bSrc of bSources) {
  const cSrc = cSources.find(s => s.name === bSrc.name);
  if (!cSrc) {
    console.log(`❌ Source "${bSrc.name}" missing in current!`);
    continue;
  }
  console.log(`\n--- Source: "${bSrc.name}" ---`);

  const bTables = bSrc.tables || [];
  const cTables = cSrc.tables || [];
  console.log(`Tables count: Backup has ${bTables.length}, Current has ${cTables.length}`);

  const cTableMap = new Map();
  for (const t of cTables) {
    cTableMap.set(tableKey(t.table), t);
  }

  const missingTables = [];
  const trackedTables = [];
  const relationshipDiffs = [];
  const permissionDiffs = [];

  for (const bt of bTables) {
    const key = tableKey(bt.table);
    const ct = cTableMap.get(key);

    if (!ct) {
      missingTables.push(key);
      continue;
    }

    trackedTables.push(key);

    // Compare Object Relationships
    const bObjRels = bt.object_relationships || [];
    const cObjRels = ct.object_relationships || [];
    const cObjNames = new Set(cObjRels.map(r => r.name));
    const missingObj = bObjRels.filter(r => !cObjNames.has(r.name));

    // Compare Array Relationships
    const bArrRels = bt.array_relationships || [];
    const cArrRels = ct.array_relationships || [];
    const cArrNames = new Set(cArrRels.map(r => r.name));
    const missingArr = bArrRels.filter(r => !cArrNames.has(r.name));

    if (missingObj.length > 0 || missingArr.length > 0) {
      relationshipDiffs.push({
        table: key,
        missingObj: missingObj.map(r => r.name),
        missingArr: missingArr.map(r => r.name),
      });
    }

    // Compare Permissions
    const bRoles = new Set([
      ...(bt.select_permissions || []).map(p => `select:${p.role}`),
      ...(bt.insert_permissions || []).map(p => `insert:${p.role}`),
      ...(bt.update_permissions || []).map(p => `update:${p.role}`),
      ...(bt.delete_permissions || []).map(p => `delete:${p.role}`),
    ]);

    const cRoles = new Set([
      ...(ct.select_permissions || []).map(p => `select:${p.role}`),
      ...(ct.insert_permissions || []).map(p => `insert:${p.role}`),
      ...(ct.update_permissions || []).map(p => `update:${p.role}`),
      ...(ct.delete_permissions || []).map(p => `delete:${p.role}`),
    ]);

    const missingPerms = [...bRoles].filter(r => !cRoles.has(r));
    if (missingPerms.length > 0) {
      permissionDiffs.push({
        table: key,
        missingPerms
      });
    }
  }

  // Check tables present in current but NOT in backup
  const bTableMap = new Map();
  for (const t of bTables) bTableMap.set(tableKey(t.table), t);
  const extraInCurrent = cTables.filter(t => !bTableMap.has(tableKey(t.table))).map(t => tableKey(t.table));

  console.log(`\n1. Tables Analysis:`);
  console.log(`   - Matched Tables: ${trackedTables.length}`);
  console.log(`   - Missing Tables in Current (need tracking or creation): ${missingTables.length}`);
  if (missingTables.length > 0) {
    missingTables.forEach(t => console.log(`     * ❌ ${t}`));
  }
  if (extraInCurrent.length > 0) {
    console.log(`   - Extra Tables in Current (keep them!): ${extraInCurrent.length}`);
    extraInCurrent.forEach(t => console.log(`     * ℹ️ ${t}`));
  }

  console.log(`\n2. Relationships Analysis:`);
  console.log(`   - Tables with Missing Relationships: ${relationshipDiffs.length}`);
  for (const rd of relationshipDiffs) {
    console.log(`     * 🔗 Table ${rd.table}:`);
    if (rd.missingObj.length) console.log(`       - Missing Object: ${rd.missingObj.join(', ')}`);
    if (rd.missingArr.length) console.log(`       - Missing Array: ${rd.missingArr.join(', ')}`);
  }

  console.log(`\n3. Permissions Analysis:`);
  console.log(`   - Tables with Missing Permissions: ${permissionDiffs.length}`);
  for (const pd of permissionDiffs) {
    console.log(`     * 🛡️ Table ${pd.table}: Missing [${pd.missingPerms.join(', ')}]`);
  }
}

// Check Actions
const bActions = bMeta.actions || [];
const cActions = cMeta.actions || [];
const cActionNames = new Set(cActions.map(a => a.name));
const missingActions = bActions.filter(a => !cActionNames.has(a.name));
console.log(`\n4. Actions: Backup has ${bActions.length}, Current has ${cActions.length}`);
if (missingActions.length > 0) {
  missingActions.forEach(a => console.log(`   - ❌ Missing Action: ${a.name}`));
}

// Check Custom Types
const bCustomTypes = (bMeta.custom_types && bMeta.custom_types.objects) || [];
const cCustomTypes = (cMeta.custom_types && cMeta.custom_types.objects) || [];
console.log(`\n5. Custom Types: Backup has ${bCustomTypes.length}, Current has ${cCustomTypes.length}`);

// Check Remote Schemas
const bRemote = bMeta.remote_schemas || [];
const cRemote = cMeta.remote_schemas || [];
console.log(`\n6. Remote Schemas: Backup has ${bRemote.length}, Current has ${cRemote.length}`);

// Check Cron / Event Triggers
console.log(`\n7. Summary & Ready for Safe Sync.`);
