import crypto from 'node:crypto';

export class CryptoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoConfigError';
  }
}

export class CryptoDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoDecryptionError';
  }
}

const CIPHER_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12; // 96-bit IV recommended for AES-GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag
const SUPPORTED_VERSION = 'v1';

/**
 * Validates and extracts a 32-byte Buffer from the configured encryption key.
 * Throws CryptoConfigError if the key is missing or invalid.
 * Never falls back to plaintext or an insecure default.
 */
export function getEncryptionKey(overrideKey?: string): Buffer {
  const rawKey = overrideKey ?? process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;

  if (!rawKey || typeof rawKey !== 'string' || rawKey.trim() === '') {
    throw new CryptoConfigError(
      'YOUTUBE_TOKEN_ENCRYPTION_KEY is required and cannot be empty. Configure a 32-byte key in server environment.'
    );
  }

  const trimmed = rawKey.trim();

  // 1. Hex representation (64 hex characters = 32 bytes)
  if (trimmed.length === 64 && /^[0-9a-fA-F]+$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  // 2. Base64 representation (32 bytes = 44 chars ending with = or ==)
  if (trimmed.length === 44 && /^[A-Za-z0-9+/]+={1,2}$/.test(trimmed)) {
    try {
      const b64Buf = Buffer.from(trimmed, 'base64');
      if (b64Buf.length === 32) {
        return b64Buf;
      }
    } catch {
      // Fall through to error
    }
  }

  // 3. Raw 32-byte string
  const rawBuf = Buffer.from(trimmed, 'utf8');
  if (rawBuf.length === 32) {
    return rawBuf;
  }

  throw new CryptoConfigError(
    `Invalid YOUTUBE_TOKEN_ENCRYPTION_KEY: provided key resolves to ${rawBuf.length} bytes. Exactly 32 bytes (256 bits) are required.`
  );
}

/**
 * Encrypts a sensitive plaintext token using AES-256-GCM.
 * Output format: v1:<iv_hex>:<authTag_hex>:<ciphertext_hex>
 */
export function encryptToken(plaintext: string, keyOverride?: Buffer | string): string {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('Plaintext token must be a non-empty string.');
  }

  const key = typeof keyOverride === 'string'
    ? getEncryptionKey(keyOverride)
    : (keyOverride ?? getEncryptionKey());

  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return `${SUPPORTED_VERSION}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts a versioned AES-256-GCM ciphertext back into plaintext.
 * Validates integrity via the authentication tag; throws CryptoDecryptionError if tampered or invalid.
 */
export function decryptToken(versionedCiphertext: string, keyOverride?: Buffer | string): string {
  if (!versionedCiphertext || typeof versionedCiphertext !== 'string') {
    throw new CryptoDecryptionError('Ciphertext must be a non-empty string.');
  }

  const key = typeof keyOverride === 'string'
    ? getEncryptionKey(keyOverride)
    : (keyOverride ?? getEncryptionKey());

  const parts = versionedCiphertext.split(':');
  if (parts.length !== 4) {
    throw new CryptoDecryptionError(
      'Invalid ciphertext structure. Expected format: v1:<iv_hex>:<authTag_hex>:<ciphertext_hex>'
    );
  }

  const [version, ivHex, authTagHex, encryptedHex] = parts;

  if (version !== SUPPORTED_VERSION) {
    throw new CryptoDecryptionError(`Unsupported ciphertext version: "${version}". Expected "${SUPPORTED_VERSION}".`);
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new CryptoDecryptionError(`Invalid IV length: ${iv.length} bytes (expected ${IV_LENGTH_BYTES}).`);
  }

  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new CryptoDecryptionError(`Invalid Auth Tag length: ${authTag.length} bytes (expected ${AUTH_TAG_LENGTH_BYTES}).`);
  }

  const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    return decrypted.toString('utf8');
  } catch (err: any) {
    throw new CryptoDecryptionError(
      'Token decryption failed: ciphertext has been tampered with, corrupted, or an incorrect encryption key was used.'
    );
  }
}
