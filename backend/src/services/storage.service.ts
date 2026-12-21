import { r2Client, R2_BUCKET_NAME, R2_PRIVATE_BUCKET_NAME } from '../config/r2';
import { env } from '../config/env';
import logger from '../config/logger';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
// Node's own v4 UUID: the uuid package (v14) is ES-module-only, which CI's Jest can't load
import { randomUUID as uuidv4 } from 'crypto';
import path from 'path';
import { Readable } from 'stream';
import client from 'prom-client';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { scanFile } from '../utils/file-scan';
import { AppError } from '../middleware/error';
import { folderLabel, isEncryptedKey, visibilityOf } from '../storage/kinds';
import {
  isEncryptionConfigured,
  isSealed,
  openFromStorage,
  sealForStorage,
} from '../storage/encryption';

const tracer = trace.getTracer('storage-service');

/*
 * Two buckets (docs/r2-storage/PLAN.md, 21 Dec 2026). A key's first folder
 * decides which one it belongs in (storage/kinds.ts): community/ and
 * email-assets/ are public (R2_BUCKET_NAME, served at assets.hireadda.in);
 * everything else is private (R2_PRIVATE_BUCKET_NAME, no public address).
 * Every function below takes the key and picks the bucket itself, so callers
 * don't change.
 *
 * While the existing files move (PLAN.md Phases 1 to 4):
 * - new private files go to the private bucket only once R2_PRIVATE_WRITES is
 *   'on'; until then they are written where they always were;
 * - a private file is looked for in the private bucket first and then in the
 *   public one (R2_LEGACY_FALLBACK, and always while private writes are off),
 *   and each such find is counted in storage_legacy_fallback_total;
 * - deleting a private file deletes it from both.
 * Identity documents are also sealed by the app (storage/encryption.ts).
 */

export const storageLegacyFallbackTotal = new client.Counter({
  name: 'storage_legacy_fallback_total',
  help: 'Private files read from the old public bucket because the private bucket had no copy',
  labelNames: ['folder'],
});

/** The longest life of a signed link to a private file (R-D5). */
export const MAX_PRIVATE_SIGNED_SECONDS = 300;

/** The bucket a new object under this key is written to. */
export function writeBucketFor(key: string): string {
  return visibilityOf(key) === 'private' && env.R2_PRIVATE_WRITES === 'on'
    ? R2_PRIVATE_BUCKET_NAME
    : R2_BUCKET_NAME;
}

/** The buckets an object under this key may be in, in the order to look. */
export function readBucketsFor(key: string): string[] {
  if (visibilityOf(key) === 'public') return [R2_BUCKET_NAME];
  const old = env.R2_LEGACY_FALLBACK === 'on' || env.R2_PRIVATE_WRITES !== 'on';
  return old && R2_BUCKET_NAME !== R2_PRIVATE_BUCKET_NAME
    ? [R2_PRIVATE_BUCKET_NAME, R2_BUCKET_NAME]
    : [R2_PRIVATE_BUCKET_NAME];
}

/** Every bucket a copy of this key could be in: what a delete must reach. */
function everyBucketFor(key: string): string[] {
  if (visibilityOf(key) === 'public') return [R2_BUCKET_NAME];
  return R2_BUCKET_NAME === R2_PRIVATE_BUCKET_NAME
    ? [R2_PRIVATE_BUCKET_NAME]
    : [R2_PRIVATE_BUCKET_NAME, R2_BUCKET_NAME];
}

/**
 * Run `fn` against each bucket the key may be in, in order, until one has the
 * object. A bucket that hasn't got it, or that fails, hands over to the next
 * (a failure is logged): while files move, the old copy keeps a file
 * readable. When none has it, a failure is thrown before a "not there", so
 * an outage is never mistaken for a missing file.
 */
