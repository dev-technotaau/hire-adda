import type { Job } from 'bullmq';
import { spawn } from 'child_process';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { createGzip } from 'zlib';
import logger from '../config/logger';
import redis from '../config/redis';
import { env } from '../config/env';
import { r2Client, R2_BUCKET_NAME } from '../config/r2';
import { ListObjectsV2Command, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';

const TIMEOUT_MS = 300_000; // 5 min for backup cleanup
/** The dump streams to R2, so its size is bounded by time, not memory. */
const DUMP_TIMEOUT_MS = 30 * 60_000;
/** How much of pg_dump's stderr is kept for the failure message. */
const STDERR_TAIL_CHARS = 2000;
const BACKUP_FOLDER = 'backups/db';

// Redis keys for tracking backup status
const BACKUP_KEYS = {
  dbLastSuccess: 'backup:last-success:db',
  dbLastFailure: 'backup:last-failure:db',
  cleanupLastRun: 'backup:last-success:cleanup',
};

async function trackBackupStatus(key: string): Promise<void> {
  try {
    await redis.set(key, new Date().toISOString());
  } catch {
    // Redis tracking is best-effort
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Email the super-admin that a backup failed. Sent directly: this used to go
 * through notificationService.send with userId 'system', which has no user
 * row and no email options, so no alert ever arrived.
 */
async function notifyBackupFailure(type: string, error: string): Promise<void> {
  if (!env.SUPER_ADMIN_EMAIL) return;
  try {
    const { emailService } = await import('../services/email.service');
    await emailService.sendEmail({
      to: env.SUPER_ADMIN_EMAIL,
      subject: `Backup failed: ${type}`,
      html: `<p>The automated ${type} backup failed.</p><pre style="white-space:pre-wrap">${escapeHtml(error)}</pre>`,
      text: `The automated ${type} backup failed.\n\n${error}`,
    });
  } catch {
    // Alerting is best-effort
  }
}

/**
 * libpq settings from DATABASE_URL. pg_dump reads them from its environment,
 * so the password never sits on a command line (visible in `ps`) or in a
 * spawn error message.
 */
function pgConnectionEnv(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const pg: Record<string, string> = {
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGAPPNAME: 'hire-adda-backup',
  };
  const sslmode = url.searchParams.get('sslmode');
  if (sslmode) pg.PGSSLMODE = sslmode;
  return pg;
}

/**
 * Strip anything that could carry the database credentials from text bound
 * for logs, email, or Redis (BullMQ keeps a failed job's reason there).
 */
function redactSecrets(text: string): string {
  let out = text.replace(/(postgres(?:ql)?:\/\/)[^@\s]*@/gi, '$1***@');
  const secrets = [env.DATABASE_URL];
  try {
    const { password } = new URL(env.DATABASE_URL);
    secrets.push(password, decodeURIComponent(password));
  } catch {
    // Unparseable URL: the full-string match above still applies
  }
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join('***');
  }
  return out;
}

/**
 * pg_dump → gzip → R2 as one stream, so memory stays flat whatever the dump
 * size (this used to buffer the whole SQL text, and failed once it passed
 * 100 MB). Resolves with the compressed size. On any failure the object is
 * removed: a truncated file must never look like a backup.
 */
async function streamDumpToR2(key: string): Promise<number> {
  const s3 = r2Client!;
  const child = spawn('pg_dump', ['--no-owner', '--no-privileges', '--clean', '--if-exists'], {
    // Only what pg_dump needs — never the app's full environment.
    env: { PATH: process.env.PATH ?? '', ...pgConnectionEnv(env.DATABASE_URL) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrTail = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject); // e.g. ENOENT when pg_dump isn't installed
    child.once('close', resolve);
  });

  let bytes = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      done(null, chunk);
    },
  });
  const compressed = pipeline(child.stdout, createGzip(), counted);
  const upload = new Upload({
    client: s3,
    params: { Bucket: R2_BUCKET_NAME, Key: key, Body: counted, ContentType: 'application/gzip' },
  });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGTERM');
    upload.abort().catch(() => {});
  }, DUMP_TIMEOUT_MS);

  try {
    const [code] = await Promise.all([exited, compressed, upload.done()]);
    if (timedOut) throw new Error(`pg_dump timed out after ${DUMP_TIMEOUT_MS / 60_000} min`);
    if (code !== 0) {
      const detail = stderrTail.trim();
      throw new Error(`pg_dump exited with code ${code}${detail ? `: ${detail}` : ''}`);
    }
    return bytes;
  } catch (error) {
    child.kill('SIGTERM');
    counted.destroy();
    await upload.abort().catch(() => {});
    await s3.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key })).catch(() => {});
    // After a timeout the first rejection is usually the aborted upload; the
    // timeout is the real reason.
    throw timedOut ? new Error(`pg_dump timed out after ${DUMP_TIMEOUT_MS / 60_000} min`) : error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Database backup handler — streams a pg_dump of the database, gzipped, to
 * Cloudflare R2 at: r2://<bucket>/backups/db/hire_adda_YYYYMMDDHHMMSS.sql.gz
 *
 * Needs `pg_dump` on PATH at the server's major version (the backend image
 * installs postgresql-client-16).
 */
