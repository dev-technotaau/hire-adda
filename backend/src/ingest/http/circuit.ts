import { redis } from '../../config/redis';
import { ingestCircuitOpen } from '../metrics';

/**
 * Host circuit breakers (master §6.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One per pacing bucket, shared through Redis. It opens after 5 consecutive
 * failures, or when half of the last 20 requests failed; it stays open 15
 * minutes, doubling up to 4 hours each time it reopens, then lets a single
 * probe through. A challenge page opens it at once (rule L1: no evasion).
 * Sources and boards keep their own breaker in the database, set from the
 * run's outcome (ingest/scheduler).
 */

const BASE_OPEN_MS = 15 * 60_000;
const MAX_OPEN_MS = 4 * 60 * 60_000;
const CONSECUTIVE_TO_OPEN = 5;
const WINDOW = 20;
const PROBE_LEASE_MS = 2 * 60_000;
const STATE_TTL_S = 7 * 24 * 60 * 60;

interface CircuitState {
  /** Consecutive failures */
  failures: number;
  /** The last WINDOW outcomes, 1 = failure */
  window: number[];
  openUntil: number;
  /** How many times it has opened in a row (doubles the open time) */
  opens: number;
  reason?: string;
}

const EMPTY: CircuitState = { failures: 0, window: [], openUntil: 0, opens: 0 };

const stateKey = (bucket: string) => `ingest:circuit:${bucket}`;

async function load(bucket: string): Promise<CircuitState> {
  try {
    const raw = await redis.get(stateKey(bucket));
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as CircuitState) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

async function save(bucket: string, state: CircuitState): Promise<void> {
  await redis.set(stateKey(bucket), JSON.stringify(state), 'EX', STATE_TTL_S).catch(() => {});
}

export interface CircuitVerdict {
  allowed: boolean;
  openUntil?: number;
  reason?: string;
}

/**
 * Whether a request to `bucket` may go now. While open it refuses; once the
 * open time has passed, one caller at a time gets the probe.
 */
export async function circuitAllows(bucket: string): Promise<CircuitVerdict> {
  const state = await load(bucket);
  if (!state.openUntil) return { allowed: true };
  if (Date.now() < state.openUntil) {
    return { allowed: false, openUntil: state.openUntil, reason: state.reason };
  }
  // Half-open: one probe per lease.
  const lease = await redis
    .set(`ingest:circuit-probe:${bucket}`, '1', 'PX', PROBE_LEASE_MS, 'NX')
    .catch(() => 'OK');
  return lease === 'OK'
    ? { allowed: true }
    : { allowed: false, openUntil: Date.now() + PROBE_LEASE_MS, reason: state.reason };
}

function openFor(opens: number): number {
  return Math.min(BASE_OPEN_MS * 2 ** Math.max(0, opens), MAX_OPEN_MS);
}

/** Record a request's outcome. Returns true when this outcome opened the circuit. */
export async function recordOutcome(
  bucket: string,
  ok: boolean,
  reason?: string
): Promise<boolean> {
  const state = await load(bucket);
  state.window = [...state.window, ok ? 0 : 1].slice(-WINDOW);
  if (ok) {
    if (state.openUntil) await redis.del(`ingest:circuit-probe:${bucket}`).catch(() => {});
    const wasOpen = state.openUntil > 0;
    state.failures = 0;
    state.openUntil = 0;
    state.opens = 0;
    state.reason = undefined;
    await save(bucket, state);
    if (wasOpen) ingestCircuitOpen.set({ target: `host:${bucket}` }, 0);
    return false;
  }
  state.failures += 1;
  const failuresInWindow = state.window.reduce((a, b) => a + b, 0);
  const halfOpenProbeFailed = state.openUntil > 0 && Date.now() >= state.openUntil;
  const shouldOpen =
    halfOpenProbeFailed ||
    state.failures >= CONSECUTIVE_TO_OPEN ||
    (state.window.length >= WINDOW && failuresInWindow / state.window.length >= 0.5);
  if (shouldOpen) {
    state.openUntil = Date.now() + openFor(state.opens);
    state.opens += 1;
    state.reason = reason ?? 'repeated failures';
    await redis.del(`ingest:circuit-probe:${bucket}`).catch(() => {});
    ingestCircuitOpen.set({ target: `host:${bucket}` }, 1);
  }
  await save(bucket, state);
  return shouldOpen;
}

/** Open the circuit at once (a challenge page). */
export async function tripCircuit(bucket: string, reason: string): Promise<void> {
  const state = await load(bucket);
  state.openUntil = Date.now() + openFor(state.opens);
  state.opens += 1;
  state.failures += 1;
  state.reason = reason;
  await save(bucket, state);
  ingestCircuitOpen.set({ target: `host:${bucket}` }, 1);
}

/** Every host circuit currently open, for the Overview page. */
export async function openCircuits(): Promise<
  Array<{ bucket: string; openUntil: number; reason?: string }>
> {
  const out: Array<{ bucket: string; openUntil: number; reason?: string }> = [];
  try {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', 'ingest:circuit:*', 'COUNT', 200);
      cursor = next;
      for (const key of keys) {
        const raw = await redis.get(key);
        if (!raw) continue;
        const state = JSON.parse(raw) as CircuitState;
        if (state.openUntil > Date.now()) {
          out.push({
            bucket: key.slice('ingest:circuit:'.length),
            openUntil: state.openUntil,
            reason: state.reason,
          });
        }
      }
    } while (cursor !== '0');
  } catch {
    // Redis unavailable: report none rather than fail the page.
  }
  return out;
}

/** Close a host circuit by hand (super-admin). */
export async function resetCircuit(bucket: string): Promise<void> {
  await redis.del(stateKey(bucket), `ingest:circuit-probe:${bucket}`).catch(() => {});
  ingestCircuitOpen.set({ target: `host:${bucket}` }, 0);
}
