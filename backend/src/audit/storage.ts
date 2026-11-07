import logger from '../config/logger';

/**
 * The audit trail's private bucket (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * R2 bucket `R2_AUDIT_ARCHIVE_BUCKET` (default hire-adda-audit-archive),
 * apart from the resume bucket, which is public: nothing here is ever served
 * to the web. It holds:
 *   archives/<YYYY-MM>/<retention>.jsonl.gz   monthly archives (audit/archive.ts)
 *   archives/<YYYY-MM>/<retention>.manifest.json
 *   anchors/<YYYY-MM-DD>.json                 the chain's daily heads (audit/chain.ts)
 *   exports/<id>.<csv|json>                   exports, until they expire (audit/export.ts)
 * Downloads are short-lived signed links, made only for staff allowed to.
 *
 * Imported lazily: loading the R2 client validates the environment.
 */

async function client() {
  const [{ r2Client }, { env }] = await Promise.all([
    import('../config/r2'),
    import('../config/env'),
  ]);
  return { r2: r2Client, bucket: env.R2_AUDIT_ARCHIVE_BUCKET };
}

/** Whether the bucket can be used: the R2 credentials are set. */
export async function storageConfigured(): Promise<boolean> {
  try {
    return Boolean((await client()).r2);
  } catch {
    return false;
  }
}

export async function putObject(
  key: string,
  body: Buffer | string,
  contentType: string,
  metadata: Record<string, string> = {}
): Promise<void> {
  const { r2, bucket } = await client();
  if (!r2) throw new Error('R2 is not configured');
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  await r2.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      Metadata: metadata,
    })
  );
}

export async function getObject(key: string): Promise<Buffer> {
  const { r2, bucket } = await client();
  if (!r2) throw new Error('R2 is not configured');
  const { GetObjectCommand } = await import('@aws-sdk/client-s3');
  const out = await r2.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const bytes = await out.Body?.transformToByteArray();
  if (!bytes) throw new Error(`Empty object: ${key}`);
  return Buffer.from(bytes);
}

export async function objectExists(key: string): Promise<boolean> {
  const { r2, bucket } = await client();
  if (!r2) return false;
  const { HeadObjectCommand } = await import('@aws-sdk/client-s3');
  try {
    await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

export async function deleteObject(key: string): Promise<void> {
  const { r2, bucket } = await client();
  if (!r2) return;
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  await r2.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** A link that downloads the object for a few minutes, under the name given. */
export async function signedDownload(
  key: string,
  filename: string,
  seconds = 300
): Promise<string> {
  const { r2, bucket } = await client();
  if (!r2) throw new Error('R2 is not configured');
  const [{ GetObjectCommand }, { getSignedUrl }] = await Promise.all([
    import('@aws-sdk/client-s3'),
    import('@aws-sdk/s3-request-presigner'),
  ]);
  return getSignedUrl(
    r2,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${filename.replace(/"/g, '')}"`,
    }),
    { expiresIn: seconds }
  );
}

/** Check the bucket answers: write, read back and delete a small object. */
export async function checkStorage(): Promise<{ ok: boolean; error?: string }> {
  const key = `health/${Date.now()}.txt`;
  try {
    await putObject(key, 'ok', 'text/plain');
    const back = (await getObject(key)).toString();
    await deleteObject(key);
    return back === 'ok' ? { ok: true } : { ok: false, error: 'read back something else' };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn('Audit archive bucket check failed', { error });
    return { ok: false, error };
  }
}
