/**
 * The move of private files out of the public bucket (docs/r2-storage/PLAN.md,
 * Phases 3 and 4): a dry run writes nothing; a copy is checked; a second run
 * changes nothing; an original is deleted only when its private copy is there
 * and the same (an identity document opened and compared byte for byte);
 * identity documents are sealed on the way, and handled only where the
 * production key is.
 */
const mockEnv: Record<string, string | undefined> = {};

jest.mock('../../config/r2', () => ({
  r2Client: null,
  R2_BUCKET_NAME: 'pub',
  R2_PRIVATE_BUCKET_NAME: 'priv',
}));
jest.mock('../../config/env', () => ({ env: mockEnv }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { Readable } from 'stream';
import type { S3Client } from '@aws-sdk/client-s3';
import { openFromStorage } from '../../storage/encryption';
import { copyOne, deleteOriginal, isMoved, resealOne, sameFile } from '../storage-migrate-private';

interface Stored {
  body: Buffer;
  type?: string;
  metadata?: Record<string, string>;
}

let buckets: Record<string, Map<string, Stored>>;
const sent: string[] = [];

const notFound = () => Object.assign(new Error('NotFound'), { $metadata: { httpStatusCode: 404 } });

/** An S3 client over two in-memory buckets */
const client = {
  async send(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
    const name = cmd.constructor.name.replace('Command', '');
    const bucket = String(cmd.input.Bucket);
    const key = String(cmd.input.Key);
    sent.push(`${name} ${bucket}`);
    const store = buckets[bucket];
    switch (name) {
      case 'HeadObject': {
        const o = store.get(key);
        if (!o) throw notFound();
        return { ContentLength: o.body.length, ContentType: o.type, Metadata: o.metadata };
      }
      case 'GetObject': {
        const o = store.get(key);
        if (!o) throw notFound();
        return { Body: Readable.from([o.body]), ContentType: o.type, Metadata: o.metadata };
      }
      case 'CopyObject': {
        const [from, ...rest] = String(cmd.input.CopySource).split('/');
        const o = buckets[from].get(decodeURI(rest.join('/')));
        if (!o) throw notFound();
        store.set(key, { ...o });
        return {};
      }
      case 'PutObject':
        store.set(key, {
          body: cmd.input.Body as Buffer,
          type: cmd.input.ContentType as string,
          metadata: cmd.input.Metadata as Record<string, string>,
        });
        return {};
      case 'DeleteObject':
        store.delete(key);
        return {};
    }
    throw new Error(`unexpected ${name}`);
  },
} as unknown as S3Client;

const nodeEnv = process.env.NODE_ENV;
/** Where identity documents may be written: a backend pod */
const inProduction = () => {
  process.env.NODE_ENV = 'production';
};

beforeEach(() => {
  buckets = { pub: new Map(), priv: new Map() };
  sent.length = 0;
  for (const k of Object.keys(mockEnv)) delete mockEnv[k];
});

afterEach(() => {
  process.env.NODE_ENV = nodeEnv;
});

describe('what moves', () => {
  it('moves every file that is not public, but not short-lived ones', () => {
    expect(isMoved('resumes/a.pdf')).toBe(true);
    expect(isMoved('invoices/pdf/a.pdf')).toBe(true);
    expect(isMoved('something-unlisted/a.bin')).toBe(true);
    expect(isMoved('community/a.jpg')).toBe(false);
    expect(isMoved('email-assets/a.png')).toBe(false);
    expect(isMoved('exports/a.xlsx')).toBe(false);
    expect(isMoved('wa-uploads/a.pdf')).toBe(false);
  });

  it('compares a sealed copy by its size before sealing', () => {
    const source = { size: 10, type: 'application/pdf', metadata: {} };
    expect(
      sameFile(source, {
        size: 38,
        type: 'application/pdf',
        metadata: { 'ha-enc': 'v1', 'ha-size': '10' },
      })
    ).toBe(true);
    expect(sameFile(source, { size: 10, type: 'image/png', metadata: {} })).toBe(false);
    expect(sameFile(source, { size: 9, type: 'application/pdf', metadata: {} })).toBe(false);
  });
});

describe('copying', () => {
  it('writes nothing on a dry run', async () => {
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('%PDF-a'), type: 'application/pdf' });
    await expect(copyOne(client, 'resumes/a.pdf', false)).resolves.toMatchObject({
      action: 'would-copy',
    });
    expect(buckets.priv.size).toBe(0);
  });

  it('copies by R2 itself and checks the copy; a second run changes nothing', async () => {
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('%PDF-a'), type: 'application/pdf' });
    await expect(copyOne(client, 'resumes/a.pdf', true)).resolves.toMatchObject({
      action: 'copied',
      verified: true,
    });
    expect(sent).toContain('CopyObject priv');
    sent.length = 0;
    await expect(copyOne(client, 'resumes/a.pdf', true)).resolves.toMatchObject({
      action: 'already',
      verified: true,
    });
    expect(sent.some((s) => s.startsWith('CopyObject') || s.startsWith('PutObject'))).toBe(false);
  });

  it('copies again over a copy that differs', async () => {
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('%PDF-full'), type: 'application/pdf' });
    buckets.priv.set('resumes/a.pdf', { body: Buffer.from('%PDF'), type: 'application/pdf' });
    await expect(copyOne(client, 'resumes/a.pdf', true)).resolves.toMatchObject({
      action: 'copied',
      verified: true,
    });
  });

  it('seals an identity document on the way, where the key is and sealing is on', async () => {
    inProduction();
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = '33'.repeat(32);
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
    const plain = Buffer.from('%PDF id card');
    buckets.pub.set('verification-docs/a.pdf', { body: plain, type: 'application/pdf' });
    await expect(copyOne(client, 'verification-docs/a.pdf', true)).resolves.toMatchObject({
      action: 'sealed',
      verified: true,
    });
    const copy = buckets.priv.get('verification-docs/a.pdf')!;
    expect(copy.body).not.toEqual(plain);
    expect(openFromStorage(copy.body, copy.metadata!, 'verification-docs/a.pdf')).toEqual(plain);
  });

  it('copies an identity document as it is while sealing is off', async () => {
    inProduction();
    mockEnv.FIELD_ENCRYPTION_KEY = '33'.repeat(32);
    buckets.pub.set('verification-docs/a.pdf', {
      body: Buffer.from('%PDF'),
      type: 'application/pdf',
    });
    await expect(copyOne(client, 'verification-docs/a.pdf', true)).resolves.toMatchObject({
      action: 'copied',
    });
    expect(buckets.priv.get('verification-docs/a.pdf')?.body).toEqual(Buffer.from('%PDF'));
  });

  it('never writes an identity document outside production (another key would seal it)', async () => {
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = '33'.repeat(32);
    buckets.pub.set('verification-docs/a.pdf', {
      body: Buffer.from('%PDF'),
      type: 'application/pdf',
    });
    await expect(copyOne(client, 'verification-docs/a.pdf', true)).resolves.toMatchObject({
      action: 'kept',
    });
    expect(buckets.priv.size).toBe(0);
  });
});

