import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CryptoError,
  ENCRYPTION_VERSION,
  decryptApiKey,
  encryptApiKey,
  getApiKeyHint,
  resolveEncryptionKey,
} from './crypto';

const ORIGINAL_SECRET = process.env.API_KEY_ENCRYPTION_SECRET;

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.API_KEY_ENCRYPTION_SECRET;
  } else {
    process.env.API_KEY_ENCRYPTION_SECRET = ORIGINAL_SECRET;
  }
});

describe('resolveEncryptionKey', () => {
  it('accepts 64-char hex, 32-byte base64, 32-byte base64url, and Buffer/Uint8Array keys', () => {
    const raw = crypto.randomBytes(32);
    const hex = raw.toString('hex');
    const base64 = raw.toString('base64');
    const base64url = raw.toString('base64url');
    const uint8 = new Uint8Array(raw);

    expect(resolveEncryptionKey(hex).equals(raw)).toBe(true);
    expect(resolveEncryptionKey(base64).equals(raw)).toBe(true);
    expect(resolveEncryptionKey(base64url).equals(raw)).toBe(true);
    expect(resolveEncryptionKey(raw).equals(raw)).toBe(true);
    expect(resolveEncryptionKey(uint8).equals(raw)).toBe(true);
  });

  it('falls back to process.env.API_KEY_ENCRYPTION_SECRET when secret arg is omitted', () => {
    const raw = crypto.randomBytes(32);
    process.env.API_KEY_ENCRYPTION_SECRET = raw.toString('hex');

    expect(resolveEncryptionKey().equals(raw)).toBe(true);
  });

  it('rejects missing, empty, or wrong-length keys without leaking secret value', () => {
    delete process.env.API_KEY_ENCRYPTION_SECRET;
    expect(() => resolveEncryptionKey()).toThrow(CryptoError);

    process.env.API_KEY_ENCRYPTION_SECRET = '   ';
    expect(() => resolveEncryptionKey()).toThrow(CryptoError);

    const badSecret = 'not-a-valid-32-byte-secret-value';
    expect(() => resolveEncryptionKey(badSecret)).toThrow(CryptoError);
    try {
      resolveEncryptionKey(badSecret);
    } catch (err) {
      expect(err).toBeInstanceOf(CryptoError);
      expect((err as Error).message).not.toContain(badSecret);
    }

    // 16-byte hex (32 chars) instead of 32-byte (64 chars)
    const shortHex = crypto.randomBytes(16).toString('hex');
    expect(() => resolveEncryptionKey(shortHex)).toThrow(CryptoError);

    // 16-byte Buffer instead of 32-byte
    expect(() => resolveEncryptionKey(crypto.randomBytes(16))).toThrow(CryptoError);
  });
});

