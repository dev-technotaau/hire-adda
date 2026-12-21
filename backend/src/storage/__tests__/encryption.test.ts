/**
 * Identity documents are sealed by the app (R-D7, docs/r2-storage/PLAN.md):
 * one data key per file, wrapped with a key derived from the field
 * encryption key, bound to the file's key in the bucket; a field-key
 * rotation keeps older files readable.
 */
const mockEnv: Record<string, string | undefined> = {};

jest.mock('../../config/env', () => ({ env: mockEnv }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { isEncryptionConfigured, isSealed, openFromStorage, sealForStorage } from '../encryption';

const V1 = '11'.repeat(32);
const V2 = '22'.repeat(32);
const KEY = 'verification-docs/0b9f6f1e.pdf';
const plain = Buffer.from('%PDF-1.7 a passport scan');

beforeEach(() => {
  for (const k of Object.keys(mockEnv)) delete mockEnv[k];
  mockEnv.FIELD_ENCRYPTION_KEY = V1;
  mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
});

describe('sealing identity documents', () => {
  it('is off without a field key', () => {
    delete mockEnv.FIELD_ENCRYPTION_KEY;
    expect(isEncryptionConfigured()).toBe(false);
    expect(() => sealForStorage(plain, KEY)).toThrow('Storage encryption is not configured');
  });

  it('seals and opens a file', () => {
    const { body, metadata } = sealForStorage(plain, KEY);
    expect(body).not.toEqual(plain);
    expect(body.includes(Buffer.from('passport'))).toBe(false);
    expect(isSealed(metadata)).toBe(true);
    expect(metadata).toMatchObject({
      'ha-enc': 'v1',
      'ha-kid': 'v1',
      'ha-size': String(plain.length),
    });
    expect(openFromStorage(body, metadata, KEY)).toEqual(plain);
  });

  it('gives every file its own data key', () => {
    const a = sealForStorage(plain, KEY);
    const b = sealForStorage(plain, KEY);
    expect(a.body).not.toEqual(b.body);
    expect(a.metadata['ha-dek']).not.toEqual(b.metadata['ha-dek']);
  });

  it('never opens a copy put under another key', () => {
    const { body, metadata } = sealForStorage(plain, KEY);
    expect(() => openFromStorage(body, metadata, 'verification-docs/other.pdf')).toThrow();
  });

  it('never opens a changed file', () => {
    const { body, metadata } = sealForStorage(plain, KEY);
    const changed = Buffer.from(body);
    changed[0] ^= 1;
    expect(() => openFromStorage(changed, metadata, KEY)).toThrow();
  });

  it('opens what an earlier key sealed, once that key is retired', () => {
    const sealed = sealForStorage(plain, KEY);
    mockEnv.FIELD_ENCRYPTION_KEY = V2;
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v2';
    mockEnv.FIELD_ENCRYPTION_KEYS = JSON.stringify({ v1: V1 });
    expect(openFromStorage(sealed.body, sealed.metadata, KEY)).toEqual(plain);
    expect(sealForStorage(plain, KEY).metadata['ha-kid']).toBe('v2');
  });

  it('says which key is missing when it is gone', () => {
    const sealed = sealForStorage(plain, KEY);
    mockEnv.FIELD_ENCRYPTION_KEY = V2;
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v2';
    expect(() => openFromStorage(sealed.body, sealed.metadata, KEY)).toThrow(
      'sealed with key "v1", which is not configured'
    );
  });

  it('hands back a file that was never sealed as it is', () => {
    expect(openFromStorage(plain, {}, KEY)).toBe(plain);
  });
});
