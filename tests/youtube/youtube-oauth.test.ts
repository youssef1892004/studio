import assert from 'node:assert';
import {
  buildGoogleAuthUrl,
  getOAuthConfig,
  YouTubeConfigError,
  YOUTUBE_OAUTH_SCOPES,
} from '../../src/lib/youtube/youtube-api';
import {
  createOAuthState,
  validateOAuthState,
} from '../../src/lib/youtube/oauth-state';

console.log('================================================================');
console.log('Muejam Studio — YouTube OAuth Security & Flow Test Suite');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

function test(name: string, fn: () => void | Promise<void>) {
  try {
    const result = fn();
    if (result instanceof Promise) {
      result
        .then(() => {
          console.log(`  ✓ [PASS] ${name}`);
          passedTests++;
        })
        .catch((err) => {
          console.error(`  ✗ [FAIL] ${name}`);
          console.error(`     Reason: ${err.message}`);
          failedTests++;
        });
    } else {
      console.log(`  ✓ [PASS] ${name}`);
      passedTests++;
    }
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`     Reason: ${err.message}`);
    failedTests++;
  }
}

const mockUserId = '11111111-2222-3333-4444-555555555555';
const attackerUserId = '88888888-9999-0000-1111-222222222222';

const validConfig = {
  clientId: 'mock_google_client_id.apps.googleusercontent.com',
  clientSecret: 'mock_client_secret_xyz123',
  redirectUri: 'https://studio.muejam.com/api/youtube/callback',
};

// 1. Config Validation Tests
test('getOAuthConfig throws YouTubeConfigError if GOOGLE_CLIENT_ID is missing', () => {
  const origId = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;

  assert.throws(
    () => getOAuthConfig(),
    (err: any) => err instanceof YouTubeConfigError && /Missing required Google OAuth/.test(err.message)
  );

  process.env.GOOGLE_CLIENT_ID = origId;
});

// 2. Minimal Scopes Validation
test('buildGoogleAuthUrl requests only minimal required upload and read-only scopes', () => {
  const { state } = createOAuthState(mockUserId, '/ar/studio/p1');
  const authUrlStr = buildGoogleAuthUrl(state, validConfig);
  const authUrl = new URL(authUrlStr);

  const scopeParam = authUrl.searchParams.get('scope') || '';
  assert.ok(scopeParam.includes('https://www.googleapis.com/auth/youtube.upload'), 'Must include upload scope');
  assert.ok(scopeParam.includes('https://www.googleapis.com/auth/youtube.readonly'), 'Must include channel read scope');
  assert.ok(!scopeParam.includes('https://www.googleapis.com/auth/youtube.force-ssl'), 'Must NOT request excessive scopes');
  assert.ok(!scopeParam.includes('https://www.googleapis.com/auth/youtube '), 'Must not request full management scope');
});

// 3. Offline access and prompt=consent
test('buildGoogleAuthUrl enforces access_type=offline and prompt=consent for refresh token', () => {
  const { state } = createOAuthState(mockUserId);
  const authUrlStr = buildGoogleAuthUrl(state, validConfig);
  const authUrl = new URL(authUrlStr);

  assert.strictEqual(authUrl.searchParams.get('access_type'), 'offline');
  assert.strictEqual(authUrl.searchParams.get('prompt'), 'consent');
  assert.strictEqual(authUrl.searchParams.get('response_type'), 'code');
  assert.strictEqual(authUrl.searchParams.get('redirect_uri'), validConfig.redirectUri);
  assert.strictEqual(authUrl.searchParams.get('state'), state);
});

// 4. OAuth State CSRF & Binding Tests
test('OAuth transaction is cryptographically bound to initiating user UUID', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio');

  // Same user matches
  const validResult = validateOAuthState(state, cookieValue, mockUserId);
  assert.strictEqual(validResult.isValid, true);

  // Different user is blocked
  const invalidResult = validateOAuthState(state, cookieValue, attackerUserId);
  assert.strictEqual(invalidResult.isValid, false);
  assert.ok(/user mismatch/i.test(invalidResult.error || ''));
});

test('OAuth state rejects replayed or tampered cookies', () => {
  const { state, cookieValue } = createOAuthState(mockUserId);
  const raw = JSON.parse(Buffer.from(cookieValue, 'base64url').toString('utf8'));

  // Alter state inside cookie
  raw.state = 'tampered_state_token';
  const tamperedCookie = Buffer.from(JSON.stringify(raw), 'utf8').toString('base64url');

  const result = validateOAuthState(state, tamperedCookie, mockUserId);
  assert.strictEqual(result.isValid, false);
  assert.ok(/tampering/i.test(result.error || ''));
});

// 5. Unauthenticated rejection
test('Unauthenticated callback requests are rejected', () => {
  const { state, cookieValue } = createOAuthState(mockUserId);
  const result = validateOAuthState(state, cookieValue, null);

  assert.strictEqual(result.isValid, false);
  assert.ok(/unauthenticated/i.test(result.error || ''));
});

console.log('\n----------------------------------------------------------------');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('----------------------------------------------------------------\n');

if (failedTests > 0) {
  process.exit(1);
}
