/**
 * Tests for the rate limiters (src/middleware/rate-limit.ts).
 *
 * The counting is express-rate-limit's; what is worth asserting is how each
 * limiter is BUILT. Two things here fail badly and quietly:
 *
 *  - Every limiter needs a store under its own prefix. express-rate-limit
 *    refuses a reused store with ERR_ERL_STORE_REUSE, and the process fails to
 *    boot — so a limiter added by copy-paste takes the whole API down.
 *  - The public Meta webhook ceiling must SHED a flood with a 200, never a 429.
 *    429 is a retryable failure: Meta redelivers into the same flood, and the
 *    run of failures is what gets the subscription disabled. (From the WhatsApp
 *    Cloud Module.)
 *
 * So express-rate-limit and rate-limit-redis are both stubbed, and the tests
 * assert on the options the module hands them.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

interface LimiterOptions {
  windowMs: number;
  max: number;
  store?: { prefix?: string };
  keyGenerator?: (req: Request) => string;
  handler?: (req: Request, res: FakeResponse) => void;
  message?: unknown;
}

/** Just enough of a response for the webhook limiter's handler to answer on. */
interface FakeResponse {
  status: jest.Mock;
  json: jest.Mock;
}

const limiterOptions: LimiterOptions[] = [];
jest.mock('express-rate-limit', () => ({
  __esModule: true,
  default: (options: LimiterOptions) => {
    limiterOptions.push(options);
    return () => undefined;
  },
  ipKeyGenerator: (ip: string) => `ip:${ip}`,
  // The fallback store every ResilientLimiterStore keeps (utils/resilient-limiter-store)
  MemoryStore: class {
    init(): void {}
  },
}));

interface StoreOptions {
  prefix: string;
  sendCommand: (...args: string[]) => unknown;
}
const storeOptions: StoreOptions[] = [];
class FakeRedisStore {
  constructor(options: StoreOptions) {
    storeOptions.push(options);
  }
}
jest.mock('rate-limit-redis', () => ({ RedisStore: FakeRedisStore }));

jest.mock('../../config/env', () => ({
  env: {
    AUTH_RATE_LIMIT_WINDOW_MS: '300000',
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10',
    RATE_LIMIT_WINDOW_MS: '900000',
    RATE_LIMIT_MAX_REQUESTS: '100',
  },
}));

const redisMock = { status: 'ready', call: jest.fn() };
jest.mock('../../config/redis', () => ({ redis: redisMock }));

const loggerMock = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../config/logger', () => ({ __esModule: true, default: loggerMock }));

// The account-or-IP key reads the access token; neither is exercised here.
jest.mock('../auth', () => ({ extractAccessToken: jest.fn() }));
jest.mock('../../utils/jwt', () => ({ verifyAccessToken: jest.fn() }));
jest.mock('../../utils/server-render', () => ({ isServerRender: jest.fn(() => false) }));

const rejectedMock = { inc: jest.fn() };
jest.mock('../../utils/whatsapp-metrics', () => ({ waWebhookRejectedTotal: rejectedMock }));

async function loadLimiters() {
  jest.resetModules();
  limiterOptions.length = 0;
  storeOptions.length = 0;
  await import('../rate-limit');
}

/** The limiter built on the store with this prefix. */
const limiterOn = (prefix: string) => {
  const found = limiterOptions.find((o) => o.store?.prefix === prefix);
  if (!found) throw new Error(`no limiter on ${prefix}`);
  return found;
};

beforeEach(async () => {
  jest.clearAllMocks();
  await loadLimiters();
});

describe('stores', () => {
  it('gives every limiter its own store prefix', () => {
    const prefixes = storeOptions.map((s) => s.prefix);
    expect(prefixes.length).toBeGreaterThan(10);
    // A reused store is ERR_ERL_STORE_REUSE: the process fails to boot.
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(limiterOptions.every((o) => o.store !== undefined)).toBe(true);
  });

  it('routes store commands through the shared ioredis connection', () => {
    storeOptions[0].sendCommand('EVAL', 'script', '1', 'key');

    expect(redisMock.call).toHaveBeenCalledWith('EVAL', 'script', '1', 'key');
  });
});

describe('the Meta webhook ceiling', () => {
  it('meters per minute, well above real traffic, by address', () => {
    const webhook = limiterOn('rl:wh:');

    expect(webhook.windowMs).toBe(60_000);
    expect(webhook.max).toBe(3000);
    // Meta's calls carry no account, and the default key is the address
    expect(webhook.keyGenerator).toBeUndefined();
  });

  it('sheds an over-ceiling Meta callback with a 200, never a 429', () => {
    const res: FakeResponse = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);

    limiterOn('rl:wh:').handler?.(
      { method: 'POST', path: '/api/v1/webhooks/whatsapp' } as unknown as Request,
      res
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: false, dropped: 'rate limited' });
    // The drop is invisible to Meta by design, so it has to be visible to us.
    expect(rejectedMock.inc).toHaveBeenCalledWith({ reason: 'rate_limited' });
    expect(loggerMock.warn).toHaveBeenCalled();
  });
});

describe('the general limiters', () => {
  it('read their windows from the environment', () => {
    const api = limiterOn('rl:api:');
    expect(api.windowMs).toBe(900_000);
    expect(api.max).toBe(100);

    const auth = limiterOn('rl:auth:');
    expect(auth.windowMs).toBe(300_000);
    expect(auth.max).toBe(10);
  });
});

describe('the agent search (11 Dec 2026: 120 a minute, 30 before)', () => {
  it('lets one address ask AGENT_SEARCH_PER_MINUTE questions a minute, and says so past it', async () => {
    const { AGENT_SEARCH_PER_MINUTE } = await import('../rate-limit');
    expect(AGENT_SEARCH_PER_MINUTE).toBe(120);

    const agent = limiterOn('rl:agent-search:');
    expect(agent.windowMs).toBe(60_000);
    expect(agent.max).toBe(AGENT_SEARCH_PER_MINUTE);
    expect(agent.message).toEqual({
      status: 'fail',
      code: 'AGENT_SEARCH_RATE_LIMITED',
      message: 'Too many searches from this address: at most 120 a minute.',
    });
  });

  it('is counted by its own budget alone: the public one’s 60 would be the real limit', () => {
    const routes = readFileSync(path.join(__dirname, '../../routes/public.routes.ts'), 'utf8');
    const route = routes.split(/\r?\n/).filter((line) => line.includes("'/agent-search'"));
    expect(route).toEqual([
      "router.get('/agent-search', agentSearchLimiter, agentSearchCtrl.search);",
    ]);
  });
});
