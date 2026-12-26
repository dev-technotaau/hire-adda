/**
 * The crawler's client (26 Dec 2026): every request asks the guard first, goes
 * by the crawler's proxy, and is written down. A stop holds at once: what waits
 * never leaves, what is out is cut off, and no site is blamed for it.
 */
type Answer = { status?: number; body?: string; headers?: Record<string, string> };
/** Answers by address; a function makes its own; an address with none never answers */
const answers = new Map<string, Answer | ((init: RequestInit) => Promise<Response>)>();
const sent: Array<{ url: string; headers: Record<string, string> }> = [];
const engine = { state: 'RUNNING' };
const usedUp = new Set<string>();
const unresolved = new Map<string, string>();
const missing = { counted: 0 };
const outcomes: Array<[string, boolean]> = [];
const slept: number[] = [];
const logged: Array<Record<string, unknown>> = [];

jest.mock('../../../utils/egress-proxy', () => ({
  egressState: () => ({ mode: 'proxy' }),
  egressReady: () => ({ ok: true }),
  openTunnel: jest.fn().mockRejectedValue(new Error('no tunnel')),
  egressFetch: (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string> });
    const answer = answers.get(url);
    if (typeof answer === 'function') return answer(init);
    if (answer) {
      const { status = 200, body = '', headers = {} } = answer;
      return Promise.resolve(
        new Response(status >= 300 && status < 400 ? null : body, { status, headers })
      );
    }
    return new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
    });
  },
}));
jest.mock('../../engine', () => ({ codeMasterOn: async () => true }));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async () => ({ state: engine.state }),
}));
jest.mock('../../limits', () => ({
  claimWebsite: async (host: string) => {
    if (usedUp.has(host)) {
      throw new CrawlHeldError('new_websites', "Today's new websites are used up");
    }
  },
  missingPagesAllowed: async () => undefined,
  countMissingPage: async () => {
    missing.counted++;
  },
}));
jest.mock('../request-log', () => ({
  requestLogFits: () => true,
  logRequest: (line: { url: string; status: number; error?: string }, context: object) => {
    logged.push({ url: line.url, status: line.status, error: line.error, ...context });
  },
}));
jest.mock('../pacing', () => ({
  ...jest.requireActual('../pacing'),
  getCooldown: async () => null,
  setCooldown: async () => undefined,
  reserveSlot: async () => 0,
  sleep: async (ms: number) => {
    slept.push(ms);
  },
}));
jest.mock('../../../config/redis', () => ({ redis: {} }));
jest.mock('../circuit', () => ({
  circuitAllows: async () => ({ allowed: true }),
  recordOutcome: async (bucket: string, ok: boolean) => {
    outcomes.push([bucket, ok]);
  },
  tripCircuit: async () => Date.now(),
}));
jest.mock('../robots', () => ({
  checkRobots: async () => ({ ok: true }),
  robotsSitemaps: async () => [],
}));
jest.mock('../safe-host', () => ({
  ...jest.requireActual('../safe-host'),
  hostVerdict: async (url: string) => {
    const code = unresolved.get(new URL(url).hostname);
    return code ? { unresolved: code } : {};
  },
}));
jest.mock('../../metrics', () => ({ ingestHttpRequests: { inc: jest.fn() } }));

import { IngestHttpClient } from '../client';
import { crawlAs, type CrawlContext } from '../crawl-context';
import { forgetEngineStateForTests } from '../guard';
import { CrawlHeldError } from '../held';

const http = new IngestHttpClient();
const get = (url: string, context: CrawlContext, options = {}) =>
  crawlAs(context, () => http.request(url, options));
const asked = () => sent.map((s) => s.url);
const fails =
  (code: string, message = code) =>
  () =>
    Promise.reject(
      new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) })
    );
const BOARD: CrawlContext = { purpose: 'board', finishWhenPaused: true, source: 'lever' };
const DISCOVERY: CrawlContext = { purpose: 'discovery' };

