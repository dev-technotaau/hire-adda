import { egressReady } from '../../utils/egress-proxy';
import { codeMasterOn } from '../engine';
import { claimWebsite, countMissingPage, missingPagesAllowed } from '../limits';
import { getGlobalSettings, type EngineState } from '../policy/global-settings';
import type { CrawlContext } from './crawl-context';
import { CrawlHeldError } from './held';
import { REQUEST_LOG_FULL, requestLogFits } from './request-log';

/**
 * Whether a request may leave (docs/external-jobs-porting/PLAN.md §6; 26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The engine's client asks here before anything goes out, and again at the last
 * moment, after a request's turn with its site has come. So no job can forget
 * to ask: on 20 Nov 2026 website checks ran on for 34 minutes after the engine
 * was stopped, and name probes for 58.
 *
 * A stop holds at once: the engine's state is read from the database at most a
 * second old, waiting requests find it when their turn comes, and requests
 * already out are cut off within about a second (`whileAllowed`).
 */

const FRESH_MS = 1_000;
/** A state that can't be read again is trusted this long, so a blip in the database stops nothing */
const TRUST_MS = 30_000;

interface EngineNow {
  codeOn: boolean;
  state: EngineState;
}

let last: { at: number; value: EngineNow } | null = null;
let reading: Promise<EngineNow> | null = null;

/** The engine's switches, at most a second old. */
async function engineNow(): Promise<EngineNow> {
  if (last && Date.now() - last.at < FRESH_MS) return last.value;
  reading ??= (async () => {
    const [codeOn, settings] = await Promise.all([
      codeMasterOn(),
      getGlobalSettings({ fresh: true }),
    ]);
    last = { at: Date.now(), value: { codeOn, state: settings.state } };
    return last.value;
  })().finally(() => {
    reading = null;
  });
  try {
    return await reading;
  } catch (err) {
    if (last && Date.now() - last.at < TRUST_MS) return last.value;
    throw err;
  }
}

/** Why the engine holds this work back now, or null. */
export async function heldByEngine(context: CrawlContext): Promise<CrawlHeldError | null> {
  // Someone waits for exactly this (a dry run, Test connection): not the engine's to stop
  if (context.person) return null;
  let now: EngineNow;
  try {
    now = await engineNow();
  } catch {
    return new CrawlHeldError('stopped', "The engine's state can't be read, so nothing is asked");
  }
  if (!now.codeOn) {
    return new CrawlHeldError(
      'off',
      'Ingestion is switched off in code (Remote Config enableJobIngestion)'
    );
  }
  if (now.state === 'STOPPED') return new CrawlHeldError('stopped', 'The engine is stopped');
  if (now.state === 'PAUSED' && !context.finishWhenPaused) {
    return new CrawlHeldError('paused', 'The engine is paused');
  }
  return null;
}

/**
 * Before anything goes to `host`, a DNS lookup included: the engine lets it,
 * the proxy is there, the request can be written down, and the day's limits
 * have room. Throws CrawlHeldError when not.
 */
export async function mayAsk(host: string, context: CrawlContext): Promise<void> {
  const held = await heldByEngine(context);
  if (held) throw held;
  const way = egressReady();
  // A person's request tries anyway: it may be the one that shows the proxy is back
  if (!way.ok && !context.person) throw new CrawlHeldError('proxy', way.reason);
  if (!requestLogFits()) throw new CrawlHeldError('log', REQUEST_LOG_FULL);
  if (context.purpose === 'discovery') await missingPagesAllowed();
  await claimWebsite(host, context.purpose);
}

/** Right before a request leaves, its wait for its turn over: the engine still lets it. */
export async function stillMayAsk(context: CrawlContext): Promise<void> {
  const held = await heldByEngine(context);
  if (held) throw held;
}

/** An answer came: discovery's missing pages are counted. */
export async function noteAnswer(status: number, context: CrawlContext): Promise<void> {
  if (context.purpose === 'discovery' && (status === 404 || status === 410)) {
    await countMissingPage();
  }
}

// ── Requests already out ────────────────────────────────────────────────

const out = new Set<{ controller: AbortController; context: CrawlContext }>();
let watch: NodeJS.Timeout | null = null;

async function cutOffHeld(): Promise<void> {
  for (const request of [...out]) {
    const held = await heldByEngine(request.context);
    if (held && out.has(request)) request.controller.abort(held);
  }
}

/**
 * Watch a request while it is out: when the engine stops, it is aborted with
 * the CrawlHeldError as its reason. Returns what ends the watch.
 */
export function whileAllowed(controller: AbortController, context: CrawlContext): () => void {
  if (context.person) return () => {};
  const request = { controller, context };
  out.add(request);
  if (!watch) {
    watch = setInterval(() => void cutOffHeld(), FRESH_MS);
    watch.unref();
  }
  return () => {
    out.delete(request);
    if (out.size === 0 && watch) {
      clearInterval(watch);
      watch = null;
    }
  };
}

/** The hold a request was cut off by, if that is why it ended. */
export function cutOffBy(controller: AbortController): CrawlHeldError | null {
  const reason: unknown = controller.signal.aborted ? controller.signal.reason : null;
  return reason instanceof CrawlHeldError ? reason : null;
}

/** Tests: read the engine's state again. */
export function forgetEngineStateForTests(): void {
  last = null;
}