describe('deleting originals', () => {
  it('keeps a public copy that has no private copy', async () => {
    buckets.pub.set('invoices/pdf/a.pdf', { body: Buffer.from('%PDF'), type: 'application/pdf' });
    await expect(deleteOriginal(client, 'invoices/pdf/a.pdf', true)).resolves.toMatchObject({
      action: 'kept',
      reason: 'no private copy',
    });
    expect(buckets.pub.has('invoices/pdf/a.pdf')).toBe(true);
  });

  it('keeps a public copy whose private copy differs', async () => {
    buckets.pub.set('invoices/pdf/a.pdf', { body: Buffer.from('%PDF-1'), type: 'application/pdf' });
    buckets.priv.set('invoices/pdf/a.pdf', { body: Buffer.from('%PDF'), type: 'application/pdf' });
    await expect(deleteOriginal(client, 'invoices/pdf/a.pdf', true)).resolves.toMatchObject({
      action: 'kept',
    });
  });

  it('deletes nothing on a dry run, and the original once its copy is checked', async () => {
    buckets.pub.set('invoices/pdf/a.pdf', { body: Buffer.from('%PDF'), type: 'application/pdf' });
    buckets.priv.set('invoices/pdf/a.pdf', { body: Buffer.from('%PDF'), type: 'application/pdf' });
    await expect(deleteOriginal(client, 'invoices/pdf/a.pdf', false)).resolves.toMatchObject({
      action: 'would-delete',
    });
    expect(buckets.pub.has('invoices/pdf/a.pdf')).toBe(true);
    await expect(deleteOriginal(client, 'invoices/pdf/a.pdf', true)).resolves.toMatchObject({
      action: 'deleted',
    });
    expect(buckets.pub.has('invoices/pdf/a.pdf')).toBe(false);
    expect(buckets.priv.has('invoices/pdf/a.pdf')).toBe(true);
  });
});