export async function handleDbBackup(job: Job): Promise<{ success: boolean; key?: string }> {
  try {
    logger.info(`Processing database backup ${job.id}`);

    if (!r2Client) {
      throw new Error('R2 storage is not configured — cannot upload backup');
    }

    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 15);
    const key = `${BACKUP_FOLDER}/hire_adda_${timestamp}.sql.gz`;

    const bytes = await streamDumpToR2(key);

    const sizeMB = (bytes / (1024 * 1024)).toFixed(2);
    await trackBackupStatus(BACKUP_KEYS.dbLastSuccess);
    logger.info(`Database backup uploaded to R2: ${key} (${sizeMB}MB)`);
    return { success: true, key };
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : String(error));
    await trackBackupStatus(BACKUP_KEYS.dbLastFailure);
    logger.error(`Database backup failed: ${message}`);
    // Alert once, when no retry is left — not on a failure BullMQ will retry.
    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
      await notifyBackupFailure('database', message);
    }
    // A fresh error carrying only the redacted message: BullMQ stores the
    // reason and stack trace in Redis.
    throw new Error(message);
  }
}

/**
 * Backup cleanup handler — deletes old backup files from R2 beyond the retention period.
 *
 * Lists all objects in the backups/db/ prefix and deletes those older than BACKUP_RETENTION_DAYS.
 */
export async function handleBackupCleanup(
  job: Job
): Promise<{ success: boolean; deleted: number }> {
  const timeoutId = setTimeout(() => {}, TIMEOUT_MS);
  try {
    logger.info(`Processing backup cleanup ${job.id}`);

    if (!r2Client) {
      logger.warn('R2 storage is not configured — skipping backup cleanup');
      return { success: true, deleted: 0 };
    }

    const retentionDays = env.BACKUP_RETENTION_DAYS;
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    let deleted = 0;
    let continuationToken: string | undefined;

    // Paginate through all backup objects
    do {
      const listResponse = await r2Client.send(
        new ListObjectsV2Command({
          Bucket: R2_BUCKET_NAME,
          Prefix: `${BACKUP_FOLDER}/`,
          ContinuationToken: continuationToken,
        })
      );

      for (const obj of listResponse.Contents ?? []) {
        if (obj.LastModified && obj.LastModified < cutoffDate && obj.Key) {
          await r2Client.send(
            new DeleteObjectCommand({
              Bucket: R2_BUCKET_NAME,
              Key: obj.Key,
            })
          );
          logger.debug(`Deleted old backup: ${obj.Key}`);
          deleted++;
        }
      }

      continuationToken = listResponse.IsTruncated ? listResponse.NextContinuationToken : undefined;
    } while (continuationToken);

    await trackBackupStatus(BACKUP_KEYS.cleanupLastRun);
    logger.info(`Backup cleanup completed: deleted ${deleted} old backup(s)`);
    return { success: true, deleted };
  } catch (error) {
    logger.error('Backup cleanup failed:', error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
