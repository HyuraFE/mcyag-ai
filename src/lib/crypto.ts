import crypto from 'node:crypto';

export const ENCRYPTION_VERSION = 'v1';

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const BASE64_32_REGEX = /^[A-Za-z0-9+/]{43}=?$/;
const BASE64URL_32_REGEX = /^[A-Za-z0-9_-]{43}$/;
const BASE64URL_SEGMENT_REGEX = /^[A-Za-z0-9_-]+$/;

export type EncryptionSecret = string | Buffer | Uint8Array;

export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoError';
  }
}

function decodeStrictBase64Url(segment: string, label: string): Buffer {
  if (!segment || !BASE64URL_SEGMENT_REGEX.test(segment)) {
    throw new CryptoError(`Invalid encrypted payload: malformed ${label} encoding`);
  }

  const decoded = Buffer.from(segment, 'base64url');
  if (decoded.length === 0 || decoded.toString('base64url') !== segment) {
    throw new CryptoError(`Invalid encrypted payload: non-canonical ${label} encoding`);
  }

  return decoded;
}

/**
 * Resolves a 32-byte AES-256 encryption key from an explicit secret or
 * process.env.API_KEY_ENCRYPTION_SECRET.
 *
 * Accepted string formats:
 * - 64 hexadecimal characters (32 bytes, recommended per .env.example)
 * - Standard base64 or base64url encoding of exactly 32 bytes
 */
export function resolveEncryptionKey(secret?: EncryptionSecret): Buffer {
  if (secret !== undefined && typeof secret !== 'string') {
    if (secret.byteLength !== KEY_LENGTH_BYTES) {
      throw new CryptoError(
        `Encryption key must be exactly ${KEY_LENGTH_BYTES} bytes`,
      );
    }
    return Buffer.from(secret.buffer, secret.byteOffset, secret.byteLength);
  }

  const raw = (secret ?? process.env.API_KEY_ENCRYPTION_SECRET ?? '').trim();
  if (!raw) {
    throw new CryptoError('API_KEY_ENCRYPTION_SECRET is not configured');
  }

  if (HEX_64_REGEX.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  if (BASE64_32_REGEX.test(raw)) {
    const decoded = Buffer.from(raw, 'base64');
    const canonical = decoded.toString('base64');
    if (
      decoded.length === KEY_LENGTH_BYTES &&
      (canonical === raw || canonical.replace(/=+$/, '') === raw)
    ) {
      return decoded;
    }
  }

  if (BASE64URL_32_REGEX.test(raw)) {
    const decoded = Buffer.from(raw, 'base64url');
    if (
      decoded.length === KEY_LENGTH_BYTES &&
      decoded.toString('base64url') === raw
    ) {
      return decoded;
    }
  }

  throw new CryptoError(
    'API_KEY_ENCRYPTION_SECRET must decode to exactly 32 bytes (64 hex chars or base64)',
  );
}

/**
 * Encrypts a plaintext API key using AES-256-GCM with a fresh 12-byte random IV.
 * Output format: `v1:<iv>:<tag>:<ciphertext>` (base64url segments).
 */
export function encryptApiKey(
  plaintext: string,
  secret?: EncryptionSecret,
): string {
  if (typeof plaintext !== 'string' || plaintext.trim().length === 0) {
    throw new CryptoError('API key plaintext must be a non-empty string');
  }

  const key = resolveEncryptionKey(secret);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTION_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

/**
 * Decrypts a payload produced by `encryptApiKey` (`v1:<iv>:<tag>:<ciphertext>`).
 * Rejects malformed payloads, unsupported versions, wrong IV/tag lengths,
 * and tampered ciphertexts or authentication tags.
 */
export function decryptApiKey(
  payload: string,
  secret?: EncryptionSecret,
): string {
  if (typeof payload !== 'string' || payload.trim().length === 0) {
    throw new CryptoError('Encrypted payload must be a non-empty string');
  }

  const parts = payload.split(':');
  if (parts.length !== 4) {
    throw new CryptoError(
      'Invalid encrypted payload format: expected v1:<iv>:<tag>:<ciphertext>',
    );
  }

  const [version, ivPart, tagPart, ciphertextPart] = parts;
  if (version !== ENCRYPTION_VERSION) {
    throw new CryptoError('Unsupported encrypted payload version');
  }

  const iv = decodeStrictBase64Url(ivPart, 'IV');
  if (iv.length !== IV_LENGTH_BYTES) {
    throw new CryptoError(
      `Invalid encrypted payload: IV must be ${IV_LENGTH_BYTES} bytes`,
    );
  }

  const authTag = decodeStrictBase64Url(tagPart, 'auth tag');
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new CryptoError(
      `Invalid encrypted payload: auth tag must be ${AUTH_TAG_LENGTH_BYTES} bytes`,
    );
  }

  const ciphertext = decodeStrictBase64Url(ciphertextPart, 'ciphertext');
  if (ciphertext.length === 0) {
    throw new CryptoError('Invalid encrypted payload: empty ciphertext');
  }

  const key = resolveEncryptionKey(secret);

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');

    if (plaintext.length === 0) {
      throw new CryptoError('Decrypted payload is empty');
    }

    return plaintext;
  } catch (error) {
    if (error instanceof CryptoError) {
      throw error;
    }
    throw new CryptoError(
      'Failed to decrypt API key: invalid key or tampered payload',
    );
  }
}

/**
 * Returns a safe display hint (last 4 characters) for an API key without
 * revealing the full secret. Short keys (<= 4 chars) are masked.
 */
export function getApiKeyHint(apiKey: string): string {
  if (typeof apiKey !== 'string') {
    return '';
  }

  const trimmed = apiKey.trim();
  if (trimmed.length === 0) {
    return '';
  }

  if (trimmed.length <= 4) {
    return '****';
  }

  return trimmed.slice(-4);
}
