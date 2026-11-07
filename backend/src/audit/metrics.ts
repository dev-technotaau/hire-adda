import client from 'prom-client';

/**
 * Audit trail health (6 Nov 2026). A write that failed is an action the
 * trail doesn't have: Prometheus counts it (the `AuditWriteFailures` alert
 * in the monitoring stack), and so does Redis, by day, which the audit page's
 * dashboard shows and the alerts job checks every minute (audit/alerts.ts),
 * so a failure is seen even where Prometheus isn't.
 */
export const auditEntriesWrittenTotal = new client.Counter({
  name: 'audit_entries_written_total',
  help: 'Audit entries written, by category',
  labelNames: ['category'],
});

export const auditWriteFailuresTotal = new client.Counter({
  name: 'audit_write_failures_total',
  help: 'Audit entries that could not be written',
  labelNames: ['action'],
});

const dayKey = (at = new Date()) => `audit:write-failures:${at.toISOString().slice(0, 10)}`;

/** Count a failed write in Redis as well. Never throws. */
export async function noteFailedWrite(action: string): Promise<void> {
  try {
    const { redis } = await import('../config/redis');
    const key = dayKey();
    await redis.hincrby(key, action, 1);
    await redis.expire(key, 14 * 86_400);
  } catch {
    // Prometheus has it
  }
}

/** Failed writes today (UTC), in all and by action. */
export async function failedWrites(): Promise<{ total: number; byAction: Record<string, number> }> {
  try {
    const { redis } = await import('../config/redis');
    const raw = await redis.hgetall(dayKey());
    const byAction = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v) || 0]));
    return { total: Object.values(byAction).reduce((a, b) => a + b, 0), byAction };
  } catch {
    return { total: 0, byAction: {} };
  }
}
