import assert from 'node:assert';
import crypto from 'node:crypto';
import {
  encryptToken,
  decryptToken,
  getEncryptionKey,
  CryptoConfigError,
  CryptoDecryptionError,
} from '../../src/lib/youtube/token-crypto';

console.log('================================================================');
console.log('Muejam Studio — YouTube Token Crypto Test Suite');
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

// Generate valid 32-byte test keys
const validHexKey = crypto.randomBytes(32).toString('hex'); // 64 hex chars
const validB64Key = crypto.randomBytes(32).toString('base64'); // 44 base64 chars
const validRaw32Key = '12345678901234567890123456789012'; // 32 chars

test('getEncryptionKey parses 64-character hex key correctly', () => {
  const key = getEncryptionKey(validHexKey);
  assert.strictEqual(key.length, 32);
});

test('getEncryptionKey parses 44-character base64 key correctly', () => {
  const key = getEncryptionKey(validB64Key);
  assert.strictEqual(key.length, 32);
});

test('getEncryptionKey parses 32-character raw string correctly', () => {
  const key = getEncryptionKey(validRaw32Key);
  assert.strictEqual(key.length, 32);
});

test('getEncryptionKey throws CryptoConfigError when key is missing', () => {
  assert.throws(
    () => getEncryptionKey(''),
    (err: any) => err instanceof CryptoConfigError && /required and cannot be empty/.test(err.message)
  );
});

test('getEncryptionKey throws CryptoConfigError when key is invalid length (too short)', () => {
  assert.throws(
    () => getEncryptionKey('too_short_key'),
    (err: any) => err instanceof CryptoConfigError && /resolves to 13 bytes/.test(err.message)
  );
});

test('getEncryptionKey throws CryptoConfigError when key is invalid length (too long)', () => {
  assert.throws(
    () => getEncryptionKey('this_key_is_definitely_way_too_long_to_be_32_bytes_and_not_hex_or_base64_encoded_at_all'),
    (err: any) => err instanceof CryptoConfigError
  );
});

test('encryptToken and decryptToken round-trip correctly with plaintext tokens', () => {
  const sampleToken = 'ya29.a0AfH6SMD_random_google_oauth_refresh_token_xyz_1234567890';
  const ciphertext = encryptToken(sampleToken, validHexKey);

  assert.ok(ciphertext.startsWith('v1:'), 'Ciphertext must start with v1:');
  const parts = ciphertext.split(':');
  assert.strictEqual(parts.length, 4, 'Ciphertext must have 4 colon-separated parts');

  const decrypted = decryptToken(ciphertext, validHexKey);
  assert.strictEqual(decrypted, sampleToken, 'Decrypted token must match original plaintext');
});

test('decryptToken throws CryptoDecryptionError when ciphertext payload is tampered', () => {
  const sampleToken = 'refresh_token_to_tamper';
  const ciphertext = encryptToken(sampleToken, validHexKey);
  const parts = ciphertext.split(':');

  // Alter last char of ciphertext
  const tamperedData = parts[3].slice(0, -2) + (parts[3].slice(-2) === 'aa' ? 'bb' : 'aa');
  const tamperedCiphertext = `${parts[0]}:${parts[1]}:${parts[2]}:${tamperedData}`;

  assert.throws(
    () => decryptToken(tamperedCiphertext, validHexKey),
    (err: any) => err instanceof CryptoDecryptionError && /tampered with, corrupted/.test(err.message)
  );
});

test('decryptToken throws CryptoDecryptionError when authentication tag is tampered', () => {
  const sampleToken = 'refresh_token_to_tamper_tag';
  const ciphertext = encryptToken(sampleToken, validHexKey);
  const parts = ciphertext.split(':');

  // Alter auth tag
  const tamperedTag = '00' + parts[2].slice(2);
  const tamperedCiphertext = `${parts[0]}:${parts[1]}:${tamperedTag}:${parts[3]}`;

  assert.throws(
    () => decryptToken(tamperedCiphertext, validHexKey),
    (err: any) => err instanceof CryptoDecryptionError
  );
});

test('decryptToken throws CryptoDecryptionError when decrypting with different key', () => {
  const sampleToken = 'secret_token_123';
  const ciphertext = encryptToken(sampleToken, validHexKey);

  const differentKey = crypto.randomBytes(32).toString('hex');
  assert.throws(
    () => decryptToken(ciphertext, differentKey),
    (err: any) => err instanceof CryptoDecryptionError
  );
});

test('decryptToken rejects invalid format or unsupported versions', () => {
  assert.throws(
    () => decryptToken('v2:iv:tag:data', validHexKey),
    (err: any) => err instanceof CryptoDecryptionError && /Unsupported ciphertext version/.test(err.message)
  );

  assert.throws(
    () => decryptToken('invalid_string_without_colons', validHexKey),
    (err: any) => err instanceof CryptoDecryptionError && /Invalid ciphertext structure/.test(err.message)
  );
});

console.log('\n----------------------------------------------------------------');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('----------------------------------------------------------------\n');

if (failedTests > 0) {
  process.exit(1);
}
