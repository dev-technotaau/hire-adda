/**
 * Move private files out of the public bucket (docs/r2-storage/PLAN.md,
 * Phases 3 and 4). Nothing is written or deleted without --apply. Run it in a
 * backend pod (it reads the pod's R2 settings and field key):
 *
 *   node dist/scripts/storage-migrate-private.js                       # what --copy would do
 *   node dist/scripts/storage-migrate-private.js --copy --apply        # Phase 3: copy and check
 *   node dist/scripts/storage-migrate-private.js --delete-originals    # what Phase 4 would delete
 *   node dist/scripts/storage-migrate-private.js --delete-originals --apply   # cannot be undone
 *   node dist/scripts/storage-migrate-private.js --reseal [--apply]    # identity documents onto the current key
 *
 *   --prefix=resumes/      one folder only
 *   --ledger=<file>        where the ledger goes (default /tmp/storage-migration-<time>.jsonl)
 *
 * Order (PLAN.md §9.6): turn R2_PRIVATE_WRITES on first, and restart every
 * workload that writes files (the backend and the ingest worker), so nothing
 * new lands in the public bucket; only then copy. Reads already try both
 * buckets, so turning writes on first is safe.
 *
 * Copy: every file in the public bucket that isn't public (storage/kinds.ts)
 * is copied to the private bucket under the same key by R2 itself
 * (CopyObject: this process sends no bytes, so no outbound burst). With
 * R2_SEAL_IDENTITY_DOCS on, identity documents are read, sealed
 * (storage/encryption.ts) and written instead. A copy already there with the
 * same size is left alone, so it can run again. Each copy is checked (size,
 * type), and the ledger gets one line per file. Short-lived folders
 * (exports, staged uploads) are left to their own cleanup.
 *
 * Delete originals (Phase 4, once private writes are on and the copy is
 * done): a public copy is deleted only when its private copy is there and
 * the same, checked at that moment; an identity document's private copy is
 * also opened and compared byte for byte. A file without such a copy is
 * kept and reported as a failure (exit 1): copy again, then rerun.
 *
 * Reseal: identity documents sealed with an older field key (or not sealed
 * at all) are sealed again with the current one, in place, so a retired key
 * can be dropped (scripts/reencrypt-fields.ts).
 *
 * Identity documents are written or deleted only where NODE_ENV is
 * production: sealed with any other key, production could never open them.
 *
 * The ledger file names every file by key; the console has the totals and
 * each failure.
 */

import crypto from 'crypto';
import fs from 'fs';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { r2Client, R2_BUCKET_NAME, R2_PRIVATE_BUCKET_NAME } from '../config/r2';
import { ENCRYPTED_PREFIXES, isEncryptedKey, visibilityOf } from '../storage/kinds';
import {
  isEncryptionConfigured,
  isSealed,
  openFromStorage,
  sealForStorage,
} from '../storage/encryption';
import { fieldKeysById } from '../utils/encryption';

/** Left to their own cleanup: exports (7 days), staged uploads (a day), retired backups */
const SHORT_LIVED = ['exports/', 'resume-exports/', 'wa-uploads/', 'backups/'];

type Mode = 'copy' | 'delete-originals' | 'reseal';

interface Args {
  mode: Mode;
  apply: boolean;
  prefix: string;
  ledger: string;
}

interface Head {
  size: number;
  type?: string;
  metadata: Record<string, string>;
}

interface Line {
  key: string;
  bucket?: string;
  size?: number;
  action: string;
  verified?: boolean;
  reason?: string;
}

/** Outcomes that leave work undone: printed, and the run exits 1 */
const UNFINISHED = new Set(['failed', 'kept']);

function parseArgs(argv: string[]): Args {
  const value = (name: string) =>
    argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const mode: Mode = argv.includes('--delete-originals')
    ? 'delete-originals'
    : argv.includes('--reseal')
      ? 'reseal'
      : 'copy';
  return {
    mode,
    apply: argv.includes('--apply'),
    prefix: value('prefix') ?? '',
    ledger:
      value('ledger') ??
      `/tmp/storage-migration-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`,
  };
}

