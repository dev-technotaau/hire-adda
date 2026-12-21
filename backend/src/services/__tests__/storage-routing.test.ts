/**
 * Private by default (docs/r2-storage/PLAN.md, 21 Dec 2026): each storage
 * call picks its bucket from the key's folder. Public folders stay in the
 * public bucket; every other file is read from the private bucket first and
 * then, while files move, from the public one (counted); it is written to the
 * private bucket once R2_PRIVATE_WRITES is on, and deleted from both.
 */
import { Readable } from 'stream';

const send = jest.fn();
const uploads: Array<Record<string, unknown>> = [];
const mockEnv: Record<string, string | undefined> = {
  R2_PRIVATE_WRITES: 'off',
  R2_LEGACY_FALLBACK: 'on',
};

jest.mock('../../config/r2', () => ({
  r2Client: { send: (...args: unknown[]) => send(...args) },
  R2_BUCKET_NAME: 'pub',
  R2_PRIVATE_BUCKET_NAME: 'priv',
}));
jest.mock('../../config/env', () => ({ env: mockEnv }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../utils/file-scan', () => ({ scanFile: () => ({ safe: true }) }));
jest.mock('@aws-sdk/lib-storage', () => ({
  Upload: jest.fn().mockImplementation(({ params }: { params: Record<string, unknown> }) => ({
    done: async () => {
      uploads.push(params);
    },
  })),
}));
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(
    async (
      _client: unknown,
      cmd: { input: { Bucket: string; Key: string } },
      opts: { expiresIn: number }
    ) => `https://signed/${cmd.input.Bucket}/${cmd.input.Key}?ttl=${opts.expiresIn}`
  ),
}));

import {
  copyR2Object,
  deleteFileFromR2,
  downloadFileFromR2,
  getObjectStream,
  getSignedDownloadUrl,
  getSignedUploadUrl,
  listObjectKeys,
  putBufferToR2,
  r2ObjectMissing,
  readBucketsFor,
  StorageFileMissingError,
  storageLegacyFallbackTotal,
  writeBucketFor,
} from '../storage.service';

/** An error as the S3 client throws it */
const s3Error = (name: string, status: number) =>
  Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

type Input = { Bucket: string; Key?: string; Prefix?: string; ContinuationToken?: string } & Record<
  string,
  unknown
>;
/** What each bucket holds, and how send() answers from it */
let buckets: Record<string, Map<string, { body: Buffer; metadata?: Record<string, string> }>>;

function answer(cmd: { constructor: { name: string }; input: Input }) {
  const { Bucket, Key } = cmd.input;
  const store = buckets[Bucket];
  if (!store) throw s3Error('NoSuchBucket', 404);
  switch (cmd.constructor.name) {
    case 'GetObjectCommand': {
      const o = store.get(Key!);
      if (!o) throw s3Error('NoSuchKey', 404);
      return {
        Body: Readable.from([o.body]),
        ContentLength: o.body.length,
        Metadata: o.metadata ?? {},
        ContentType: 'application/pdf',
      };
    }
    case 'HeadObjectCommand': {
      if (!store.has(Key!)) throw s3Error('NotFound', 404);
      return {};
    }
    case 'DeleteObjectCommand':
      store.delete(Key!);
      return {};
    case 'CopyObjectCommand': {
      const [srcBucket, ...rest] = String(cmd.input.CopySource).split('/');
      const src = buckets[srcBucket]?.get(rest.join('/'));
      if (!src) throw s3Error('NoSuchKey', 404);
      store.set(Key!, src);
      return {};
    }
    case 'ListObjectsV2Command': {
      const keys = [...store.keys()].filter((k) => k.startsWith(cmd.input.Prefix ?? '')).sort();
      return {
        Contents: keys.map((k) => ({ Key: k, Size: store.get(k)!.body.length })),
        IsTruncated: false,
      };
    }
  }
  throw new Error(`unexpected ${cmd.constructor.name}`);
}

const calls = () =>
  send.mock.calls.map(
    ([cmd]) => `${cmd.constructor.name.replace('Command', '')} ${cmd.input.Bucket}`
  );

async function fallbacks(folder: string): Promise<number> {
  const { values } = await storageLegacyFallbackTotal.get();
  return values.find((v) => v.labels.folder === folder)?.value ?? 0;
}

beforeEach(() => {
  jest.clearAllMocks();
  uploads.length = 0;
  buckets = { pub: new Map(), priv: new Map() };
  send.mockImplementation(async (cmd) => answer(cmd));
  mockEnv.R2_PRIVATE_WRITES = 'off';
  mockEnv.R2_LEGACY_FALLBACK = 'on';
  delete mockEnv.FIELD_ENCRYPTION_KEY;
  delete mockEnv.FIELD_ENCRYPTION_KEY_ID;
  delete mockEnv.FIELD_ENCRYPTION_KEYS;
  delete mockEnv.R2_SEAL_IDENTITY_DOCS;
});

