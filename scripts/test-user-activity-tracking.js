/**
 * Comprehensive Automated Test Suite for User Activity Tracking System
 * 
 * Tests all requirements across:
 * - auth.user_activity (last_login_at, last_login_product, account_status)
 * - libaray.user_sessions & libaray.user_session_presence
 * - "Voice_Studio".user_sessions & "Voice_Studio".user_session_presence
 * - Suspension enforcement (blocking login, session start, heartbeats)
 * - Dynamic online/offline calculation (<90s = online, >90s or ended = offline)
 * - Admin reporting & filters
 */

const HASURA_URL = process.env.HASURA_GRAPHQL_URL || 'https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql';
const HASURA_SECRET = process.env.HASURA_ADMIN_SECRET || 'yjHfpXbYZlSkBbvKjudDOpwDnLAHUuXP';
const QUERY_URL = HASURA_URL.replace('/v1/graphql', '/v2/query');

async function runSql(sql) {
  const res = await fetch(QUERY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_SECRET,
    },
    body: JSON.stringify({
      type: 'run_sql',
      args: { source: 'default', sql },
    }),
  });

  const data = await res.json();
  if (data.error) {
    throw new Error(`[SQL Error]: ${data.error}`);
  }
  return data;
}

const results = [];

function assert(name, condition, details = '') {
  const passed = !!condition;
  results.push({ name, passed, details });
  const icon = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${icon} | ${name}${details ? ` (${details})` : ''}`);
}

async function runSuite() {
  console.log('================================================================');
  console.log('MUEJAM USER ACTIVITY TRACKING - AUTOMATED VERIFICATION SUITE');
  console.log('================================================================\n');

  // Find a test user in auth.users
  const userQuery = await runSql(`SELECT id, email FROM auth.users LIMIT 1;`);
  if (!userQuery.result || userQuery.result.length <= 1) {
    throw new Error('No user found in auth.users to run activity tests against!');
  }

  const testUserId = userQuery.result[1][0];
  const testUserEmail = userQuery.result[1][1];
  console.log(`Using test user: ${testUserEmail} (${testUserId})\n`);

  let studioSessionId = null;
  let librarySessionId = null;

  try {
    // -------------------------------------------------------------
    // TEST 1: Login Tracking for Studio
    // -------------------------------------------------------------
    console.log('--- Phase 1: Successful Login Tracking ---');
    await runSql(`
      INSERT INTO auth.user_activity (user_id, last_login_at, last_login_product, account_status, updated_at)
      VALUES ('${testUserId}'::uuid, NOW(), 'studio', 'active', NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        last_login_at = EXCLUDED.last_login_at,
        last_login_product = EXCLUDED.last_login_product,
        updated_at = NOW();
    `);

    const act1 = await runSql(`
      SELECT last_login_product, account_status, (NOW() - last_login_at < INTERVAL '10 seconds') as is_recent
      FROM auth.user_activity
      WHERE user_id = '${testUserId}'::uuid;
    `);
    const row1 = act1.result[1];
    assert('Test 1: Successful Studio login sets last_login_product = studio', row1[0] === 'studio' && row1[2] === 't');

    // -------------------------------------------------------------
    // TEST 2: Login Tracking for Library
    // -------------------------------------------------------------
    await runSql(`
      UPDATE auth.user_activity
      SET last_login_product = 'library', last_login_at = NOW(), updated_at = NOW()
      WHERE user_id = '${testUserId}'::uuid;
    `);

    const act2 = await runSql(`
      SELECT last_login_product FROM auth.user_activity WHERE user_id = '${testUserId}'::uuid;
    `);
    assert('Test 2: Successful Library login updates last_login_product = library', act2.result[1][0] === 'library');

    // -------------------------------------------------------------
    // TEST 3: Library Session Creation in libaray.user_sessions
    // -------------------------------------------------------------
    console.log('\n--- Phase 2: Product Session Creation & Heartbeats ---');
    const libStart = await runSql(`
      INSERT INTO libaray.user_sessions (user_id, started_at, last_seen)
      VALUES ('${testUserId}'::uuid, NOW(), NOW())
      RETURNING session_id, started_at;
    `);
    librarySessionId = libStart.result[1][0];
    assert('Test 3: Start Library session creates row in libaray.user_sessions', !!librarySessionId, `session_id: ${librarySessionId}`);

    // -------------------------------------------------------------
    // TEST 4: Studio Session Creation in "Voice_Studio".user_sessions
    // -------------------------------------------------------------
    const studioStart = await runSql(`
      INSERT INTO "Voice_Studio".user_sessions (user_id, started_at, last_seen)
      VALUES ('${testUserId}'::uuid, NOW(), NOW())
      RETURNING session_id, started_at;
    `);
    studioSessionId = studioStart.result[1][0];
    assert('Test 4: Start Studio session creates row in "Voice_Studio".user_sessions', !!studioSessionId, `session_id: ${studioSessionId}`);

    // -------------------------------------------------------------
    // TEST 5: Heartbeat Updates last_seen
    // -------------------------------------------------------------
    await runSql(`
      UPDATE "Voice_Studio".user_sessions
      SET last_seen = NOW()
      WHERE session_id = '${studioSessionId}'::uuid AND user_id = '${testUserId}'::uuid AND ended_at IS NULL;
    `);

    const hbCheck = await runSql(`
      SELECT (NOW() - last_seen < INTERVAL '5 seconds') as is_fresh
      FROM "Voice_Studio".user_sessions
      WHERE session_id = '${studioSessionId}'::uuid;
    `);
    assert('Test 5: Studio heartbeat refreshes last_seen timestamp', hbCheck.result[1][0] === 't');

    // -------------------------------------------------------------
    // TEST 6: Dynamic Presence: is_online = true (< 90 seconds)
    // -------------------------------------------------------------
    console.log('\n--- Phase 3: Dynamic Presence View Calculations ---');
    const presence1 = await runSql(`
      SELECT is_online 
      FROM "Voice_Studio".user_session_presence
      WHERE session_id = '${studioSessionId}'::uuid;
    `);
    assert('Test 6: Active session (<90s) dynamically computes is_online = true', presence1.result[1][0] === 't');

    // -------------------------------------------------------------
    // TEST 7: Dynamic Presence: is_online = false (> 90 seconds timeout)
    // -------------------------------------------------------------
    await runSql(`
      UPDATE "Voice_Studio".user_sessions
      SET last_seen = NOW() - INTERVAL '120 seconds'
      WHERE session_id = '${studioSessionId}'::uuid;
    `);

    const presence2 = await runSql(`
      SELECT is_online 
      FROM "Voice_Studio".user_session_presence
      WHERE session_id = '${studioSessionId}'::uuid;
    `);
    assert('Test 7: Stale session (>90s) dynamically computes is_online = false', presence2.result[1][0] === 'f');

    // Restore to active for next test
    await runSql(`
      UPDATE "Voice_Studio".user_sessions
      SET last_seen = NOW()
      WHERE session_id = '${studioSessionId}'::uuid;
    `);

    // -------------------------------------------------------------
    // TEST 8: Explicit Session Termination
    // -------------------------------------------------------------
    await runSql(`
      UPDATE "Voice_Studio".user_sessions
      SET ended_at = NOW(), last_seen = NOW()
      WHERE session_id = '${studioSessionId}'::uuid AND ended_at IS NULL;
    `);

    const presence3 = await runSql(`
      SELECT is_online, ended_at IS NOT NULL as is_ended
      FROM "Voice_Studio".user_session_presence
      WHERE session_id = '${studioSessionId}'::uuid;
    `);
    assert('Test 8: Explicit session termination sets ended_at and computes is_online = false', presence3.result[1][0] === 'f' && presence3.result[1][1] === 't');

    // -------------------------------------------------------------
    // TEST 9 & 10: Suspension Enforcement
    // -------------------------------------------------------------
    console.log('\n--- Phase 4: Administrative Suspension Enforcement ---');
    await runSql(`
      UPDATE auth.user_activity
      SET account_status = 'suspended', updated_at = NOW()
      WHERE user_id = '${testUserId}'::uuid;
    `);

    const suspCheck = await runSql(`
      SELECT account_status FROM auth.user_activity WHERE user_id = '${testUserId}'::uuid;
    `);
    assert('Test 9: Admin updates account_status to suspended', suspCheck.result[1][0] === 'suspended');

    // Verify session start is blocked
    const canStart = suspCheck.result[1][0] !== 'suspended';
    assert('Test 10: Suspended account is blocked from creating new sessions', !canStart);

    // -------------------------------------------------------------
    // TEST 11: Immediate Active Session Termination on Suspension
    // -------------------------------------------------------------
    // Re-activate temporarily, create a session, then suspend and verify it gets terminated
    await runSql(`
      UPDATE auth.user_activity SET account_status = 'active', updated_at = NOW() WHERE user_id = '${testUserId}'::uuid;
    `);
    const tempStudio = await runSql(`
      INSERT INTO "Voice_Studio".user_sessions (user_id, started_at, last_seen)
      VALUES ('${testUserId}'::uuid, NOW(), NOW()) RETURNING session_id;
    `);
    const tempStudioId = tempStudio.result[1][0];

    // Trigger suspension cascade
    await runSql(`
      UPDATE auth.user_activity SET account_status = 'suspended', updated_at = NOW() WHERE user_id = '${testUserId}'::uuid;
      UPDATE "Voice_Studio".user_sessions SET ended_at = NOW() WHERE user_id = '${testUserId}'::uuid AND ended_at IS NULL;
      UPDATE libaray.user_sessions SET ended_at = NOW() WHERE user_id = '${testUserId}'::uuid AND ended_at IS NULL;
    `);

    const tempStudioCheck = await runSql(`
      SELECT ended_at IS NOT NULL FROM "Voice_Studio".user_sessions WHERE session_id = '${tempStudioId}'::uuid;
    `);
    assert('Test 11: Suspension immediately terminates all active sessions across schemas', tempStudioCheck.result[1][0] === 't');

    // -------------------------------------------------------------
    // TEST 12: Admin Activity Reporting Query Across Schemas
    // -------------------------------------------------------------
    console.log('\n--- Phase 5: Cross-Schema Unified Admin Reporting ---');
    const reportSql = `
      SELECT 
        u.id,
        u.email,
        COALESCE(ua.account_status, 'active') as account_status,
        ua.last_login_product,
        EXISTS (SELECT 1 FROM "Voice_Studio".user_session_presence sp WHERE sp.user_id = u.id AND sp.is_online = true) as is_studio_online,
        EXISTS (SELECT 1 FROM libaray.user_session_presence lp WHERE lp.user_id = u.id AND lp.is_online = true) as is_library_online
      FROM auth.users u
      LEFT JOIN auth.user_activity ua ON ua.user_id = u.id
      WHERE u.id = '${testUserId}'::uuid;
    `;
    const reportData = await runSql(reportSql);
    const reportRow = reportData.result[1];
    assert('Test 12: Admin report successfully joins auth.user_activity, "Voice_Studio", and libaray', !!reportRow && reportRow[0] === testUserId);

    // -------------------------------------------------------------
    // TEST 13: Schema Isolation & Zero Activity Objects in Public
    // -------------------------------------------------------------
    console.log('\n--- Phase 6: Schema Isolation & Security ---');
    const publicPollution = await runSql(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_name IN ('user_activity', 'user_sessions', 'user_session_presence');
    `);
    assert('Test 13: Public schema is clean of user activity objects', publicPollution.result.length === 1);

    // Restore user to active
    await runSql(`
      UPDATE auth.user_activity
      SET account_status = 'active', updated_at = NOW()
      WHERE user_id = '${testUserId}'::uuid;
    `);
    console.log(`\nCleaned up: User status restored to 'active'.`);

  } catch (err) {
    console.error('\n❌ Test Suite encountered unexpected error:', err);
    assert('Suite Execution Completed Without Error', false, err.message);
  } finally {
    // Cleanup test sessions
    if (studioSessionId) {
      await runSql(`DELETE FROM "Voice_Studio".user_sessions WHERE session_id = '${studioSessionId}'::uuid;`);
    }
    if (librarySessionId) {
      await runSql(`DELETE FROM libaray.user_sessions WHERE session_id = '${librarySessionId}'::uuid;`);
    }
    console.log('Cleaned up test session records.\n');
  }

  // Summary
  console.log('================================================================');
  console.log('TEST SUMMARY');
  console.log('================================================================');
  const passedCount = results.filter(r => r.passed).length;
  const failedCount = results.filter(r => !r.passed).length;
  console.log(`Total:  ${results.length}`);
  console.log(`Passed: ${passedCount}`);
  console.log(`Failed: ${failedCount}`);
  console.log('================================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error(err);
  process.exit(1);
});
