const fs = require('fs');
const dotenv = require('dotenv');

let env = {};
if (fs.existsSync('.env.local')) {
  env = dotenv.parse(fs.readFileSync('.env.local'));
}

const HASURA_GRAPHQL_URL = env.HASURA_GRAPHQL_URL || env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const HASURA_ADMIN_SECRET = env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';
const QUERY_URL = HASURA_GRAPHQL_URL.replace('/v1/graphql', '/v2/query');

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

async function checkTables() {
  const sql = `
    SELECT table_schema, table_name 
    FROM information_schema.tables 
    WHERE table_schema IN ('Voice_Studio', 'public', 'auth', 'libaray')
    ORDER BY table_schema, table_name;
  `;

  const payload = {
    type: 'run_sql',
    args: {
      source: 'default',
      sql: sql
    }
  };

  fs.writeFileSync('scratch/check_tables_req.json', JSON.stringify(payload));
  console.log('Saved SQL query request to scratch/check_tables_req.json');
}

checkTables().catch(console.error);