describe('which bucket', () => {
  it('keeps community media and email images public, whatever the switches', () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    for (const key of ['community/2026-12/a.jpg', 'email-assets/b.png']) {
      expect(writeBucketFor(key)).toBe('pub');
      expect(readBucketsFor(key)).toEqual(['pub']);
    }
  });

  it('writes private files where they always were until private writes are on', () => {
    expect(writeBucketFor('resumes/a.pdf')).toBe('pub');
    expect(readBucketsFor('resumes/a.pdf')).toEqual(['priv', 'pub']);
  });

  it('writes private files to the private bucket once they are on, reading the old copies too', () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    expect(writeBucketFor('invoices/pdf/a.pdf')).toBe('priv');
    expect(readBucketsFor('invoices/pdf/a.pdf')).toEqual(['priv', 'pub']);
  });

  it('reads only the private bucket once the fallback is off as well', () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    mockEnv.R2_LEGACY_FALLBACK = 'off';
    expect(readBucketsFor('resumes/a.pdf')).toEqual(['priv']);
  });

  it('keeps the fallback while private writes are off, even when it is switched off', () => {
    mockEnv.R2_LEGACY_FALLBACK = 'off';
    expect(readBucketsFor('resumes/a.pdf')).toEqual(['priv', 'pub']);
  });

  it('treats a folder nobody listed as private', () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    expect(writeBucketFor('something-new/x.bin')).toBe('priv');
    expect(writeBucketFor('/community-ish/x.bin')).toBe('priv');
  });
});

describe('reading', () => {
  it('reads the private bucket first', async () => {
    buckets.priv.set('resumes/a.pdf', { body: Buffer.from('private copy') });
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('old copy') });
    await expect(downloadFileFromR2('resumes/a.pdf')).resolves.toEqual(Buffer.from('private copy'));
    expect(calls()).toEqual(['GetObject priv']);
  });

  it('falls back to the public bucket, and counts it', async () => {
    buckets.pub.set('resumes/b.pdf', { body: Buffer.from('old copy') });
    const before = await fallbacks('resumes');
    await expect(downloadFileFromR2('resumes/b.pdf')).resolves.toEqual(Buffer.from('old copy'));
    expect(calls()).toEqual(['GetObject priv', 'GetObject pub']);
    expect(await fallbacks('resumes')).toBe(before + 1);
  });

  it('reads the old copy when the private bucket fails', async () => {
    buckets.pub.set('resumes/c.pdf', { body: Buffer.from('old copy') });
    send.mockImplementationOnce(async () => {
      throw s3Error('AccessDenied', 403);
    });
    await expect(downloadFileFromR2('resumes/c.pdf')).resolves.toEqual(Buffer.from('old copy'));
    expect(calls()).toEqual(['GetObject priv', 'GetObject pub']);
  });

  it('reports a failure, never "missing", when no bucket has the file and one failed', async () => {
    send.mockImplementationOnce(async () => {
      throw s3Error('InternalError', 500);
    });
    const failure = await downloadFileFromR2('resumes/none.pdf').catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(StorageFileMissingError);
    expect(failure).toMatchObject({ message: 'Failed to download file from storage' });
  });

  it('says a file missing from both is missing', async () => {
    await expect(downloadFileFromR2('resumes/none.pdf')).rejects.toBeInstanceOf(
      StorageFileMissingError
    );
    await expect(r2ObjectMissing('resumes/none.pdf')).resolves.toBe(true);
  });

  it('finds a file in either bucket for the missing check', async () => {
    buckets.pub.set('resumes/d.pdf', { body: Buffer.from('x') });
    await expect(r2ObjectMissing('resumes/d.pdf')).resolves.toBe(false);
  });

  it('streams from the first bucket that has it', async () => {
    buckets.pub.set('whatsapp-media/m.jpg', { body: Buffer.from('jpeg') });
    const out = await getObjectStream('whatsapp-media/m.jpg');
    expect(out.status).toBe(200);
    expect(calls()).toEqual(['GetObject priv', 'GetObject pub']);
  });

  it('says a stream of a missing file is missing', async () => {
    await expect(getObjectStream('whatsapp-media/none.jpg')).rejects.toBeInstanceOf(
      StorageFileMissingError
    );
  });
});

