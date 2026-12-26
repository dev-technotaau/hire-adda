import { redis } from '../../config/redis';
import logger from '../../config/logger';
import {
  egressFetch,
  egressState,
  noteProxyCheck,
  proxyHealth,
  takeProxyTraffic,
} from '../../utils/egress-proxy';
import {
  ingestProxyCertExpiry,
  ingestProxyMonthAllowance,
  ingestProxyMonthBytes,
  ingestProxyUp,
} from '../metrics';
import { BOT_FROM, BOT_USER_AGENT } from './identity';

/**
 * Watching the crawler's proxy (docs/external-jobs-porting/PLAN.md §3.1; 26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Once a minute the ingest worker fetches a page of ours through the proxy,
 * whether the engine runs or not. Any answer will do: it shows that the proxy
 * takes our password and reaches the internet. Five minutes without one raise
 * an alert, and after three failures in a row the engine starts nothing new
 * (egressReady) until a check goes through again.
 *
 * The server's plan includes so much traffic a month, both directions counted.
 * What passes between us and the proxy passes a second time between the proxy
 * and the sites, so twice our own bytes, and a little for the packets around
 * them, is the server's traffic. The alert at 70% leaves time to act.
 */

const CHECK_TIMEOUT_MS = 20_000;
const STATE_KEY = 'ingest:proxy:state';
const STATE_TTL_S = 15 * 60;
/** Packet and TLS overhead on top of the bytes we count */
const OVERHEAD = 1.05;
const MONTH_TTL_S = 70 * 86_400;

export interface ProxyState {
  /** `closed`: production with no usable proxy setting; `direct`: a development machine */
  mode: 'proxy' | 'direct' | 'closed';
  up: boolean;
  /** Where our requests come from, for the console */
  address: string | null;
  checkedAt: string;
  problem: string | null;
  certExpiresAt: string | null;
  monthBytes: number;
  monthAllowanceBytes: number;
}

/** The plan's monthly traffic, in the binary gigabytes AWS counts by (1.5 TB: 1536). */
function allowanceBytes(): number {
  const gigabytes = Number(process.env.INGEST_EGRESS_PROXY_MONTHLY_GB);
  return (Number.isFinite(gigabytes) && gigabytes > 0 ? gigabytes : 1_536) * 1024 ** 3;
}

/** Add this process's traffic to the month's (UTC, as the host bills it), and return the month's. */
async function countTraffic(now: Date): Promise<number> {
  const { read, written } = takeProxyTraffic();
  const key = `ingest:proxy:traffic:${now.toISOString().slice(0, 7)}`;
  const bytes = Math.round((read + written) * 2 * OVERHEAD);
  const total = await redis.incrby(key, bytes);
  await redis.expire(key, MONTH_TTL_S);
  return total;
}

/** A page of ours: tiny, public, and about the crawler. */
function ownPage(): string {
  return `${(process.env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '')}/bot/ips.json`;
}

/** The minute's check. Its result is kept in Redis for the Overview page. */
export async function checkProxy(now: Date = new Date()): Promise<ProxyState> {
  const state = egressState();
  let problem: string | null = state.mode === 'closed' ? state.why : null;
  if (state.mode === 'proxy') {
    try {
      const res = await egressFetch(ownPage(), {
        redirect: 'manual',
        headers: { 'User-Agent': BOT_USER_AGENT, From: BOT_FROM },
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
      await res.body?.cancel().catch(() => {});
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause;
      problem = cause instanceof Error ? cause.message : String(err);
    }
    noteProxyCheck(problem);
  }
  const { certExpiresAt } = proxyHealth();
  const monthBytes = await countTraffic(now).catch(() => 0);
  const out: ProxyState = {
    mode: state.mode,
    up: problem === null,
    address: state.mode === 'proxy' ? state.proxy.host : null,
    checkedAt: now.toISOString(),
    problem,
    certExpiresAt: certExpiresAt ? new Date(certExpiresAt).toISOString() : null,
    monthBytes,
    monthAllowanceBytes: allowanceBytes(),
  };
  ingestProxyUp.set(out.up ? 1 : 0);
  ingestProxyMonthBytes.set(out.monthBytes);
  ingestProxyMonthAllowance.set(out.monthAllowanceBytes);
  if (certExpiresAt) ingestProxyCertExpiry.set(Math.floor(certExpiresAt / 1000));
  await redis.set(STATE_KEY, JSON.stringify(out), 'EX', STATE_TTL_S).catch(() => null);
  if (problem) logger.warn(`The crawler's proxy check failed: ${problem}`);
  return out;
}

/** The last check's result, or null when the worker hasn't checked for a while. */
export async function lastProxyState(): Promise<ProxyState | null> {
  try {
    const raw = await redis.get(STATE_KEY);
    return raw ? (JSON.parse(raw) as ProxyState) : null;
  } catch {
    return null;
  }
}