async function fromFirstBucket<T>(key: string, fn: (bucket: string) => Promise<T>): Promise<T> {
  const buckets = readBucketsFor(key);
  let missing: unknown;
  let failed: unknown;
  for (let i = 0; i < buckets.length; i++) {
    try {
      const out = await fn(buckets[i]);
      if (i > 0) storageLegacyFallbackTotal.inc({ folder: folderLabel(key) });
      return out;
    } catch (error) {
      if (objectMissing(error)) {
        missing = error;
        continue;
      }
      failed = error;
      if (i < buckets.length - 1) {
        logger.warn('R2 read failed; trying the next bucket', {
          bucket: buckets[i],
          err: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  throw failed ?? missing;
}

let warnedUnsealed = false;

/**
 * The bytes and metadata to store: identity documents sealed, when sealing is
 * on (R2_SEAL_IDENTITY_DOCS) and a key is configured.
 */
function prepareBody(
  buffer: Buffer,
  key: string
): { body: Buffer; metadata?: Record<string, string> } {
  if (!isEncryptedKey(key) || env.R2_SEAL_IDENTITY_DOCS !== 'on') return { body: buffer };
  if (!isEncryptionConfigured()) {
    if (!warnedUnsealed) {
      warnedUnsealed = true;
      logger.warn(
        'Identity documents are being stored without app encryption: FIELD_ENCRYPTION_KEY is not set'
      );
    }
    return { body: buffer };
  }
  return sealForStorage(buffer, key);
}

/** Read an object whole from one bucket. */
async function readWhole(
  bucket: string,
  key: string
): Promise<{ buffer: Buffer; metadata: Record<string, string>; contentType?: string }> {
  const response = await r2Client!.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const stream = response.Body as NodeJS.ReadableStream;
  const expected = response.ContentLength;
  let buffer: Buffer;
  if (typeof expected === 'number' && expected >= 0) {
    // The bytes are written straight into a buffer of the stated size, held
    // once: this used to copy every chunk and then all of them again.
    buffer = Buffer.allocUnsafe(expected);
    let offset = 0;
    for await (const chunk of stream) {
      const bytes = chunk as Uint8Array;
      if (offset + bytes.byteLength > expected) {
        throw new Error(`R2 object ${key} is longer than its stated ${expected} bytes`);
      }
      buffer.set(bytes, offset);
      offset += bytes.byteLength;
    }
    // Never hand back the uninitialised tail of a short read
    if (offset !== expected) {
      throw new Error(`R2 object ${key} ended at ${offset} of its stated ${expected} bytes`);
    }
  } else {
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream) chunks.push(chunk as Uint8Array);
    buffer = Buffer.concat(chunks);
  }
  return { buffer, metadata: response.Metadata ?? {}, contentType: response.ContentType };
}

/** Stop reading a response body we won't use. */
function discard(body: unknown): void {
  const stream = body as { destroy?: () => void } | undefined;
  stream?.destroy?.();
}

/**
 * Uploads a file to Cloudflare R2
 * @param fileBuffer The file buffer
 * @param originalFilename The original filename
 * @param folder The folder in the bucket (e.g. 'resumes', 'avatars')
 * @returns The key, and a URL for it. A private file's URL is only a
 *   reference (its key under assets.hireadda.in, as stored since April): it is
 *   never served there; the file reaches people through the API.
 */
export const uploadFileToR2 = async (
  fileBuffer: Buffer,
  originalFilename: string,
  folder: string = 'uploads',
  mimetype: string
): Promise<{ key: string; url: string }> => {
  // Security scan before upload
  const scanResult = scanFile(fileBuffer, originalFilename, mimetype);
  if (!scanResult.safe) {
    throw new AppError(scanResult.reason || 'File rejected by security scan', 400, 'FILE_REJECTED');
  }

  const ext = path.extname(originalFilename);
  const key = `${folder}/${uuidv4()}${ext}`;

  if (!r2Client) throw new Error('R2 storage is not configured');
  const bucket = writeBucketFor(key);
  const { body, metadata } = prepareBody(fileBuffer, key);

  return tracer.startActiveSpan('r2.upload', async (span) => {
    span.setAttribute('storage.system', 'cloudflare-r2');
    span.setAttribute('storage.bucket', bucket);
    span.setAttribute('storage.key', key);
    span.setAttribute('storage.content_type', mimetype);
    try {
      const upload = new Upload({
        client: r2Client!,
        params: {
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: mimetype,
          ...(metadata ? { Metadata: metadata } : {}),
        },
      });

      await upload.done();

      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
      return { key, url: getFileUrl(key) };
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
      span.end();
      logger.error('R2 Upload Error:', error);
      throw new Error('Failed to upload file to storage');
    }
  });
};

/** How a stored file is served: kept in caches for how long, and shown or downloaded. */
export interface ServedAs {
  cacheControl?: string;
  contentDisposition?: string;
}

/**
 * Low-level R2 put WITHOUT the inbound security scan — for trusted,
 * server-generated/archival content (e.g. mirroring WhatsApp inbound media for
 * long-term access). Do NOT use for user uploads (those must go through
 * uploadFileToR2 which scans).
 */
export const putBufferToR2 = async (
  buffer: Buffer,
  key: string,
  mimetype: string,
  served: ServedAs = {}
): Promise<{ key: string; url: string }> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  const { body, metadata } = prepareBody(buffer, key);
  const upload = new Upload({
    client: r2Client,
    params: {
      Bucket: writeBucketFor(key),
      Key: key,
      Body: body,
      ContentType: mimetype,
      ...(metadata ? { Metadata: metadata } : {}),
      ...(served.cacheControl ? { CacheControl: served.cacheControl } : {}),
      ...(served.contentDisposition ? { ContentDisposition: served.contentDisposition } : {}),
    },
  });
  await upload.done();
  return { key, url: getFileUrl(key) };
};

/**
 * Generates a full URL for a stored file key. Only a public file is served
 * there; for a private one it is a reference (see uploadFileToR2).
 */
export const getFileUrl = (key: string): string => {
  if (process.env.R2_PUBLIC_URL) {
    const baseUrl = process.env.R2_PUBLIC_URL.replace(/\/$/, '');
    const cleanKey = key.replace(/^\//, '');
    return `${baseUrl}/${cleanKey}`;
  }
  return `/${key}`;
};

/**
 * Extracts the R2 key from a full public URL.
 * e.g. "https://r2.example.com/resumes/abc.pdf" → "resumes/abc.pdf"
 * Returns null if the URL doesn't match the R2 public URL pattern.
 */
export const extractR2KeyFromUrl = (url: string): string | null => {
  if (!process.env.R2_PUBLIC_URL) return null;
  const baseUrl = process.env.R2_PUBLIC_URL.replace(/\/$/, '');
  if (!url.startsWith(baseUrl)) return null;
  return url.slice(baseUrl.length + 1); // +1 for the "/"
};

/**
 * Deletes a file from Cloudflare R2: a private file from both buckets, so no
 * copy is left behind while files move. Every bucket is tried even when one
 * fails (the real copy may be in the other), and a failure is reported at
 * the end.
 * @param key The file key in the bucket
 */
export const deleteFileFromR2 = async (key: string): Promise<void> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  let failed: unknown;
  for (const bucket of everyBucketFor(key)) {
    try {
      await r2Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      // S3 answers a delete of a missing key with success, so "not found"
      // here is a missing bucket: nothing in it to delete
      if (objectMissing(error)) {
        logger.warn('R2 delete: bucket not found', { bucket });
        continue;
      }
      failed = error;
      logger.error('R2 Delete Error:', error);
    }
  }
  if (failed) throw new Error('Failed to delete file from storage');
};

/**
 * The bucket that has this key. When none does, or storage couldn't say, the
 * bucket new files under the key go to (where it most likely is).
 */
async function bucketHolding(key: string): Promise<string> {
  try {
    return await fromFirstBucket(key, async (bucket) => {
      await r2Client!.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return bucket;
    });
  } catch {
    return writeBucketFor(key);
  }
}

/**
 * Generates a signed URL for temporary access to a stored file. A private
 * file's link lives at most MAX_PRIVATE_SIGNED_SECONDS (R-D5), and an
 * identity document is never handed out as a link (it is sealed: it is only
 * opened by the API).
 * @param key The file key in the bucket
 * @param expiresInSeconds Duration in seconds (default 3600 = 1 hour)
 */
export const getSignedDownloadUrl = async (
  key: string,
  expiresInSeconds: number = 3600
): Promise<string> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  if (isEncryptedKey(key)) {
    throw new Error('Identity documents are served only through the API, never as a link');
  }
  const expiresIn =
    visibilityOf(key) === 'private'
      ? Math.min(expiresInSeconds, MAX_PRIVATE_SIGNED_SECONDS)
      : expiresInSeconds;
  try {
    const command = new GetObjectCommand({ Bucket: await bucketHolding(key), Key: key });
    return await getSignedUrl(r2Client, command, { expiresIn });
  } catch (error) {
    logger.error('R2 Signed URL Error:', error);
    throw new Error('Failed to generate signed URL');
  }
};

/**
 * A stored file that isn't in the bucket: deleted, or never there. Told apart
 * from storage failing, so a caller can say the file is missing (a 404)
 * rather than that storage is down (18 Nov 2026: a resume deleted on
 * regeneration read as a 502).
 */
export class StorageFileMissingError extends Error {
  constructor(readonly key: string) {
    super('The file is missing from storage');
    this.name = 'StorageFileMissingError';
  }
}

/** Whether a failed S3/R2 call says the object isn't there. */
function objectMissing(error: unknown): boolean {
  const name = (error as { name?: unknown })?.name;
  return r2HttpStatus(error) === 404 || name === 'NoSuchKey' || name === 'NotFound';
}

/**
 * Whether an object is known to be missing from every bucket it could be in
 * (HEAD requests; no bytes are read). False when it's there, and when storage
 * couldn't say: a check that fails never stops a download that might work.
 */
export const r2ObjectMissing = async (key: string): Promise<boolean> => {
  if (!r2Client) return false;
  for (const bucket of readBucketsFor(key)) {
    try {
      await r2Client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return false;
    } catch (error) {
      if (objectMissing(error)) continue;
      logger.warn('R2 Head Error', { key, err: error instanceof Error ? error.message : error });
      return false;
    }
  }
  return true;
};

/**
 * Downloads a file from R2 and returns its contents as a Buffer (opened, for
 * a sealed identity document). Used by background workers (e.g. bulk resume
 * ZIP export).
 *
 * An object that isn't there throws StorageFileMissingError; any other failure
 * a plain Error.
 */
export const downloadFileFromR2 = async (key: string): Promise<Buffer> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    return await fromFirstBucket(key, async (bucket) => {
      const { buffer, metadata } = await readWhole(bucket, key);
      return openFromStorage(buffer, metadata, key);
    });
  } catch (error) {
    if (objectMissing(error)) {
      logger.warn('R2 object missing', { key });
      throw new StorageFileMissingError(key);
    }
    logger.error('R2 Download Error:', error);
    throw new Error('Failed to download file from storage');
  }
};

