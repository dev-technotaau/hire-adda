import { r2Client, R2_BUCKET_NAME } from '../config/r2';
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
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { scanFile } from '../utils/file-scan';
import { AppError } from '../middleware/error';

const tracer = trace.getTracer('storage-service');

/**
 * Uploads a file to Cloudflare R2
 * @param fileBuffer The file buffer
 * @param originalFilename The original filename
 * @param folder The folder in the bucket (e.g. 'resumes', 'avatars')
 * @returns The public URL or key of the uploaded file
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

  return tracer.startActiveSpan('r2.upload', async (span) => {
    span.setAttribute('storage.system', 'cloudflare-r2');
    span.setAttribute('storage.bucket', R2_BUCKET_NAME);
    span.setAttribute('storage.key', key);
    span.setAttribute('storage.content_type', mimetype);
    try {
      const upload = new Upload({
        client: r2Client!,
        params: {
          Bucket: R2_BUCKET_NAME,
          Key: key,
          Body: fileBuffer,
          ContentType: mimetype,
        },
      });

      await upload.done();

      // Generate public URL
      let url = `/${key}`;

      if (process.env.R2_PUBLIC_URL) {
        const baseUrl = process.env.R2_PUBLIC_URL.replace(/\/$/, '');
        const cleanKey = key.replace(/^\//, '');
        url = `${baseUrl}/${cleanKey}`;
      }

      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
      return { key, url };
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
  const upload = new Upload({
    client: r2Client,
    params: {
      Bucket: R2_BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: mimetype,
      ...(served.cacheControl ? { CacheControl: served.cacheControl } : {}),
      ...(served.contentDisposition ? { ContentDisposition: served.contentDisposition } : {}),
    },
  });
  await upload.done();
  return { key, url: getFileUrl(key) };
};

/**
 * Generates a full URL for a stored file key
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
 * Deletes a file from Cloudflare R2
 * @param key The file key in the bucket
 */
export const deleteFileFromR2 = async (key: string): Promise<void> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
      })
    );
  } catch (error) {
    logger.error('R2 Delete Error:', error);
    throw new Error('Failed to delete file from storage');
  }
};

/**
 * Generates a signed URL for temporary access to a private file
 * @param key The file key in the bucket
 * @param expiresInSeconds Duration in seconds (default 3600 = 1 hour)
 */
export const getSignedDownloadUrl = async (
  key: string,
  expiresInSeconds: number = 3600
): Promise<string> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    const command = new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    });

    // Generate signed URL
    const url = await getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
    return url;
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
 * Whether an object is known to be missing from the bucket (a HEAD request; no
 * bytes are read). False when it's there, and when storage couldn't say: a
 * check that fails never stops a download that might work.
 */
export const r2ObjectMissing = async (key: string): Promise<boolean> => {
  if (!r2Client) return false;
  try {
    await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
    return false;
  } catch (error) {
    if (objectMissing(error)) return true;
    logger.warn('R2 Head Error', { key, err: error instanceof Error ? error.message : error });
    return false;
  }
};

/**
 * Downloads a file from R2 and returns its contents as a Buffer.
 * Used by background workers (e.g. bulk resume ZIP export).
 *
 * The object's bytes are held once. When R2 states the length (it always does),
 * they are written straight into a buffer of that size; this used to copy every
 * chunk and then copy them all again into one buffer, briefly holding a 100 MB
 * file three times over.
 *
 * An object that isn't there throws StorageFileMissingError; any other failure
 * a plain Error.
 */
export const downloadFileFromR2 = async (key: string): Promise<Buffer> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    const command = new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    });
    const response = await r2Client.send(command);
    const stream = response.Body as NodeJS.ReadableStream;
    const expected = response.ContentLength;
    if (typeof expected === 'number' && expected >= 0) {
      const out = Buffer.allocUnsafe(expected);
      let offset = 0;
      for await (const chunk of stream) {
        const bytes = chunk as Uint8Array;
        if (offset + bytes.byteLength > expected) {
          throw new Error(`R2 object ${key} is longer than its stated ${expected} bytes`);
        }
        out.set(bytes, offset);
        offset += bytes.byteLength;
      }
      // Never hand back the uninitialised tail of a short read
      if (offset !== expected) {
        throw new Error(`R2 object ${key} ended at ${offset} of its stated ${expected} bytes`);
      }
      return out;
    }
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream) chunks.push(chunk as Uint8Array);
    return Buffer.concat(chunks);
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
 * range on it).
 */
