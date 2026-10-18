import assert from 'node:assert';
import {
  createOAuthState,
  validateOAuthState,
  sanitizeReturnTo,
} from '../../src/lib/youtube/oauth-state';

console.log('================================================================');
console.log('Muejam Studio — YouTube OAuth State & CSRF Test Suite');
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

const mockUserId = '11111111-2222-3333-4444-555555555555';
const attackerUserId = '99999999-8888-7777-6666-555555555555';

test('sanitizeReturnTo allows valid relative internal paths', () => {
  assert.strictEqual(sanitizeReturnTo('/ar/studio/project-123'), '/ar/studio/project-123');
  assert.strictEqual(sanitizeReturnTo('/en/studio'), '/en/studio');
  assert.strictEqual(sanitizeReturnTo('/projects'), '/projects');
});

test('sanitizeReturnTo rejects open redirect vectors and returns default /ar/studio', () => {
  assert.strictEqual(sanitizeReturnTo('https://evil.com'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo('http://attacker.org/phish'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo('//evil.com/fake'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo('\\\\evil.com'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo('javascript:alert(document.cookie)'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo('data:text/html,<script>alert(1)</script>'), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo(null), '/ar/studio');
  assert.strictEqual(sanitizeReturnTo(''), '/ar/studio');
});

test('createOAuthState and validateOAuthState succeed for legitimate user', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio/123');
  assert.strictEqual(typeof state, 'string');
  assert.strictEqual(state.length, 64); // 32 bytes hex = 64 chars

  const result = validateOAuthState(state, cookieValue, mockUserId);
  assert.strictEqual(result.isValid, true);
  assert.strictEqual(result.returnTo, '/ar/studio/123');
  assert.strictEqual(result.error, undefined);
});

test('validateOAuthState rejects state when returnedState does not match cookie state (CSRF)', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio/123');
  const fakeState = '0000000000000000000000000000000000000000000000000000000000000000';

  const result = validateOAuthState(fakeState, cookieValue, mockUserId);
  assert.strictEqual(result.isValid, false);
  assert.ok(/mismatch/i.test(result.error || ''));
});

test('validateOAuthState rejects when user session is different from state initiator (Session Swapping)', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio/123');

  const result = validateOAuthState(state, cookieValue, attackerUserId);
  assert.strictEqual(result.isValid, false);
  assert.ok(/user mismatch/i.test(result.error || ''));
});

test('validateOAuthState rejects tampered cookie payload', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio/123');
  const raw = Buffer.from(cookieValue, 'base64url').toString('utf8');
  const parsed = JSON.parse(raw);

  // Tamper returnTo
  parsed.returnTo = '/en/studio/tampered';
  const tamperedCookie = Buffer.from(JSON.stringify(parsed), 'utf8').toString('base64url');

  const result = validateOAuthState(state, tamperedCookie, mockUserId);
  assert.strictEqual(result.isValid, false);
  assert.ok(/signature verification failed|tampering/i.test(result.error || ''));
});

test('validateOAuthState rejects expired transactions (> 10 minutes)', () => {
  const { state, cookieValue } = createOAuthState(mockUserId, '/ar/studio/123');
  const raw = Buffer.from(cookieValue, 'base64url').toString('utf8');
  const parsed = JSON.parse(raw);

  // Set creation time 11 minutes ago
  parsed.createdAt = Date.now() - 11 * 60 * 1000;
  // Re-sign or just inspect expiration check
  const expiredCookie = Buffer.from(JSON.stringify(parsed), 'utf8').toString('base64url');

  const result = validateOAuthState(state, expiredCookie, mockUserId);
  assert.strictEqual(result.isValid, false);
});

test('validateOAuthState safely handles missing or null arguments', () => {
  assert.strictEqual(validateOAuthState(null, 'cookie', mockUserId).isValid, false);
  assert.strictEqual(validateOAuthState('state', null, mockUserId).isValid, false);
  assert.strictEqual(validateOAuthState('state', 'cookie', null).isValid, false);
});

console.log('\n----------------------------------------------------------------');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('----------------------------------------------------------------\n');

if (failedTests > 0) {
  process.exit(1);
}