/** HTTP status of a failed S3/R2 call, when the SDK recorded one. */
function r2HttpStatus(error: unknown): number | undefined {
  return (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}

/**
 * The first `bytes` of an object and its full size, without downloading the
 * rest: what a size limit, a magic-byte check or the upload scan needs from a
 * file that may be 100 MB. An empty object reads as size 0 (R2 refuses any
 * range on it). A sealed file is read whole and opened (identity documents
 * are small).
 */
export const readR2ObjectHead = async (
  key: string,
  bytes: number
): Promise<{ head: Buffer; size: number }> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    return await fromFirstBucket(key, async (bucket) => {
      const response = await r2Client!.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${bytes - 1}` })
      );
      if (isSealed(response.Metadata)) {
        discard(response.Body);
        const whole = await readWhole(bucket, key);
        const plain = openFromStorage(whole.buffer, whole.metadata, key);
        return { head: plain.subarray(0, bytes), size: plain.length };
      }
      const chunks: Uint8Array[] = [];
      let read = 0;
      for await (const chunk of response.Body as NodeJS.ReadableStream) {
        const part = chunk as Uint8Array;
        chunks.push(part);
        read += part.byteLength;
        // A server that ignored the range sends everything: stop reading at the head
        if (read >= bytes) break;
      }
      const head = Buffer.concat(chunks).subarray(0, bytes);
      // "bytes 0-131071/52428800": the total follows the slash. Without a range
      // honoured, the response is the whole object and its length is the size.
      const total = /\/(\d+)\s*$/.exec(response.ContentRange ?? '')?.[1];
      const size = total ? Number(total) : (response.ContentLength ?? head.length);
      return { head, size };
    });
  } catch (error) {
    if (r2HttpStatus(error) === 416) return { head: Buffer.alloc(0), size: 0 };
    logger.error('R2 Head Read Error:', error);
    throw new Error('Failed to read file from storage');
  }
};

/**
 * An object's bytes as a Blob, for handing to `fetch` (a FormData upload) with
 * no further copy: each chunk is copied once into a small Blob as it arrives,
 * and composing those into one Blob copies nothing. A Buffer handed to an upload
 * is copied into a Blob there, so reading into a Buffer first held the file
 * twice over.
 */
export const readR2ObjectAsBlob = async (key: string, type?: string): Promise<Blob> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    return await fromFirstBucket(key, async (bucket) => {
      const response = await r2Client!.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (isSealed(response.Metadata)) {
        discard(response.Body);
        const whole = await readWhole(bucket, key);
        const plain = openFromStorage(whole.buffer, whole.metadata, key);
        return new Blob([new Uint8Array(plain)], type ? { type } : undefined);
      }
      const parts: Blob[] = [];
      for await (const chunk of response.Body as NodeJS.ReadableStream) {
        // The DOM typing wants an ArrayBuffer-backed view; the bytes are copied either way
        parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
      }
      const blob = new Blob(parts, type ? { type } : undefined);
      if (typeof response.ContentLength === 'number' && blob.size !== response.ContentLength) {
        throw new Error(
          `R2 object ${key} read ${blob.size} of its stated ${response.ContentLength} bytes`
        );
      }
      return blob;
    });
  } catch (error) {
    logger.error('R2 Blob Read Error:', error);
    throw new Error('Failed to read file from storage');
  }
};

/**
 * Copy an object to a new key: R2 moves the bytes, this process never holds
 * them (from whichever bucket has the source, to the bucket the destination
 * belongs in). The copy keeps the source's content type and headers, unless
 * `served` says how it's served instead (30 Nov 2026). An identity document is
 * opened and sealed again instead, because its seal is bound to its key.
 */
export const copyR2Object = async (
  sourceKey: string,
  destinationKey: string,
  served?: ServedAs & { contentType: string }
): Promise<void> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    if (isEncryptedKey(sourceKey) || isEncryptedKey(destinationKey)) {
      const source = await fromFirstBucket(sourceKey, (bucket) => readWhole(bucket, sourceKey));
      const plain = openFromStorage(source.buffer, source.metadata, sourceKey);
      await putBufferToR2(
        plain,
        destinationKey,
        served?.contentType ?? source.contentType ?? 'application/octet-stream',
        served ?? {}
      );
      return;
    }
    const destinationBucket = writeBucketFor(destinationKey);
    await fromFirstBucket(sourceKey, (sourceBucket) =>
      r2Client!.send(
        new CopyObjectCommand({
          Bucket: destinationBucket,
          Key: destinationKey,
          // "bucket/key", URL-encoded as S3 specifies ('/' kept)
          CopySource: encodeURI(`${sourceBucket}/${sourceKey}`),
          ...(served
            ? {
                MetadataDirective: 'REPLACE' as const,
                ContentType: served.contentType,
                CacheControl: served.cacheControl,
                ContentDisposition: served.contentDisposition,
              }
            : {}),
        })
      )
    );
  } catch (error) {
    logger.error('R2 Copy Error:', error);
    throw new Error('Failed to copy file in storage');
  }
};

// ─── From the WhatsApp Cloud Module re-sync (13 Nov 2026): listing, signed uploads, range streaming ───

/**
 * Is a bucket configured at all?
 *
 * Every other entry point here throws when it isn't, which is right for a caller
 * that was asked to store or fetch one specific file. A background sweeper has
 * no such user waiting on it and running without R2 is a supported setup, so it
 * should quietly do nothing instead of erroring once per tick forever.
 */
export const isR2Configured = (): boolean => Boolean(r2Client);

export interface R2ObjectPage {
  objects: { key: string; lastModified?: Date; size?: number }[];
  /** Undefined once the listing is exhausted. */
  nextToken?: string;
}

/**
 * Lists object keys under a prefix, one page at a time: across every bucket
 * the prefix's files may be in (the private bucket, then the old public one),
 * whatever the fallback switch says. The callers are sweepers and the export
 * lookup: a file left in the public bucket after the move must stay visible
 * to its cleanup, as deletes already reach both buckets.
 *
 * Paged rather than "give me the whole prefix": S3/R2 caps a single
 * ListObjectsV2 response at 1000 keys and signals the truncation only through
 * `IsTruncated`, so a caller that ignores the continuation token sees the first
 * 1000 objects and believes that is the entire bucket. Loop until `nextToken`
 * comes back undefined. The token names the bucket too (`<n>|<token>`); treat
 * it as opaque. A page may be empty while the listing moves to the next bucket.
 */
export const listObjectKeys = async (
  prefix: string,
  continuationToken?: string,
  maxKeys: number = 1000
): Promise<R2ObjectPage> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  const buckets = everyBucketFor(prefix);
  const sep = continuationToken?.indexOf('|') ?? -1;
  const index = continuationToken && sep > 0 ? Number(continuationToken.slice(0, sep)) : 0;
  const inner = continuationToken
    ? sep > 0
      ? continuationToken.slice(sep + 1) || undefined
      : continuationToken
    : undefined;
  const bucket = buckets[Number.isInteger(index) && index < buckets.length ? index : 0];
  try {
    const response = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: inner,
        MaxKeys: maxKeys,
      })
    );
    const at = buckets.indexOf(bucket);
    const nextToken = response.IsTruncated
      ? `${at}|${response.NextContinuationToken ?? ''}`
      : at + 1 < buckets.length
        ? `${at + 1}|`
        : undefined;
    return {
      objects: (response.Contents ?? [])
        .filter((o): o is typeof o & { Key: string } => typeof o.Key === 'string')
        .map((o) => ({ key: o.Key, lastModified: o.LastModified, size: o.Size })),
      nextToken,
    };
  } catch (error) {
    logger.error('R2 List Error:', error);
    throw new Error('Failed to list objects in storage');
  }
};

/**
 * Signed URL a BROWSER can PUT straight to, bypassing our own servers: into
 * the bucket the key belongs in.
 *
 * The download twin above has always existed; this is the upload half. It is
 * what lets a large WhatsApp attachment reach storage at all: every request the
 * console makes is buffered whole by the Next.js BFF proxy, and serverless
 * platforms cap that buffer (Vercel at ~4.5 MB), so a 40 MB document could never
 * be sent no matter what the backend or Meta allowed. Uploading direct to R2
 * takes both out of the path.
 *
 * NOTE: each bucket needs a CORS rule allowing PUT from the console's origin,
 * or the browser blocks the request before it is even sent, and the website's
 * connect-src must allow the bucket's host (NEXT_PUBLIC_R2_UPLOAD_ORIGIN in
 * infra/docker/.env.example; docs/r2-storage/PLAN.md).
 *
 * `contentType` is signed into the URL, so the PUT must send exactly the same
 * Content-Type header or R2 rejects the signature.
 */
export const getSignedUploadUrl = async (
  key: string,
  contentType: string,
  expiresInSeconds: number = 900
): Promise<string> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  if (isEncryptedKey(key)) {
    throw new Error('Identity documents are uploaded through the API, never by a signed link');
  }
  try {
    const command = new PutObjectCommand({
      Bucket: writeBucketFor(key),
      Key: key,
      ContentType: contentType,
    });
    return await getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
  } catch (error) {
    logger.error('R2 Signed Upload URL Error:', error);
    throw new Error('Failed to generate signed upload URL');
  }
};

/**
 * A `Range` the caller asked for that the object cannot satisfy (e.g. a seek
 * past the end). Distinguished from a genuine R2 failure so the media proxy can
 * answer 416 rather than silently falling back and serving the whole file — a
 * player that receives 200 + a full body in reply to a seek restarts playback
 * from zero instead of jumping.
 */
export class R2RangeNotSatisfiableError extends Error {
  constructor() {
    super('Requested range not satisfiable');
    this.name = 'R2RangeNotSatisfiableError';
  }
}

export interface R2ObjectStream {
  /** Raw object body — pipe it, do not buffer it. */
  body: NodeJS.ReadableStream;
  /** Bytes in THIS response: the slice length when a range was honoured. */
  contentLength?: number;
  /** `bytes <start>-<end>/<total>`; present only when R2 honoured the range. */
  contentRange?: string;
  contentType?: string;
  status: 200 | 206;
}

/**
 * Opens an R2 object as a stream, optionally only the bytes named by an HTTP
 * `Range` header. A sealed identity document is opened and sent whole (a
 * range of ciphertext means nothing).
 *
 * `downloadFileFromR2` reads the whole object into a Buffer before the caller
 * sees a single byte — fine for a worker assembling a ZIP, but serving a 100 MB
 * attachment that way pins the entire file in the Node heap once per concurrent
 * viewer, and leaves the browser no way to seek.
 */
export const getObjectStream = async (key: string, range?: string): Promise<R2ObjectStream> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    return await fromFirstBucket(key, async (bucket) => {
      const response = await r2Client!.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          Range: range,
        })
      );
      if (isSealed(response.Metadata)) {
        discard(response.Body);
        const whole = await readWhole(bucket, key);
        const plain = openFromStorage(whole.buffer, whole.metadata, key);
        return {
          body: Readable.from(plain),
          contentLength: plain.length,
          contentType: whole.contentType,
          status: 200 as const,
        };
      }
      return {
        body: response.Body as NodeJS.ReadableStream,
        contentLength: response.ContentLength,
        contentRange: response.ContentRange,
        contentType: response.ContentType,
        // R2 echoes Content-Range only when it actually applied the range; an
        // ignored/absent one comes back as an ordinary full-body 200.
        status: response.ContentRange ? (206 as const) : (200 as const),
      };
    });
  } catch (error) {
    if (r2HttpStatus(error) === 416) throw new R2RangeNotSatisfiableError();
    if (objectMissing(error)) {
      logger.warn('R2 object missing', { key });
      throw new StorageFileMissingError(key);
    }
    logger.error('R2 Stream Error:', error);
    throw new Error('Failed to stream file from storage');
  }
};
