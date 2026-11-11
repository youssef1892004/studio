const fs = require('fs');
const path = require('path');

// Load environment variables from .env.local
const envPath = path.join(process.cwd(), '.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');

const urlLine = envContent.split('\n').find((l) => l.startsWith('HASURA_GRAPHQL_URL=') || l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL='));
const secretLine = envContent.split('\n').find((l) => l.startsWith('HASURA_ADMIN_SECRET=') || l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET='));

if (!urlLine || !secretLine) {
  console.error('Missing HASURA_GRAPHQL_URL or HASURA_ADMIN_SECRET in .env.local');
  process.exit(1);
}

const url = urlLine.split('=')[1].trim();
const secret = secretLine.split('=')[1].trim();
const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function runSql(sql) {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: 'run_sql',
      args: {
        source: 'default',
        sql: sql,
      },
    }),
  });
  const data = await res.json();
  if (data.error) {
    console.error(`[SQL Error]:`, data.error);
    throw new Error(data.error);
  }
  return data;
}

async function trackTable(tableName) {
  const res = await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: 'pg_track_table',
      args: {
        source: 'default',
        table: {
          schema: 'Voice_Studio',
          name: tableName,
        },
      },
    }),
  });
  const data = await res.json();
  if (data.error && !data.error.includes('already tracked')) {
    console.warn(`[Track Error for ${tableName}]:`, data.error);
  } else {
    console.log(`[Success] Tracked table in Hasura: Voice_Studio.${tableName}`);
  }
  return data;
}

async function main() {
  const migrationPath = path.join(process.cwd(), 'migrations', '002_create_ai_generation_jobs.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  console.log('Running migration: 002_create_ai_generation_jobs.sql ...');
  await runSql(sql);
  console.log('SQL Migration executed successfully.');

  await trackTable('ai_generation_jobs');
  await trackTable('ai_generation_outputs');

  console.log('AI Generation Center database migration complete!');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