function httpStatus(error: unknown): number | undefined {
  return (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}

/** Where identity documents may be written or deleted: with production's key */
function withProductionKey(): boolean {
  return process.env.NODE_ENV === 'production';
}

const NOT_HERE =
  'identity documents are moved only where the production key is (NODE_ENV=production)';

async function* listAll(client: S3Client, bucket: string, prefix: string) {
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })
    );
    for (const o of page.Contents ?? []) {
      if (o.Key) yield { key: o.Key, size: o.Size ?? 0 };
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

async function head(client: S3Client, bucket: string, key: string): Promise<Head | null> {
  try {
    const h = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { size: h.ContentLength ?? 0, type: h.ContentType, metadata: h.Metadata ?? {} };
  } catch (error) {
    if (httpStatus(error) === 404) return null;
    throw error;
  }
}

async function readAll(
  client: S3Client,
  bucket: string,
  key: string
): Promise<{ body: Buffer; type?: string; metadata: Record<string, string> }> {
  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const chunks: Uint8Array[] = [];
  for await (const chunk of res.Body as NodeJS.ReadableStream) chunks.push(chunk as Uint8Array);
  return { body: Buffer.concat(chunks), type: res.ContentType, metadata: res.Metadata ?? {} };
}

/** The file itself, opened when sealed (throws when this process's key can't open it) */
async function plainOf(client: S3Client, bucket: string, key: string): Promise<Buffer> {
  const o = await readAll(client, bucket, key);
  return openFromStorage(o.body, o.metadata, key);
}

const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

/** The file's own size: a sealed copy is checked by its size before sealing */
const plainSize = (h: Head) => (isSealed(h.metadata) ? Number(h.metadata['ha-size']) : h.size);

/** Whether a copy is the same file as its source (same size and type) */
export function sameFile(source: Head, copy: Head): boolean {
  const plain = isSealed(source.metadata) ? plainSize(source) : source.size;
  return plainSize(copy) === plain && (!source.type || !copy.type || source.type === copy.type);
}

/** Files of the public bucket the move is about: not public, not short-lived */
export function isMoved(key: string): boolean {
  return visibilityOf(key) === 'private' && !SHORT_LIVED.some((p) => key.startsWith(p));
}

export async function copyOne(client: S3Client, key: string, apply: boolean): Promise<Line> {
  const source = await head(client, R2_BUCKET_NAME, key);
  if (!source) return { key, action: 'gone' };
  const existing = await head(client, R2_PRIVATE_BUCKET_NAME, key);
  if (existing && sameFile(source, existing)) {
    return { key, size: source.size, action: 'already', verified: true };
  }
  const seal =
    isEncryptedKey(key) &&
    env.R2_SEAL_IDENTITY_DOCS === 'on' &&
    isEncryptionConfigured() &&
    !isSealed(source.metadata);
  if (!apply) return { key, size: source.size, action: seal ? 'would-seal' : 'would-copy' };
  if (isEncryptedKey(key) && !withProductionKey()) {
    return { key, size: source.size, action: 'kept', reason: NOT_HERE };
  }

  if (seal) {
    const sealed = sealForStorage((await readAll(client, R2_BUCKET_NAME, key)).body, key);
    await client.send(
      new PutObjectCommand({
        Bucket: R2_PRIVATE_BUCKET_NAME,
        Key: key,
        Body: sealed.body,
        ContentType: source.type,
        Metadata: sealed.metadata,
      })
    );
  } else {
    // R2 copies the bytes, type and headers itself
    await client.send(
      new CopyObjectCommand({
        Bucket: R2_PRIVATE_BUCKET_NAME,
        Key: key,
        CopySource: encodeURI(`${R2_BUCKET_NAME}/${key}`),
      })
    );
  }
  const copy = await head(client, R2_PRIVATE_BUCKET_NAME, key);
  return {
    key,
    size: source.size,
    action: seal ? 'sealed' : 'copied',
    verified: Boolean(copy && sameFile(source, copy)),
  };
}

export async function deleteOriginal(client: S3Client, key: string, apply: boolean): Promise<Line> {
  const source = await head(client, R2_BUCKET_NAME, key);
  if (!source) return { key, action: 'gone' };
  const copy = await head(client, R2_PRIVATE_BUCKET_NAME, key);
  if (!copy || !sameFile(source, copy)) {
    return {
      key,
      size: source.size,
      action: 'kept',
      reason: copy ? 'the private copy differs' : 'no private copy',
    };
  }
  if (isEncryptedKey(key)) {
    if (apply && !withProductionKey()) {
      return { key, size: source.size, action: 'kept', reason: NOT_HERE };
    }
    // The private copy must open, with this key, to the very same file
    let same = false;
    try {
      same =
        sha256(await plainOf(client, R2_PRIVATE_BUCKET_NAME, key)) ===
        sha256(await plainOf(client, R2_BUCKET_NAME, key));
    } catch {
      same = false;
    }
    if (!same) {
      return {
        key,
        size: source.size,
        action: 'kept',
        reason: 'the private copy does not open to the same file',
      };
    }
  }
  if (!apply) return { key, size: source.size, action: 'would-delete', verified: true };
  await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
  return { key, size: source.size, action: 'deleted', verified: true };
}

export async function resealOne(
  client: S3Client,
  bucket: string,
  key: string,
  apply: boolean
): Promise<Line> {
  const current = fieldKeysById().current;
  if (!current) return { key, bucket, action: 'kept', reason: 'no field key configured' };
  const h = await head(client, bucket, key);
  if (!h) return { key, bucket, action: 'gone' };
  if (isSealed(h.metadata) && h.metadata['ha-kid'] === current.id) {
    return { key, bucket, action: 'current' };
  }
  if (!apply) return { key, bucket, action: isSealed(h.metadata) ? 'would-reseal' : 'would-seal' };
  if (!withProductionKey()) return { key, bucket, action: 'kept', reason: NOT_HERE };
  const o = await readAll(client, bucket, key);
  const plain = openFromStorage(o.body, o.metadata, key);
  const sealed = sealForStorage(plain, key);
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: sealed.body,
      ContentType: o.type,
      Metadata: sealed.metadata,
    })
  );
  // Read back: it opens with this key to the same file
  const back = await plainOf(client, bucket, key).catch(() => null);
  return {
    key,
    bucket,
    action: isSealed(h.metadata) ? 'resealed' : 'sealed',
    verified: Boolean(back && sha256(back) === sha256(plain)),
  };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const client = r2Client;
  if (!client) {
    console.error('[storage-migrate] R2 is not configured');
    return 1;
  }
  if (R2_BUCKET_NAME === R2_PRIVATE_BUCKET_NAME) {
    console.error('[storage-migrate] the public and private buckets are the same bucket');
    return 1;
  }
  if (args.mode === 'copy' && (env.R2_SEAL_IDENTITY_DOCS !== 'on' || !isEncryptionConfigured())) {
    console.warn(
      '[storage-migrate] sealing is off here: identity documents are copied as they are (seal them later with --reseal)'
    );
  }
  console.info(
    `[storage-migrate] ${args.mode}${args.apply ? '' : ' (dry run)'}: ${R2_BUCKET_NAME} -> ${R2_PRIVATE_BUCKET_NAME}` +
      (args.prefix ? `, only ${args.prefix}` : '')
  );

  const ledger = fs.openSync(args.ledger, 'a');
  const tally = new Map<string, number>();
  const unfinished: Line[] = [];
  const record = (line: Line) => {
    fs.writeSync(ledger, `${JSON.stringify({ ...line, at: new Date().toISOString() })}\n`);
    tally.set(line.action, (tally.get(line.action) ?? 0) + 1);
    if (UNFINISHED.has(line.action) || line.verified === false) unfinished.push(line);
  };

  try {
    if (args.mode === 'reseal') {
      const prefixes = ENCRYPTED_PREFIXES.filter((p) => !args.prefix || p.startsWith(args.prefix));
      for (const bucket of [R2_PRIVATE_BUCKET_NAME, R2_BUCKET_NAME]) {
        for (const prefix of prefixes) {
          for await (const o of listAll(client, bucket, prefix)) {
            try {
              record(await resealOne(client, bucket, o.key, args.apply));
            } catch (error) {
              record({ key: o.key, bucket, action: 'failed', reason: (error as Error).message });
            }
          }
        }
      }
    } else {
      for await (const o of listAll(client, R2_BUCKET_NAME, args.prefix)) {
        if (!isMoved(o.key)) continue;
        try {
          record(
            args.mode === 'copy'
              ? await copyOne(client, o.key, args.apply)
              : await deleteOriginal(client, o.key, args.apply)
          );
        } catch (error) {
          record({ key: o.key, size: o.size, action: 'failed', reason: (error as Error).message });
        }
      }
    }
  } finally {
    fs.closeSync(ledger);
  }

  const totals = [...tally.entries()].map(([action, n]) => `${action} ${n}`).join(', ');
  console.info(`[storage-migrate] ${totals || 'nothing to do'}; ledger: ${args.ledger}`);
  for (const f of unfinished) {
    console.error(`[storage-migrate] ${f.action}: ${f.key}${f.reason ? ` (${f.reason})` : ''}`);
  }
  return unfinished.length ? 1 : 0;
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error('[storage-migrate] aborted:', error);
      process.exit(1);
    });
}