describe('deleting', () => {
  it('deletes a private file from both buckets', async () => {
    buckets.priv.set('resumes/a.pdf', { body: Buffer.from('a') });
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('a') });
    await deleteFileFromR2('resumes/a.pdf');
    expect(calls()).toEqual(['DeleteObject priv', 'DeleteObject pub']);
    expect(buckets.priv.has('resumes/a.pdf') || buckets.pub.has('resumes/a.pdf')).toBe(false);
  });

  it('deletes a public file from the public bucket only', async () => {
    await deleteFileFromR2('community/a.jpg');
    expect(calls()).toEqual(['DeleteObject pub']);
  });

  it('still deletes the old copy when the private bucket fails, and reports the failure', async () => {
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('a') });
    send.mockImplementationOnce(async () => {
      throw s3Error('ServiceUnavailable', 503);
    });
    await expect(deleteFileFromR2('resumes/a.pdf')).rejects.toThrow(
      'Failed to delete file from storage'
    );
    expect(calls()).toEqual(['DeleteObject priv', 'DeleteObject pub']);
    expect(buckets.pub.has('resumes/a.pdf')).toBe(false);
  });

  it('still deletes the old copy when the private bucket is missing', async () => {
    delete (buckets as Record<string, unknown>).priv;
    buckets.pub.set('resumes/a.pdf', { body: Buffer.from('a') });
    await deleteFileFromR2('resumes/a.pdf');
    expect(buckets.pub.has('resumes/a.pdf')).toBe(false);
  });
});

describe('signed links', () => {
  it('caps a private file’s link at 5 minutes, in the bucket that has it', async () => {
    buckets.pub.set('ingest/exports/r.csv', { body: Buffer.from('x') });
    await expect(getSignedDownloadUrl('ingest/exports/r.csv', 600)).resolves.toBe(
      'https://signed/pub/ingest/exports/r.csv?ttl=300'
    );
    buckets.priv.set('ingest/exports/r.csv', { body: Buffer.from('x') });
    await expect(getSignedDownloadUrl('ingest/exports/r.csv', 60)).resolves.toBe(
      'https://signed/priv/ingest/exports/r.csv?ttl=60'
    );
  });

  it('never gives a link to an identity document', async () => {
    await expect(getSignedDownloadUrl('verification-docs/a.pdf', 60)).rejects.toThrow(
      'Identity documents are served only through the API'
    );
    await expect(
      getSignedUploadUrl('company-claim-docs/private/a.pdf', 'application/pdf')
    ).rejects.toThrow('Identity documents are uploaded through the API');
  });

  it('keeps a public file’s link as long as asked', async () => {
    buckets.pub.set('community/a.jpg', { body: Buffer.from('x') });
    await expect(getSignedDownloadUrl('community/a.jpg', 3600)).resolves.toBe(
      'https://signed/pub/community/a.jpg?ttl=3600'
    );
  });

  it('signs an upload into the bucket the file belongs in', async () => {
    await expect(getSignedUploadUrl('wa-uploads/x.pdf', 'application/pdf')).resolves.toMatch(
      'https://signed/pub/wa-uploads/x.pdf'
    );
    mockEnv.R2_PRIVATE_WRITES = 'on';
    await expect(getSignedUploadUrl('wa-uploads/x.pdf', 'application/pdf')).resolves.toMatch(
      'https://signed/priv/wa-uploads/x.pdf'
    );
  });
});

describe('listing', () => {
  it('walks the private bucket, then the public one', async () => {
    buckets.priv.set('wa-uploads/new.pdf', { body: Buffer.from('n') });
    buckets.pub.set('wa-uploads/old.pdf', { body: Buffer.from('o') });
    const seen: string[] = [];
    let token: string | undefined;
    let pages = 0;
    do {
      const page = await listObjectKeys('wa-uploads/', token);
      seen.push(...page.objects.map((o) => o.key));
      token = page.nextToken;
      pages++;
    } while (token && pages < 10);
    expect(seen).toEqual(['wa-uploads/new.pdf', 'wa-uploads/old.pdf']);
    expect(calls()).toEqual(['ListObjectsV2 priv', 'ListObjectsV2 pub']);
  });

  it('carries a bucket’s own continuation token', async () => {
    send.mockImplementationOnce(async () => ({
      Contents: [{ Key: 'exports/a' }],
      IsTruncated: true,
      NextContinuationToken: 'abc',
    }));
    const first = await listObjectKeys('exports/');
    expect(first.nextToken).toBe('0|abc');
    await listObjectKeys('exports/', first.nextToken);
    expect(send.mock.calls[1][0].input).toMatchObject({ Bucket: 'priv', ContinuationToken: 'abc' });
  });

  it('keeps walking both buckets once the fallback is off, so cleanups see what was left', async () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    mockEnv.R2_LEGACY_FALLBACK = 'off';
    buckets.pub.set('exports/u/x/a.xlsx', { body: Buffer.from('x') });
    const first = await listObjectKeys('exports/');
    expect(first.nextToken).toBe('1|');
    const second = await listObjectKeys('exports/', first.nextToken);
    expect(second.objects.map((o) => o.key)).toEqual(['exports/u/x/a.xlsx']);
  });

  it('lists a public folder in the public bucket only', async () => {
    const page = await listObjectKeys('community/');
    expect(page.nextToken).toBeUndefined();
    expect(calls()).toEqual(['ListObjectsV2 pub']);
  });
});

