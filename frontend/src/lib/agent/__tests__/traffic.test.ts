/** @jest-environment node */
/**
 * What AI agents ask of the agent features, recorded for the AI agents
 * dashboard (lib/agent/traffic.ts, 11 Dec 2026): a request only adds to a
 * bounded queue; a timer started once (never in a request) sends it in
 * batches; nothing throws into a request; the words match the backend's.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AGENT_CHANNELS,
  BATCH,
  MAX_QUEUE,
  agentTrafficState,
  discoveryFileAt,
  flushAgentTraffic,
  pathOnly,
  recordAgentEvent,
  recordDiscovery,
  sendBatch,
  startAgentTraffic,
  type AgentEvent,
} from '../traffic';
import { AGENT_KINDS } from '../agents';

const asker = (ua: string) => new Headers({ 'user-agent': ua, 'x-real-ip': '203.0.113.9' });

/** A fresh queue and counters */
function reset() {
  const state = agentTrafficState();
  state.queue.length = 0;
  state.stats = { recorded: 0, sent: 0, dropped: 0, failed: 0 };
  state.started = false;
  state.sending = false;
}

beforeEach(reset);
afterEach(() => jest.restoreAllMocks());

describe('recordAgentEvent', () => {
  it('queues the event with the agent named from its user agent, never its address', () => {
    recordAgentEvent(asker('Mozilla/5.0 (compatible; ChatGPT-User/1.0)'), {
      channel: 'search',
      door: 'well_known',
      method: 'GET',
      outcome: 'answered',
      status: 200,
      question: 'python developer in pune',
      limit: 10,
      types: ['jobs'],
      results: 10,
      resultKinds: { job: 10 },
      durationMs: 182.4,
    });
    const [e] = agentTrafficState().queue;
    expect(e).toMatchObject({
      channel: 'search',
      agent: 'ChatGPT-User',
      agentKind: 'ai_assistant',
      userAgent: 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)',
      question: 'python developer in pune',
      durationMs: 182,
    });
    expect(JSON.stringify(e)).not.toContain('203.0.113.9');
    expect(Date.parse(e.at)).not.toBeNaN();
  });

  it('keeps a page without its query and cuts long texts', () => {
    recordAgentEvent(asker('x'.repeat(500)), {
      channel: 'markdown',
      outcome: 'rendered',
      path: '/jobs?q=private+words#top',
      question: 'q'.repeat(400),
    });
    const [e] = agentTrafficState().queue;
    expect(e.path).toBe('/jobs');
    expect(e.userAgent).toHaveLength(300);
    expect(e.question).toHaveLength(300);
    expect(pathOnly('/a?b#c')).toBe('/a');
  });

  it('drops and counts what a full queue has no room for', () => {
    const state = agentTrafficState();
    for (let i = 0; i < MAX_QUEUE + 3; i++) {
      recordAgentEvent(null, { channel: 'mcp', outcome: 'ok' });
    }
    expect(state.queue).toHaveLength(MAX_QUEUE);
    expect(state.stats).toMatchObject({ recorded: MAX_QUEUE + 3, dropped: 3 });
  });

  it('never throws into a request', () => {
    const bad = {
      get: () => {
        throw new Error('boom');
      },
    } as unknown as Headers;
    expect(() => recordAgentEvent(bad, { channel: 'search', outcome: 'answered' })).not.toThrow();
  });
});

describe('recordDiscovery', () => {
  it('names the outcome from the status, and skips a preflight', () => {
    const started = Date.now();
    recordDiscovery(asker('GPTBot/1.1'), 'llms.txt', 'GET', 200, started);
    recordDiscovery(asker('GPTBot/1.1'), 'ai-catalog', 'GET', 304, started);
    recordDiscovery(asker('GPTBot/1.1'), 'mcp-server-card', 'POST', 405, started);
    recordDiscovery(asker('GPTBot/1.1'), 'openapi', 'GET', 503, started);
    recordDiscovery(asker('GPTBot/1.1'), 'api-catalog', 'OPTIONS', 204, started);
    expect(agentTrafficState().queue.map((e) => [e.door, e.outcome])).toEqual([
      ['llms.txt', 'served'],
      ['ai-catalog', 'not_modified'],
      ['mcp-server-card', 'refused'],
      ['openapi', 'error'],
    ]);
  });

  it('knows the discovery files the proxy answers', () => {
    expect(discoveryFileAt('/.well-known/ai-catalog.json')).toBe('ai-catalog');
    expect(discoveryFileAt('/.well-known/api-catalog')).toBe('api-catalog');
    expect(discoveryFileAt('/mcp/server-card')).toBe('mcp-server-card');
    expect(discoveryFileAt('/.well-known/security.txt')).toBeNull();
  });
});

