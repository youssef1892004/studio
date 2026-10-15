const fs = require('fs');

const backup = JSON.parse(fs.readFileSync('docs/hasura_metadata_2026_08_16_18_09_09_009.json', 'utf8'));
const tables = (backup.metadata || backup).sources[0].tables;

const vsTables = tables.filter(t => t.table && t.table.schema === 'Voice_Studio');
console.log(`Total Voice_Studio tables in backup: ${vsTables.length}`);

for (const t of vsTables) {
  const name = t.table.name;
  const objRels = (t.object_relationships || []).map(r => r.name);
  const arrRels = (t.array_relationships || []).map(r => r.name);
  const selRoles = (t.select_permissions || []).map(p => p.role);
  const insRoles = (t.insert_permissions || []).map(p => p.role);
  const updRoles = (t.update_permissions || []).map(p => p.role);
  const delRoles = (t.delete_permissions || []).map(p => p.role);

  console.log(`\nTable: Voice_Studio.${name}`);
  if (objRels.length) console.log(`  Object Rels: ${objRels.join(', ')}`);
  if (arrRels.length) console.log(`  Array Rels: ${arrRels.join(', ')}`);
  if (selRoles.length) console.log(`  Select Perms: ${selRoles.join(', ')}`);
  if (insRoles.length) console.log(`  Insert Perms: ${insRoles.join(', ')}`);
  if (updRoles.length) console.log(`  Update Perms: ${updRoles.join(', ')}`);
  if (delRoles.length) console.log(`  Delete Perms: ${delRoles.join(', ')}`);
}
