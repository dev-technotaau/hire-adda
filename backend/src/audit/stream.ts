import crypto from 'crypto';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { ENTRY_SELECT, presentEntry } from './query';
import { getAuditSettings } from './settings';

/**
 * Streaming the audit trail out (6 Nov 2026), optional
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every minute, while streaming is on (audit settings), the entries written
 * since the last batch go to:
 * - a SIEM or any webhook: POST AUDIT_STREAM_WEBHOOK_URL, a JSON batch
 *   `{ source, sentAt, count, entries }`, signed with
 *   AUDIT_STREAM_WEBHOOK_SECRET as `X-HireAdda-Signature: sha256=<hex>` over
 *   the body (and `X-HireAdda-Timestamp`, also covered), so the receiver
 *   can tell it came from us and wasn't replayed;
 * - BigQuery: AUDIT_STREAM_BIGQUERY_TABLE (`dataset.table`), one row per entry.
 * Each target keeps its own cursor and only moves it when the batch was
 * taken, so an entry is delivered at least once (its `id` tells repeats
 * apart). The data-access and WhatsApp entries go too: the receiver is ours.
 */

const BATCH = 500;
const cursorKey = (target: string) => `audit:stream:${target}:cursor`;

type Entry = ReturnType<typeof presentEntry>;

export function streamTargets() {
  return {
    webhook: Boolean(process.env.AUDIT_STREAM_WEBHOOK_URL?.trim()),
    signed: Boolean(process.env.AUDIT_STREAM_WEBHOOK_SECRET?.trim()),
    bigquery: Boolean(process.env.AUDIT_STREAM_BIGQUERY_TABLE?.trim()),
  };
}

/** The signature a receiver checks: HMAC-SHA256 over `<timestamp>.<body>`. */
export function streamSignature(secret: string, timestamp: string, body: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

async function sendWebhook(entries: Entry[], test = false): Promise<void> {
  const url = process.env.AUDIT_STREAM_WEBHOOK_URL!.trim();
  const secret = process.env.AUDIT_STREAM_WEBHOOK_SECRET?.trim();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    source: 'hire-adda-audit',
    test,
    sentAt: new Date().toISOString(),
    count: entries.length,
    entries,
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'HireAdda-Audit-Stream/1',
      'X-HireAdda-Timestamp': timestamp,
      ...(secret ? { 'X-HireAdda-Signature': streamSignature(secret, timestamp, body) } : {}),
    },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`The stream webhook answered ${res.status}`);
}

async function sendBigQuery(entries: Entry[]): Promise<void> {
  const [dataset, table] = process.env.AUDIT_STREAM_BIGQUERY_TABLE!.trim().split('.');
  if (!dataset || !table) throw new Error('AUDIT_STREAM_BIGQUERY_TABLE must be dataset.table');
  const { bigqueryClient } = await import('../config/bigquery');
  if (!bigqueryClient) throw new Error('BigQuery is not configured');
  await bigqueryClient
    .dataset(dataset)
    .table(table)
    .insert(
      entries.map((e) => ({
        insertId: e.id,
        json: {
          id: e.id,
          created_at: e.createdAt.toISOString(),
          action: e.action,
          label: e.label,
          category: e.category,
          severity: e.severity,
          outcome: e.outcome,
          reason: e.reason,
          actor_id: e.actorId ?? e.performedBy,
          actor_type: e.actorType,
          actor_role: e.actorRole,
          entity: e.entity,
          entity_id: e.entityId,
          ip_address: e.ipAddress,
          country: e.country,
          city: e.city,
          user_agent: e.userAgent,
          source: e.source,
          request_id: e.requestId,
          session_id: e.sessionId,
          details: JSON.stringify(e.details ?? null),
          changes: JSON.stringify(e.changes ?? null),
          seal: e.seal,
          chain_seq: e.chainSeq,
          chain_hash: e.chainHash,
        },
      })),
      { raw: true, skipInvalidRows: false }
    );
}

async function streamTo(target: 'webhook' | 'bigquery'): Promise<number> {
  const { redis } = await import('../config/redis');
  const saved = await redis.get(cursorKey(target));
  const [at, id] = saved ? saved.split('|') : [];
  // A target turned on starts from now, not from the beginning of the trail
  if (!at) {
    await redis.set(cursorKey(target), `${new Date().toISOString()}|`);
    return 0;
  }
  const rows = await prisma.auditLog.findMany({
    where: {
      OR: [{ sealedAt: { gt: new Date(at) } }, { sealedAt: new Date(at), id: { gt: id ?? '' } }],
    },
    orderBy: [{ sealedAt: 'asc' }, { id: 'asc' }],
    take: BATCH,
    select: ENTRY_SELECT,
  });
  if (rows.length === 0) return 0;
  const entries = rows.map(presentEntry);
  if (target === 'webhook') await sendWebhook(entries);
  else await sendBigQuery(entries);
  const last = rows[rows.length - 1];
  await redis.set(cursorKey(target), `${last.sealedAt!.toISOString()}|${last.id}`);
  return rows.length;
}

/** Send what was written since the last batch (every minute, while streaming is on). */
export async function streamEntries(): Promise<Record<string, number | string>> {
  const settings = await getAuditSettings();
  if (!settings.stream.enabled) return { skipped: 'streaming is off' };
  const targets = streamTargets();
  const out: Record<string, number | string> = {};
  for (const target of ['webhook', 'bigquery'] as const) {
    if (!targets[target] || !settings.stream[target]) continue;
    try {
      out[target] = await streamTo(target);
    } catch (err) {
      out[target] = err instanceof Error ? err.message : String(err);
      logger.warn(`Audit streaming to ${target} failed: it tries again next minute`, {
        error: out[target],
      });
    }
  }
  return out;
}

/** Send one test batch (the newest entry) to the webhook, for the settings page. */
export async function testStream(): Promise<{ webhook?: string; bigquery?: string }> {
  const targets = streamTargets();
  const newest = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: ENTRY_SELECT,
  });
  const entries = newest.map(presentEntry);
  const out: { webhook?: string; bigquery?: string } = {};
  if (targets.webhook) {
    out.webhook = await sendWebhook(entries, true).then(
      () => 'ok',
      (err: unknown) => (err instanceof Error ? err.message : String(err))
    );
  }
  if (targets.bigquery) {
    out.bigquery = await sendBigQuery(entries).then(
      () => 'ok',
      (err: unknown) => (err instanceof Error ? err.message : String(err))
    );
  }
  return out;
}