describe('flushAgentTraffic', () => {
  const fill = (n: number) => {
    for (let i = 0; i < n; i++) recordAgentEvent(null, { channel: 'search', outcome: 'answered' });
  };

  it('sends BATCH at a time until the queue is empty', async () => {
    fill(BATCH * 2 + 5);
    const sizes: number[] = [];
    await flushAgentTraffic(async (batch) => {
      sizes.push(batch.length);
      return 'sent';
    });
    expect(sizes).toEqual([BATCH, BATCH, 5]);
    expect(agentTrafficState().queue).toHaveLength(0);
    expect(agentTrafficState().stats.sent).toBe(BATCH * 2 + 5);
  });

  it('puts back a batch the API couldn’t take now, for the next flush', async () => {
    fill(BATCH + 1);
    const first = agentTrafficState().queue[0];
    await flushAgentTraffic(async () => 'retry');
    const state = agentTrafficState();
    expect(state.queue).toHaveLength(BATCH + 1);
    expect(state.queue[0]).toBe(first);
    expect(state.stats).toMatchObject({ failed: 1, sent: 0, dropped: 0 });
  });

  it('drops a batch the API refused, and goes on', async () => {
    fill(BATCH + 2);
    let calls = 0;
    await flushAgentTraffic(async () => (++calls === 1 ? 'refused' : 'sent'));
    expect(agentTrafficState().stats).toMatchObject({ dropped: BATCH, sent: 2 });
  });

  it('runs one flush at a time', async () => {
    fill(3);
    let release: () => void = () => undefined;
    const slow = jest.fn(() => new Promise<'sent'>((resolve) => (release = () => resolve('sent'))));
    const first = flushAgentTraffic(slow);
    await flushAgentTraffic(slow);
    release();
    await first;
    expect(slow).toHaveBeenCalledTimes(1);
  });
});

describe('sendBatch', () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { BFF_SECRET: env.BFF_SECRET, BACKEND_INTERNAL_URL: env.BACKEND_INTERNAL_URL };
  afterEach(() => {
    env.BFF_SECRET = saved.BFF_SECRET;
    env.BACKEND_INTERNAL_URL = saved.BACKEND_INTERNAL_URL;
  });
  const events: AgentEvent[] = [];

  it('posts the batch as the website’s own server', async () => {
    env.BFF_SECRET = 'test-secret';
    env.BACKEND_INTERNAL_URL = 'http://backend:5000/api/v1/';
    const fetch = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 202 }));
    expect(await sendBatch(events)).toBe('sent');
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://backend:5000/api/v1/internal/agent-events');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'x-bff-secret': 'test-secret',
      'x-bff-caller': 'server',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({ events: [] });
  });

  it('tries again later when the API is busy or away, never when it refused the batch', async () => {
    env.BFF_SECRET = 'test-secret';
    const fetch = jest.spyOn(global, 'fetch');
    fetch.mockResolvedValueOnce(new Response('', { status: 503 }));
    expect(await sendBatch(events)).toBe('retry');
    fetch.mockResolvedValueOnce(new Response('', { status: 429 }));
    expect(await sendBatch(events)).toBe('retry');
    fetch.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await sendBatch(events)).toBe('retry');
    fetch.mockResolvedValueOnce(new Response('', { status: 400 }));
    expect(await sendBatch(events)).toBe('refused');
  });

  it('sends nothing without the secret (a local run)', async () => {
    delete env.BFF_SECRET;
    const fetch = jest.spyOn(global, 'fetch');
    expect(await sendBatch(events)).toBe('refused');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('startAgentTraffic', () => {
  it('starts no timer outside production', () => {
    const timers = jest.spyOn(global, 'setInterval');
    startAgentTraffic();
    expect(timers).not.toHaveBeenCalled();
    expect(agentTrafficState().started).toBe(false);
  });

  it('starts one unref’d timer in production, once', () => {
    const env = process.env as Record<string, string | undefined>;
    const saved = env.NODE_ENV;
    env.NODE_ENV = 'production';
    const unref = jest.fn();
    const timers = jest
      .spyOn(global, 'setInterval')
      .mockReturnValue({ unref } as unknown as ReturnType<typeof setInterval>);
    try {
      startAgentTraffic();
      startAgentTraffic();
    } finally {
      env.NODE_ENV = saved;
    }
    expect(timers).toHaveBeenCalledTimes(1);
    expect(unref).toHaveBeenCalled();
  });
});

describe('the words match the backend’s (backend/src/agent-traffic/catalog.ts)', () => {
  const catalog = readFileSync(
    path.resolve(__dirname, '../../../../../backend/src/agent-traffic/catalog.ts'),
    'utf8',
  );
  /** The quoted words of an `export const NAME = [...]` list */
  const listOf = (name: string): string[] => {
    const body = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const`).exec(
      catalog,
    )?.[1];
    if (!body) throw new Error(`${name} not found in the backend catalog`);
    return [...body.replace(/\/\*\*[\s\S]*?\*\//g, '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  };

  it('channels and kinds of agent', () => {
    expect(listOf('AGENT_CHANNELS')).toEqual([...AGENT_CHANNELS]);
    expect(listOf('AGENT_KINDS')).toEqual([...AGENT_KINDS]);
  });

  it('the discovery files', () => {
    const files = /export const DOORS[\s\S]*?discovery: \[([\s\S]*?)\]/.exec(catalog)?.[1] ?? '';
    for (const file of [
      'llms.txt',
      'llms-full.txt',
      'openapi',
      'mcp-server-card',
      'ai-catalog',
      'api-catalog',
      'tdmrep',
    ]) {
      expect(files).toContain(`'${file}'`);
    }
  });
});