describe('writing and copying', () => {
  it('puts a private file where private writes say', async () => {
    await putBufferToR2(Buffer.from('a'), 'invoices/pdf/a.pdf', 'application/pdf');
    mockEnv.R2_PRIVATE_WRITES = 'on';
    await putBufferToR2(Buffer.from('a'), 'invoices/pdf/b.pdf', 'application/pdf');
    await putBufferToR2(Buffer.from('a'), 'community/c.jpg', 'image/jpeg');
    expect(uploads.map((u) => `${u.Bucket} ${u.Key}`)).toEqual([
      'pub invoices/pdf/a.pdf',
      'priv invoices/pdf/b.pdf',
      'pub community/c.jpg',
    ]);
  });

  it('copies from the bucket that has the source into the one the copy belongs in', async () => {
    mockEnv.R2_PRIVATE_WRITES = 'on';
    buckets.pub.set('wa-uploads/s.pdf', { body: Buffer.from('staged') });
    await copyR2Object('wa-uploads/s.pdf', 'whatsapp-auto-media/s.pdf');
    expect(buckets.priv.get('whatsapp-auto-media/s.pdf')?.body).toEqual(Buffer.from('staged'));
    const copy = send.mock.calls.filter(([c]) => c.constructor.name === 'CopyObjectCommand');
    expect(copy.map(([c]) => c.input.CopySource)).toEqual([
      'priv/wa-uploads/s.pdf',
      'pub/wa-uploads/s.pdf',
    ]);
  });
});

describe('identity documents', () => {
  const KEY = 'ab'.repeat(32);

  it('are stored as they were when no encryption key is set', async () => {
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    await putBufferToR2(Buffer.from('%PDF-id'), 'verification-docs/a.pdf', 'application/pdf');
    expect(uploads[0].Body).toEqual(Buffer.from('%PDF-id'));
    expect(uploads[0].Metadata).toBeUndefined();
  });

  it('are stored as they were while sealing is off, even with a key', async () => {
    mockEnv.FIELD_ENCRYPTION_KEY = KEY;
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
    await putBufferToR2(Buffer.from('%PDF-id'), 'verification-docs/a.pdf', 'application/pdf');
    expect(uploads[0].Body).toEqual(Buffer.from('%PDF-id'));
    expect(uploads[0].Metadata).toBeUndefined();
  });

  it('are sealed with a key, and opened on every read', async () => {
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = KEY;
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
    const plain = Buffer.from('%PDF-1.7 passport scan');
    await putBufferToR2(plain, 'verification-docs/p.pdf', 'application/pdf');
    const stored = uploads[0];
    expect(stored.Body).not.toEqual(plain);
    expect(stored.Metadata).toMatchObject({ 'ha-enc': 'v1', 'ha-kid': 'v1' });
    buckets.pub.set('verification-docs/p.pdf', {
      body: stored.Body as Buffer,
      metadata: stored.Metadata as Record<string, string>,
    });

    await expect(downloadFileFromR2('verification-docs/p.pdf')).resolves.toEqual(plain);
    const stream = await getObjectStream('verification-docs/p.pdf', 'bytes=0-3');
    const chunks: Buffer[] = [];
    for await (const c of stream.body) chunks.push(Buffer.from(c as Uint8Array));
    expect(Buffer.concat(chunks)).toEqual(plain);
    expect(stream.status).toBe(200);
    expect(stream.contentLength).toBe(plain.length);
  });

  it('are sealed again under the new key when copied', async () => {
    mockEnv.R2_SEAL_IDENTITY_DOCS = 'on';
    mockEnv.FIELD_ENCRYPTION_KEY = KEY;
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
    const plain = Buffer.from('%PDF claim letter');
    await putBufferToR2(plain, 'company-claim-docs/private/a.pdf', 'application/pdf');
    buckets.pub.set('company-claim-docs/private/a.pdf', {
      body: uploads[0].Body as Buffer,
      metadata: uploads[0].Metadata as Record<string, string>,
    });
    await copyR2Object('company-claim-docs/private/a.pdf', 'company-claim-docs/private/b.pdf');
    const copy = uploads[1];
    expect(copy.Key).toBe('company-claim-docs/private/b.pdf');
    buckets.pub.set('company-claim-docs/private/b.pdf', {
      body: copy.Body as Buffer,
      metadata: copy.Metadata as Record<string, string>,
    });
    await expect(downloadFileFromR2('company-claim-docs/private/b.pdf')).resolves.toEqual(plain);
  });
});
