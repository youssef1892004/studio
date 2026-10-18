import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

console.log('================================================================');
console.log('Muejam Studio — YouTube Security & Regression Test Suite');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`     Reason: ${err.message}`);
    failedTests++;
  }
}

// 1. Hasura Permissions Audit
test('Hasura user role select permissions completely exclude sensitive OAuth token columns', () => {
  const metadataPath = path.join(__dirname, '../../docs/hasura_metadata_youtube.json');
  assert.ok(fs.existsSync(metadataPath), 'Metadata file must exist');

  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const channelTable = metadata.tables.find((t: any) => t.table.name === 'youtube_channels');
  assert.ok(channelTable, 'youtube_channels table must be declared in metadata');

  const userSelectPerm = channelTable.select_permissions.find((p: any) => p.role === 'user');
  assert.ok(userSelectPerm, 'User role must have explicit select permission');

  const columns: string[] = userSelectPerm.permission.columns;
  assert.ok(!columns.includes('encrypted_refresh_token'), 'CRITICAL: encrypted_refresh_token must not be exposed');
  assert.ok(!columns.includes('encrypted_access_token'), 'CRITICAL: encrypted_access_token must not be exposed');
  assert.ok(!columns.includes('token_expiry'), 'token_expiry must not be exposed');
  assert.ok(!columns.includes('scope'), 'scope must not be exposed');

  assert.deepStrictEqual(userSelectPerm.permission.filter, {
    user_id: { _eq: 'X-Hasura-User-Id' },
  });
});

test('Hasura youtube_publish_jobs restricts access strictly to X-Hasura-User-Id', () => {
  const metadataPath = path.join(__dirname, '../../docs/hasura_metadata_youtube.json');
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const jobTable = metadata.tables.find((t: any) => t.table.name === 'youtube_publish_jobs');
  assert.ok(jobTable, 'youtube_publish_jobs table must be declared');

  const userSelectPerm = jobTable.select_permissions.find((p: any) => p.role === 'user');
  assert.deepStrictEqual(userSelectPerm.permission.filter, {
    user_id: { _eq: 'X-Hasura-User-Id' },
  });

  const userInsertPerm = jobTable.insert_permissions.find((p: any) => p.role === 'user');
  assert.deepStrictEqual(userInsertPerm.permission.check, {
    user_id: { _eq: 'X-Hasura-User-Id' },
  });
});

// 2. Content Security Policy Audit
test('Content Security Policy connect-src includes official Google upload origins', () => {
  const nextConfigPath = path.join(__dirname, '../../next.config.js');
  const content = fs.readFileSync(nextConfigPath, 'utf8');

  assert.ok(content.includes('https://www.googleapis.com'), 'connect-src must allow https://www.googleapis.com');
  assert.ok(content.includes('https://youtube.googleapis.com'), 'connect-src must allow https://youtube.googleapis.com');
  assert.ok(content.includes('yt3.ggpht.com'), 'images remotePatterns must include yt3.ggpht.com for channel avatars');
});

// 3. SQL Migrations Safety & Integrity Audit
test('Database migration includes unique constraints and user cascade deletions', () => {
  const migrationPath = path.join(__dirname, '../../migrations/001_create_youtube_tables.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.ok(sql.includes('uq_youtube_channels_user_channel UNIQUE (user_id, channel_id)'), 'Must enforce unique channel per user');
  assert.ok(sql.includes('REFERENCES auth.users(id) ON DELETE CASCADE'), 'Must cascade delete on user removal');
  assert.ok(sql.includes('idx_youtube_channels_user_id'), 'Index on user_id must exist');
  assert.ok(sql.includes('idx_youtube_publish_jobs_user_id'), 'Index on job user_id must exist');
  assert.ok(sql.includes("CHECK (privacy_status IN ('private', 'unlisted', 'public'))"), 'Privacy check constraint required');
  assert.ok(sql.includes("DEFAULT 'private'"), 'Must default privacy to private');
});

// 4. ExportModal Code Integrity Audit
test('ExportModal preserves Download Video button alongside YouTube publishing', () => {
  const modalPath = path.join(__dirname, '../../src/components/studio/ExportModal.tsx');
  const code = fs.readFileSync(modalPath, 'utf8');

  assert.ok(code.includes('handleDownloadCompleted'), 'ExportModal must maintain handleDownloadCompleted');
  assert.ok(code.includes('تحميل الفيديو'), 'ExportModal must keep "تحميل الفيديو" button intact');
  assert.ok(code.includes('YouTubePublishDialog'), 'ExportModal must render YouTubePublishDialog');
  assert.ok(code.includes('setIsYouTubePublishOpen'), 'ExportModal must control YouTube dialog state');
});

console.log('\n----------------------------------------------------------------');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('----------------------------------------------------------------\n');

if (failedTests > 0) {
  process.exit(1);
}
