import { redis } from '../config/redis';

/**
 * What our Flows endpoint did for each ready-made form, per day: requests,
 * answered, failed, expired tokens, client-side errors relayed by WhatsApp, and
 * the time spent answering.
 *
 * Meta retired its own endpoint metrics API (`metric` on a Flow: request count,
 * errors, latency, availability) on 30 April 2026 and offers no API in its
 * place, so the Flows page shows these instead, for the forms this server
 * answers. Kept in Redis by flow and day for 95 days, the longest window the
 * page offers plus a margin; counting never fails a request.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_SECONDS = 95 * 24 * 60 * 60;

/** How one request ended (the route's outcome, see app.ts) */
export type FlowEndpointOutcome = 'ok' | 'error' | 'expired' | 'client_error';

const key = (flowId: string, day: string) => `wa:flow-endpoint:${flowId}:${day}`;
const today = () => new Date().toISOString().slice(0, 10);

/** Count one request answered (or not) for a ready-made form. Never throws. */
export async function recordFlowEndpointRequest(
  flowId: string,
  outcome: FlowEndpointOutcome,
  ms: number
): Promise<void> {
  try {
    const k = key(flowId, today());
    await redis
      .multi()
      .hincrby(k, 'requests', 1)
      .hincrby(k, outcome, 1)
      .hincrby(k, 'ms', Math.max(0, Math.round(ms)))
      .expire(k, KEEP_SECONDS)
      .exec();
  } catch {
    // Best-effort: a Redis blip must not fail the customer's form
  }
}

export interface FlowEndpointStats {
  requests: number;
  answered: number;
  failed: number;
  /** The form had expired or named a flow or chat that is gone (Meta's 427) */
  expired: number;
  /** Errors on the customer's phone, which WhatsApp relays to the endpoint */
  clientErrors: number;
  /** Mean time spent answering, in milliseconds; null with no requests */
  averageMs: number | null;
}

/** A form's endpoint figures over the last `days` days (today included). */
export async function flowEndpointStats(flowId: string, days: number): Promise<FlowEndpointStats> {
  const totals = { requests: 0, ok: 0, error: 0, expired: 0, client_error: 0, ms: 0 };
  try {
    const pipeline = redis.pipeline();
    for (let i = 0; i < days; i += 1) {
      pipeline.hgetall(key(flowId, new Date(Date.now() - i * DAY_MS).toISOString().slice(0, 10)));
    }
    for (const [err, hash] of (await pipeline.exec()) ?? []) {
      if (err || !hash || typeof hash !== 'object') continue;
      for (const field of Object.keys(totals) as Array<keyof typeof totals>) {
        totals[field] += Number((hash as Record<string, string>)[field] ?? 0) || 0;
      }
    }
  } catch {
    // Unreadable figures read as none
  }
  return {
    requests: totals.requests,
    answered: totals.ok,
    failed: totals.error,
    expired: totals.expired,
    clientErrors: totals.client_error,
    averageMs: totals.requests > 0 ? Math.round(totals.ms / totals.requests) : null,
  };
}