describe('deleting identity documents', () => {
  const KEY = 'verification-docs/a.pdf';
  const plain = Buffer.from('%PDF id card');

  it('deletes the original once its sealed copy opens to the same file', async () => {
    inProduction();
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = '66'.repeat(32);
    buckets.pub.set(KEY, { body: plain, type: 'application/pdf' });
    await copyOne(client, KEY, true);
    await expect(deleteOriginal(client, KEY, true)).resolves.toMatchObject({ action: 'deleted' });
    expect(buckets.pub.has(KEY)).toBe(false);
  });

  it('keeps the original when the copy was sealed with another key', async () => {
    inProduction();
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = '66'.repeat(32);
    buckets.pub.set(KEY, { body: plain, type: 'application/pdf' });
    await copyOne(client, KEY, true);
    // This process has another key under the same id: production can't open that copy either
    mockEnv.FIELD_ENCRYPTION_KEY = '77'.repeat(32);
    await expect(deleteOriginal(client, KEY, true)).resolves.toMatchObject({
      action: 'kept',
      reason: 'the private copy does not open to the same file',
    });
    expect(buckets.pub.has(KEY)).toBe(true);
  });

  it('deletes no identity document outside production', async () => {
    buckets.pub.set(KEY, { body: plain, type: 'application/pdf' });
    buckets.priv.set(KEY, { body: plain, type: 'application/pdf' });
    await expect(deleteOriginal(client, KEY, true)).resolves.toMatchObject({ action: 'kept' });
    expect(buckets.pub.has(KEY)).toBe(true);
  });
});

describe('resealing', () => {
  it('moves a document sealed with a retired key onto the current one', async () => {
    inProduction();
    mockEnv.FIELD_ENCRYPTION_KEY = '44'.repeat(32);
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
    const plain = Buffer.from('%PDF claim');
    buckets.priv.set('company-claim-docs/private/a.pdf', { body: plain, type: 'application/pdf' });
    await resealOne(client, 'priv', 'company-claim-docs/private/a.pdf', true);
    mockEnv.FIELD_ENCRYPTION_KEYS = JSON.stringify({ v1: '44'.repeat(32) });
    mockEnv.FIELD_ENCRYPTION_KEY = '55'.repeat(32);
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v2';
    await expect(
      resealOne(client, 'priv', 'company-claim-docs/private/a.pdf', true)
    ).resolves.toMatchObject({ action: 'resealed', verified: true });
    const doc = buckets.priv.get('company-claim-docs/private/a.pdf')!;
    expect(doc.metadata?.['ha-kid']).toBe('v2');
    expect(openFromStorage(doc.body, doc.metadata!, 'company-claim-docs/private/a.pdf')).toEqual(
      plain
    );
    await expect(
      resealOne(client, 'priv', 'company-claim-docs/private/a.pdf', true)
    ).resolves.toMatchObject({ action: 'current' });
  });

  it('reseals nothing outside production', async () => {
    mockEnv.FIELD_ENCRYPTION_KEY = '44'.repeat(32);
    const plain = Buffer.from('%PDF claim');
    buckets.priv.set('company-claim-docs/private/a.pdf', { body: plain, type: 'application/pdf' });
    await expect(
      resealOne(client, 'priv', 'company-claim-docs/private/a.pdf', true)
    ).resolves.toMatchObject({ action: 'kept' });
    expect(buckets.priv.get('company-claim-docs/private/a.pdf')?.body).toEqual(plain);
  });
});