describe('encryptApiKey and decryptApiKey', () => {
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyBase64 = Buffer.from(keyHex, 'hex').toString('base64');

  it('roundtrips AES-256-GCM encryption with exact v1:<iv>:<tag>:<ciphertext> format', () => {
    const plaintext = 'sk-pylex-live-0123456789abcdef-日本語';
    const encrypted = encryptApiKey(plaintext, keyHex);

    const segments = encrypted.split(':');
    expect(segments).toHaveLength(4);
    expect(segments[0]).toBe(ENCRYPTION_VERSION);

    const iv = Buffer.from(segments[1], 'base64url');
    const tag = Buffer.from(segments[2], 'base64url');
    const ciphertext = Buffer.from(segments[3], 'base64url');

    expect(iv.length).toBe(12);
    expect(tag.length).toBe(16);
    expect(ciphertext.length).toBeGreaterThan(0);

    expect(decryptApiKey(encrypted, keyHex)).toBe(plaintext);
    expect(decryptApiKey(encrypted, keyBase64)).toBe(plaintext);
  });

  it('generates a fresh random 12-byte IV on every encryption', () => {
    const plaintext = 'sk-same-api-key-value-1234';
    const first = encryptApiKey(plaintext, keyHex);
    const second = encryptApiKey(plaintext, keyHex);

    expect(first).not.toBe(second);
    expect(first.split(':')[1]).not.toBe(second.split(':')[1]);
    expect(first.split(':')[3]).not.toBe(second.split(':')[3]);

    expect(decryptApiKey(first, keyHex)).toBe(plaintext);
    expect(decryptApiKey(second, keyHex)).toBe(plaintext);
  });

  it('uses process.env.API_KEY_ENCRYPTION_SECRET when no explicit key is passed', () => {
    process.env.API_KEY_ENCRYPTION_SECRET = keyBase64;
    const plaintext = 'sk-openrouter-v1-abcd9999';

    const encrypted = encryptApiKey(plaintext);
    expect(decryptApiKey(encrypted)).toBe(plaintext);
  });

  it('rejects empty or whitespace-only plaintext and payloads', () => {
    expect(() => encryptApiKey('', keyHex)).toThrow(CryptoError);
    expect(() => encryptApiKey('   \n\t  ', keyHex)).toThrow(CryptoError);
    expect(() => decryptApiKey('', keyHex)).toThrow(CryptoError);
    expect(() => decryptApiKey('   ', keyHex)).toThrow(CryptoError);
  });

  it('rejects unsupported versions and malformed payload formats', () => {
    const encrypted = encryptApiKey('sk-valid-key-5678', keyHex);
    const [, iv, tag, ciphertext] = encrypted.split(':');

    expect(() => decryptApiKey(`v2:${iv}:${tag}:${ciphertext}`, keyHex)).toThrow(
      CryptoError,
    );
    expect(() => decryptApiKey(`v1:${iv}:${tag}`, keyHex)).toThrow(CryptoError);
    expect(() =>
      decryptApiKey(`v1:${iv}:${tag}:${ciphertext}:extra`, keyHex),
    ).toThrow(CryptoError);
    expect(() =>
      decryptApiKey(`v1:not!valid:${tag}:${ciphertext}`, keyHex),
    ).toThrow(CryptoError);
    // Non-canonical base64url (extra padding `=`)
    expect(() =>
      decryptApiKey(`v1:${iv}=:${tag}:${ciphertext}`, keyHex),
    ).toThrow(CryptoError);
  });

  it('rejects invalid IV length and invalid auth tag length', () => {
    const encrypted = encryptApiKey('sk-valid-key-5678', keyHex);
    const [, iv, tag, ciphertext] = encrypted.split(':');

    const badIv16 = crypto.randomBytes(16).toString('base64url');
    const badIv8 = crypto.randomBytes(8).toString('base64url');
    const badTag12 = crypto.randomBytes(12).toString('base64url');

    expect(() =>
      decryptApiKey(`v1:${badIv16}:${tag}:${ciphertext}`, keyHex),
    ).toThrow(CryptoError);
    expect(() =>
      decryptApiKey(`v1:${badIv8}:${tag}:${ciphertext}`, keyHex),
    ).toThrow(CryptoError);
    expect(() =>
      decryptApiKey(`v1:${iv}:${badTag12}:${ciphertext}`, keyHex),
    ).toThrow(CryptoError);
  });

  it('rejects tampered auth tag, tampered ciphertext, tampered IV, and wrong key without leaking secrets', () => {
    const apiKey = 'sk-top-secret-api-key-9876';
    const encrypted = encryptApiKey(apiKey, keyHex);
    const [version, ivStr, tagStr, ctStr] = encrypted.split(':');

    const flipFirstByte = (b64url: string): string => {
      const buf = Buffer.from(b64url, 'base64url');
      buf[0] ^= 0xff;
      return buf.toString('base64url');
    };

    const tamperedTag = `${version}:${ivStr}:${flipFirstByte(tagStr)}:${ctStr}`;
    const tamperedCt = `${version}:${ivStr}:${tagStr}:${flipFirstByte(ctStr)}`;
    const tamperedIv = `${version}:${flipFirstByte(ivStr)}:${tagStr}:${ctStr}`;
    const wrongKey = crypto.randomBytes(32).toString('hex');

    for (const [payload, key] of [
      [tamperedTag, keyHex],
      [tamperedCt, keyHex],
      [tamperedIv, keyHex],
      [encrypted, wrongKey],
    ] as const) {
      let caught: unknown;
      try {
        decryptApiKey(payload, key);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(CryptoError);
      const message = (caught as Error).message;
      expect(message).not.toContain(apiKey);
      expect(message).not.toContain(keyHex);
      expect(message).not.toContain(wrongKey);
    }
  });
});

describe('getApiKeyHint', () => {
  it('returns the last 4 characters for normal keys', () => {
    expect(getApiKeyHint('sk-proj-1234567890abcd')).toBe('abcd');
    expect(getApiKeyHint('  sk-test-9999  ')).toBe('9999');
  });

  it('masks keys with length <= 4 and returns empty string for blank inputs', () => {
    expect(getApiKeyHint('abcd')).toBe('****');
    expect(getApiKeyHint('xy')).toBe('****');
    expect(getApiKeyHint('')).toBe('');
    expect(getApiKeyHint('   ')).toBe('');
  });
});