export const readR2ObjectHead = async (
  key: string,
  bytes: number
): Promise<{ head: Buffer; size: number }> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    const response = await r2Client.send(
      new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, Range: `bytes=0-${bytes - 1}` })
    );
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
    const response = await r2Client.send(
      new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })
    );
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
  } catch (error) {
    logger.error('R2 Blob Read Error:', error);
    throw new Error('Failed to read file from storage');
  }
};

/**
 * Copy an object to a new key inside the bucket: R2 moves the bytes, this
 * process never holds them. The copy keeps the source's content type and
 * headers, unless `served` says how it's served instead (30 Nov 2026).
 */
export const copyR2Object = async (
  sourceKey: string,
  destinationKey: string,
  served?: ServedAs & { contentType: string }
): Promise<void> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    await r2Client.send(
      new CopyObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: destinationKey,
        // "bucket/key", URL-encoded as S3 specifies ('/' kept)
        CopySource: encodeURI(`${R2_BUCKET_NAME}/${sourceKey}`),
        ...(served
          ? {
              MetadataDirective: 'REPLACE' as const,
              ContentType: served.contentType,
              CacheControl: served.cacheControl,
              ContentDisposition: served.contentDisposition,
            }
          : {}),
      })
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
  objects: { key: string; lastModified?: Date }[];
  /** Undefined once the listing is exhausted. */
  nextToken?: string;
}

/**
 * Lists object keys under a prefix, one page at a time.
 *
 * Paged rather than "give me the whole prefix": S3/R2 caps a single
 * ListObjectsV2 response at 1000 keys and signals the truncation only through
 * `IsTruncated`, so a caller that ignores the continuation token sees the first
 * 1000 objects and believes that is the entire bucket. Loop until `nextToken`
 * comes back undefined.
 */
export const listObjectKeys = async (
  prefix: string,
  continuationToken?: string,
  maxKeys: number = 1000
): Promise<R2ObjectPage> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    const response = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET_NAME,
        Prefix: prefix,
        ContinuationToken: continuationToken,
        MaxKeys: maxKeys,
      })
    );
    return {
      objects: (response.Contents ?? [])
        .filter((o): o is typeof o & { Key: string } => typeof o.Key === 'string')
        .map((o) => ({ key: o.Key, lastModified: o.LastModified })),
      nextToken: response.IsTruncated ? response.NextContinuationToken : undefined,
    };
  } catch (error) {
    logger.error('R2 List Error:', error);
    throw new Error('Failed to list objects in storage');
  }
};

/**
 * Signed URL a BROWSER can PUT straight to, bypassing our own servers.
 *
 * The download twin above has always existed; this is the upload half. It is
 * what lets a large WhatsApp attachment reach storage at all: every request the
 * console makes is buffered whole by the Next.js BFF proxy, and serverless
 * platforms cap that buffer (Vercel at ~4.5 MB), so a 40 MB document could never
 * be sent no matter what the backend or Meta allowed. Uploading direct to R2
 * takes both out of the path.
 *
 * NOTE: the bucket needs a CORS rule allowing PUT from the console's origin, or
 * the browser blocks the request before it is even sent. See R2_UPLOAD_CORS in
 * .env.example.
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
  try {
    const command = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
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
 * `Range` header.
 *
 * `downloadFileFromR2` reads the whole object into a Buffer before the caller
 * sees a single byte — fine for a worker assembling a ZIP, but serving a 100 MB
 * attachment that way pins the entire file in the Node heap once per concurrent
 * viewer, and leaves the browser no way to seek.
 */
export const getObjectStream = async (key: string, range?: string): Promise<R2ObjectStream> => {
  if (!r2Client) throw new Error('R2 storage is not configured');
  try {
    const response = await r2Client.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Range: range,
      })
    );
    return {
      body: response.Body as NodeJS.ReadableStream,
      contentLength: response.ContentLength,
      contentRange: response.ContentRange,
      contentType: response.ContentType,
      // R2 echoes Content-Range only when it actually applied the range; an
      // ignored/absent one comes back as an ordinary full-body 200.
      status: response.ContentRange ? 206 : 200,
    };
  } catch (error) {
    const httpStatus = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode;
    if (httpStatus === 416) throw new R2RangeNotSatisfiableError();
    logger.error('R2 Stream Error:', error);
    throw new Error('Failed to stream file from storage');
  }
};