beforeEach(() => {
  answers.clear();
  usedUp.clear();
  unresolved.clear();
  for (const list of [sent, outcomes, slept, logged]) list.length = 0;
  engine.state = 'RUNNING';
  missing.counted = 0;
  forgetEngineStateForTests();
});

describe('a stop', () => {
  it('cuts off what is out, sends nothing after it, and blames no site', async () => {
    answers.set('https://a.in/1', { body: 'one' });
    expect((await get('https://a.in/1', BOARD)).outcome).toBe('ok');
    // Out, and never answered
    const out = ['https://b.in/2', 'https://c.in/3'].map((url) => get(url, BOARD));
    const ended = out.map((run) => run.catch((err: unknown) => err));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked()).toHaveLength(3);

    engine.state = 'STOPPED';
    const stoppedAt = Date.now();
    for (const err of await Promise.all(ended)) {
      expect(err).toMatchObject({ name: 'CrawlHeldError', reason: 'stopped' });
    }
    expect(Date.now() - stoppedAt).toBeLessThan(2_500);
    await expect(get('https://d.in/4', BOARD)).rejects.toMatchObject({ reason: 'stopped' });
    expect(asked()).toHaveLength(3);
    // Only the answer that came counts for or against a site
    expect(outcomes).toEqual([['a.in', true]]);
    expect(logged.filter((l) => l.error === 'stopped').map((l) => l.url)).toEqual([
      'https://b.in/2',
      'https://c.in/3',
    ]);
  }, 10_000);

  it("lets a person's own request go", async () => {
    engine.state = 'STOPPED';
    answers.set('https://a.in/', { body: 'hello' });
    const res = await get('https://a.in/', { purpose: 'test', person: true });
    expect(res).toMatchObject({ outcome: 'ok', body: 'hello' });
  });
});

describe('what discovery asks for', () => {
  it('is https, wherever it is sent', async () => {
    answers.set('https://a.in/', { status: 301, headers: { location: 'http://www.a.in/home' } });
    answers.set('https://www.a.in/home', { body: 'home' });
    const res = await get('http://a.in/', DISCOVERY);
    expect(res).toMatchObject({ outcome: 'ok', url: 'https://www.a.in/home' });
    expect(asked()).toEqual(['https://a.in/', 'https://www.a.in/home']);
  });

  it('is left at a site that only sends it back to plain http', async () => {
    answers.set('https://a.in/', { status: 302, headers: { location: 'http://a.in/' } });
    const res = await get('https://a.in/', DISCOVERY);
    expect(res.status).toBe(302);
    expect(asked()).toEqual(['https://a.in/']);
  });

  it('counts a page that is not there; a board’s closed job does not', async () => {
    for (const status of [404, 410]) {
      answers.set(`https://a.in/${status}`, { status });
      await get(`https://a.in/${status}`, DISCOVERY);
      await get(`https://a.in/${status}`, BOARD);
    }
    expect(missing.counted).toBe(2);
  });
});

describe('a board is asked as its source says', () => {
  it('over plain http too, and its headers go to its own host only', async () => {
    answers.set('http://a.in/jobs.xml', {
      status: 302,
      headers: { location: 'https://cdn.net/jobs.xml' },
    });
    answers.set('https://cdn.net/jobs.xml', { body: '<jobs/>' });
    await get('http://a.in/jobs.xml', BOARD, { headers: { 'X-Api-Key': 'secret' } });
    expect(asked()).toEqual(['http://a.in/jobs.xml', 'https://cdn.net/jobs.xml']);
    expect(sent[0]!.headers['X-Api-Key']).toBe('secret');
    expect(sent[1]!.headers).not.toHaveProperty('X-Api-Key');
    for (const { headers } of sent) {
      expect(headers['User-Agent']).toBe('HireAddaBot/1.0 (+https://hireadda.in/bot)');
    }
  });

  it('keeps them when the same host moves it to https, never back to http', async () => {
    const headers = { 'X-Api-Key': 'secret' };
    answers.set('http://a.in/1', { status: 301, headers: { location: 'https://a.in/1' } });
    answers.set('https://a.in/1', { body: 'x' });
    await get('http://a.in/1', BOARD, { headers });
    expect(sent[1]!.headers['X-Api-Key']).toBe('secret');

    sent.length = 0;
    answers.set('https://a.in/2', { status: 301, headers: { location: 'http://a.in/2' } });
    answers.set('http://a.in/2', { body: 'x' });
    await get('https://a.in/2', BOARD, { headers });
    expect(sent[1]!.headers).not.toHaveProperty('X-Api-Key');
  });
});

