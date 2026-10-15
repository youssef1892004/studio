const fs = require('fs');

const backup = JSON.parse(fs.readFileSync('docs/hasura_metadata_2026_08_16_18_09_09_009.json', 'utf8'));
const tables = (backup.metadata || backup).sources[0].tables;

const missing11 = [
  'audio_assets',
  'conversation_memory',
  'conversations',
  'evaluation_metrics',
  'messages',
  'transcript_chunks',
  'user_goals',
  'video_evaluations',
  'video_transcripts',
  'videos',
  'voice_generations'
];

for (const name of missing11) {
  const t = tables.find(x => x.table.name === name && x.table.schema === 'Voice_Studio');
  if (!t) {
    console.log(`Table ${name} not found in metadata`);
    continue;
  }
  console.log(`\n======================================================`);
  console.log(`TABLE: Voice_Studio.${name}`);
  console.log(`======================================================`);
  
  // Find all columns mentioned in permissions
  const cols = new Set();
  const perms = [
    ...(t.select_permissions || []),
    ...(t.insert_permissions || []),
    ...(t.update_permissions || []),
  ];
  for (const p of perms) {
    if (p.permission && Array.isArray(p.permission.columns)) {
      p.permission.columns.forEach(c => cols.add(c));
    }
  }
  console.log('Columns:', Array.from(cols));
  
  if (t.object_relationships && t.object_relationships.length) {
    console.log('Object Relationships:', JSON.stringify(t.object_relationships, null, 2));
  }
  if (t.array_relationships && t.array_relationships.length) {
    console.log('Array Relationships:', JSON.stringify(t.array_relationships, null, 2));
  }
}
