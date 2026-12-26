/**
 * Whether a request may leave (26 Dec 2026). On 20 Nov 2026 website checks ran
 * on for 34 minutes after the engine was stopped, and name probes for 58: now
 * every request asks here, and a stop also cuts off those already out.
 */
const engine = { codeOn: true, state: 'RUNNING', unreadable: false, reads: 0 };
const way = { ok: true as boolean, reason: 'the proxy is down' };
const log = { fits: true };
const claimed: Array<[string, string]> = [];
const missing = { reached: false, counted: 0 };

jest.mock('../../engine', () => ({ codeMasterOn: async () => engine.codeOn }));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async (opts: { fresh?: boolean }) => {
    if (!opts?.fresh) throw new Error('read from a cache');
    if (engine.unreadable) throw new Error('the database is away');
    engine.reads++;
    return { state: engine.state };
  },
}));
jest.mock('../../../utils/egress-proxy', () => ({
  egressReady: () => (way.ok ? { ok: true } : { ok: false, reason: way.reason }),
}));
jest.mock('../request-log', () => ({
  REQUEST_LOG_FULL: 'the log is full',
  requestLogFits: () => log.fits,
}));
jest.mock('../../limits', () => ({
  claimWebsite: async (host: string, purpose: string) => {
    claimed.push([host, purpose]);
  },
  missingPagesAllowed: async () => {
    if (missing.reached) throw new Error('missing pages');
  },
  countMissingPage: async () => {
    missing.counted++;
  },
}));

import type { CrawlContext } from '../crawl-context';
import {
  cutOffBy,
  forgetEngineStateForTests,
  heldByEngine,
  mayAsk,
  noteAnswer,
  stillMayAsk,
  whileAllowed,
} from '../guard';
import { CrawlHeldError } from '../held';

const BOARD: CrawlContext = { purpose: 'board', finishWhenPaused: true };
const DISCOVERY: CrawlContext = { purpose: 'discovery' };
const PERSON: CrawlContext = { purpose: 'test', person: true };
const why = async (context: CrawlContext) => (await heldByEngine(context))?.reason ?? null;

beforeEach(() => {
  jest.useFakeTimers();
  forgetEngineStateForTests();
  Object.assign(engine, { codeOn: true, state: 'RUNNING', unreadable: false, reads: 0 });
  Object.assign(missing, { reached: false, counted: 0 });
  way.ok = true;
  log.fits = true;
  claimed.length = 0;
});
afterEach(() => jest.useRealTimers());

describe('what the engine lets go', () => {
  it.each([
    ['RUNNING', null, null],
    // A board's run may finish what it began; nothing else goes on
    ['PAUSED', null, 'paused'],
    ['STOPPED', 'stopped', 'stopped'],
  ])('%s', async (state, board, discovery) => {
    engine.state = state;
    expect(await why(BOARD)).toBe(board);
    expect(await why(DISCOVERY)).toBe(discovery);
    // Someone waits for exactly this
    expect(await why(PERSON)).toBeNull();
  });

  it('nothing but a person’s once it is switched off in code', async () => {
    engine.codeOn = false;
    expect(await why(BOARD)).toBe('off');
    expect(await why(PERSON)).toBeNull();
  });

  it('knows of a stop within a second, and asks the database at most once in one', async () => {
    await Promise.all(Array.from({ length: 50 }, () => stillMayAsk(BOARD)));
    expect(engine.reads).toBe(1);
    engine.state = 'STOPPED';
    jest.advanceTimersByTime(1_001);
    await expect(stillMayAsk(BOARD)).rejects.toMatchObject({ reason: 'stopped' });
    expect(engine.reads).toBe(2);
  });

  it('trusts what it read for half a minute when the database is away, then holds', async () => {
    expect(await why(BOARD)).toBeNull();
    engine.unreadable = true;
    jest.advanceTimersByTime(29_000);
    expect(await why(BOARD)).toBeNull();
    jest.advanceTimersByTime(2_000);
    expect(await why(BOARD)).toBe('stopped');
    // Never read at all: held from the start
    forgetEngineStateForTests();
    expect(await why(DISCOVERY)).toBe('stopped');
  });
});