describe('what never reaches a site', () => {
  it("asks nothing once the day's new websites are used up, a lookup included", async () => {
    usedUp.add('new.in');
    unresolved.set('new.in', 'ENOTFOUND');
    await expect(get('https://new.in/', BOARD)).rejects.toMatchObject({ reason: 'new_websites' });
    // Not the lookup's answer: it was never made
    expect(sent).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('is held back when a redirect leads to a website the day has no room for', async () => {
    answers.set('https://a.in/', { status: 302, headers: { location: 'https://new.in/' } });
    usedUp.add('new.in');
    await expect(get('https://a.in/', BOARD)).rejects.toMatchObject({ reason: 'new_websites' });
    expect(asked()).toEqual(['https://a.in/']);
  });

  it('tells a name that does not exist as the network error it is, and asks nothing', async () => {
    unresolved.set('gone.in', 'ENOTFOUND');
    expect(await get('https://gone.in/', DISCOVERY)).toMatchObject({
      outcome: 'network_error',
      errorCode: 'ENOTFOUND',
      error: expect.stringContaining('ENOTFOUND'),
    });
    expect(sent).toEqual([]);
  });

  it('an address the proxy never connects to is unsafe, not a site that is down', async () => {
    answers.set('https://a.in/', fails('EPROXYREFUSED', "the proxy doesn't connect to a.in:443"));
    expect(await get('https://a.in/', BOARD)).toMatchObject({ outcome: 'unsafe_host' });
    expect(asked()).toHaveLength(1);
    expect(outcomes).toEqual([]);
  });
});

describe('the proxy', () => {
  it('that is away is waited for twice, then holds the work back: no site is blamed', async () => {
    answers.set('https://a.in/', fails('EPROXYDOWN', 'no answer from the proxy'));
    await expect(get('https://a.in/', BOARD, { retries: 0 })).rejects.toMatchObject({
      reason: 'proxy',
      message: 'no answer from the proxy',
    });
    expect(asked()).toHaveLength(3);
    expect(slept).toEqual(expect.arrayContaining([2_000, 6_000]));
    // Nothing reached the site: nothing to write down, nothing against it
    expect(logged).toEqual([]);
    expect(outcomes).toEqual([]);
  });

  it('that comes back in between costs the request none of its tries', async () => {
    let tries = 0;
    answers.set('https://a.in/', () =>
      ++tries < 3 ? fails('EPROXYDOWN')() : Promise.resolve(new Response('back'))
    );
    expect(await get('https://a.in/', BOARD, { retries: 0 })).toMatchObject({
      outcome: 'ok',
      body: 'back',
    });
  });
});

it('writes every request down, with what it was for', async () => {
  answers.set('https://a.in/1', { body: 'x' });
  answers.set('https://a.in/2', fails('ECONNREFUSED'));
  await get('https://a.in/1', { ...BOARD, runId: 'run-1' });
  await get('https://a.in/2', BOARD, { retries: 1 });
  expect(logged).toEqual([
    expect.objectContaining({
      url: 'https://a.in/1',
      status: 200,
      source: 'lever',
      runId: 'run-1',
    }),
    expect.objectContaining({ url: 'https://a.in/2', status: 0, error: 'ECONNREFUSED' }),
    expect.objectContaining({ url: 'https://a.in/2', status: 0, error: 'ECONNREFUSED' }),
  ]);
});
