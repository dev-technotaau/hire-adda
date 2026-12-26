/**
 * The minute's look at the crawler's proxy (26 Dec 2026): a page of ours through
 * it, what the Overview page shows of it, and its server's traffic this month.
 */
import { fakeRedis } from '../../../community/__tests__/fake-redis';

const cache = fakeRedis();
const way = { mode: 'proxy', answer: null as Error | null };
const noted: Array<string | null> = [];
const traffic = { read: 0, written: 0 };
const asked: string[] = [];
const gauges: Record<string, number> = {};
const gauge = (name: string) => ({ set: (value: number) => void (gauges[name] = value) });

jest.mock('../../../config/redis', () => ({ redis: cache.redis }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn() },
}));
jest.mock('../../metrics', () => ({
  ingestProxyUp: gauge('up'),
  ingestProxyCertExpiry: gauge('cert'),
  ingestProxyMonthBytes: gauge('bytes'),
  ingestProxyMonthAllowance: gauge('allowance'),
}));
jest.mock('../../../utils/egress-proxy', () => ({
  egressState: () =>
    way.mode === 'proxy'
      ? { mode: 'proxy', proxy: { host: '192.0.2.7' } }
      : { mode: way.mode, why: 'not set up' },
  egressFetch: async (url: string) => {
    asked.push(url);
    if (way.answer) throw new TypeError('fetch failed', { cause: way.answer });
    return new Response('{}');
  },
  noteProxyCheck: (problem: string | null) => noted.push(problem),
  proxyHealth: () => ({ certExpiresAt: Date.parse('2028-12-26T00:00:00Z') }),
  takeProxyTraffic: () => {
    const out = { ...traffic };
    Object.assign(traffic, { read: 0, written: 0 });
    return out;
  },
}));

import { checkProxy, lastProxyState } from '../proxy-watch';

const GB = 1024 ** 3;

beforeEach(() => {
  cache.reset();
  Object.assign(way, { mode: 'proxy', answer: null });
  Object.assign(traffic, { read: 0, written: 0 });
  for (const list of [noted, asked]) list.length = 0;
  process.env.FRONTEND_URL = 'https://hireadda.in/';
  delete process.env.INGEST_EGRESS_PROXY_MONTHLY_GB;
});

it('is up when a page of ours comes through, and says so to the console and the alerts', async () => {
  const at = new Date('2026-12-27T06:30:00Z');
  expect(await checkProxy(at)).toEqual({
    mode: 'proxy',
    up: true,
    address: '192.0.2.7',
    checkedAt: at.toISOString(),
    problem: null,
    certExpiresAt: '2028-12-26T00:00:00.000Z',
    monthBytes: 0,
    monthAllowanceBytes: 1_536 * GB,
  });
  expect(asked).toEqual(['https://hireadda.in/bot/ips.json']);
  expect(noted).toEqual([null]);
  expect(gauges).toMatchObject({ up: 1, cert: Date.parse('2028-12-26T00:00:00Z') / 1000 });
  expect(await lastProxyState()).toMatchObject({ up: true, address: '192.0.2.7' });
  // A worker that is gone leaves no "up" behind for long
  expect(cache.expiry('ingest:proxy:state')).toBeLessThanOrEqual(15 * 60);
});

it('is down with why when it doesn’t', async () => {
  way.answer = new Error('no answer from 192.0.2.7:3129 in 10 s');
  expect(await checkProxy()).toMatchObject({ up: false, problem: way.answer.message });
  expect(noted).toEqual([way.answer.message]);
  expect(gauges.up).toBe(0);
});

it('is down in production without a setting, and asks nothing', async () => {
  way.mode = 'closed';
  expect(await checkProxy()).toMatchObject({
    mode: 'closed',
    up: false,
    address: null,
    problem: 'not set up',
  });
  expect(asked).toEqual([]);
});

it('counts what passes both ways, twice, against the month’s allowance', async () => {
  process.env.INGEST_EGRESS_PROXY_MONTHLY_GB = '100';
  const december = new Date('2026-12-31T23:59:00Z');
  Object.assign(traffic, { read: 900, written: 100 });
  // In from the site and out to us, and the packets around them
  expect((await checkProxy(december)).monthBytes).toBe(2_100);
  Object.assign(traffic, { read: 1_000, written: 0 });
  expect(await checkProxy(december)).toMatchObject({
    monthBytes: 4_200,
    monthAllowanceBytes: 100 * GB,
  });
  expect((await checkProxy(new Date('2027-01-01T00:00:30Z'))).monthBytes).toBe(0);
});

it('says nothing when the worker hasn’t checked for a while', async () => {
  expect(await lastProxyState()).toBeNull();
});