describe('before anything goes out', () => {
  it('a request that may go takes its website’s place, and only then', async () => {
    await mayAsk('acme.in', DISCOVERY);
    expect(claimed).toEqual([['acme.in', 'discovery']]);

    claimed.length = 0;
    engine.state = 'STOPPED';
    jest.advanceTimersByTime(1_001);
    await expect(mayAsk('bravo.in', BOARD)).rejects.toMatchObject({ reason: 'stopped' });
    expect(claimed).toEqual([]);
  });

  it('is held while the proxy can’t be used; a person’s tries anyway', async () => {
    way.ok = false;
    await expect(mayAsk('acme.in', BOARD)).rejects.toMatchObject({
      reason: 'proxy',
      message: 'the proxy is down',
    });
    await mayAsk('acme.in', PERSON);
    expect(claimed).toEqual([['acme.in', 'test']]);
  });

  it('what can’t be written down isn’t asked, whoever asks', async () => {
    log.fits = false;
    for (const context of [BOARD, DISCOVERY, PERSON]) {
      await expect(mayAsk('acme.in', context)).rejects.toMatchObject({ reason: 'log' });
    }
    expect(claimed).toEqual([]);
  });

  it('missing pages hold back discovery, and count for discovery alone', async () => {
    missing.reached = true;
    await expect(mayAsk('acme.in', DISCOVERY)).rejects.toThrow('missing pages');
    await expect(mayAsk('acme.in', BOARD)).resolves.toBeUndefined();

    for (const status of [200, 404, 410, 500]) {
      await noteAnswer(status, DISCOVERY);
      await noteAnswer(status, BOARD);
    }
    expect(missing.counted).toBe(2);
  });
});

describe('requests already out', () => {
  const watch = (context: CrawlContext) => {
    const controller = new AbortController();
    return { controller, end: whileAllowed(controller, context) };
  };

  it('are cut off within two seconds of a stop, a person’s left alone', async () => {
    const board = watch(BOARD);
    const checks = watch(DISCOVERY);
    const person = watch(PERSON);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(board.controller.signal.aborted).toBe(false);

    engine.state = 'STOPPED';
    await jest.advanceTimersByTimeAsync(2_000);
    for (const { controller } of [board, checks]) {
      expect(controller.signal.aborted).toBe(true);
      expect(cutOffBy(controller)).toMatchObject({ reason: 'stopped' });
    }
    expect(person.controller.signal.aborted).toBe(false);
    for (const { end } of [board, checks, person]) end();
    // Nobody is watched any more: the watch itself ends
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a pause lets a board’s request finish and cuts off a website check’s', async () => {
    const board = watch(BOARD);
    const checks = watch(DISCOVERY);
    engine.state = 'PAUSED';
    await jest.advanceTimersByTimeAsync(2_000);
    expect(board.controller.signal.aborted).toBe(false);
    expect(cutOffBy(checks.controller)).toMatchObject({ reason: 'paused' });
    board.end();
    checks.end();
  });

  it('one that has ended is never touched', async () => {
    const done = watch(BOARD);
    const other = watch(BOARD);
    done.end();
    engine.state = 'STOPPED';
    await jest.advanceTimersByTimeAsync(2_000);
    expect(done.controller.signal.aborted).toBe(false);
    expect(other.controller.signal.aborted).toBe(true);
    other.end();
  });

  it('a request that took too long was not held back', () => {
    const controller = new AbortController();
    expect(cutOffBy(controller)).toBeNull();
    controller.abort(new Error('the download took too long'));
    expect(cutOffBy(controller)).toBeNull();
    const held = new AbortController();
    held.abort(new CrawlHeldError('stopped', 'The engine is stopped'));
    expect(cutOffBy(held)).toMatchObject({ reason: 'stopped' });
  });
});
