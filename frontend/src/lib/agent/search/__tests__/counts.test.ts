/** @jest-environment node */
/**
 * Counts for the pages people searched that the catalogue doesn't hold
 * (lib/agent/search/counts.ts): counted as the sitemap counts them, so its
 * thin-page rule can leave the thin ones out; kept when they can't be counted.
 */
import { countSearchedPages } from '../counts';
import type { ApiSitePage } from '../results';

const mockFetch = jest.fn();
const realFetch = global.fetch;

beforeAll(() => {
  global.fetch = mockFetch as unknown as typeof fetch;
  process.env.BFF_SECRET = 'test-secret';
});
afterAll(() => {
  global.fetch = realFetch;
});
beforeEach(() => mockFetch.mockReset());

const counts = (values: Array<number | null>) =>
  new Response(JSON.stringify({ status: 'success', data: { counts: values } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const PAGES: ApiSitePage[] = [
  { kind: 'popular', path: '/jobs/python-developer-jobs-in-pune', count: null, total: null },
  { kind: 'popular', path: '/jobs/aws-data-engineer-jobs-in-pune', count: 4, total: 40000 },
  { kind: 'companies-in', place: 'Pune', count: 40 },
];

it('counts the uncounted ones as the sitemap does, every job first', async () => {
  mockFetch.mockResolvedValue(counts([40000, 3]));
  const out = await countSearchedPages(PAGES, 'http://nginx/api/v1/');
  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('http://nginx/api/v1/public/jobs/landing-counts');
  expect(init.method).toBe('POST');
  expect((init.headers as Record<string, string>)['x-bff-secret']).toBe('test-secret');
  const body = JSON.parse(String(init.body)) as { presets: Array<Record<string, string>> };
  expect(body.presets[0]).toEqual({});
  expect(body.presets).toHaveLength(2);
  expect(out[0]).toEqual({
    kind: 'popular',
    path: '/jobs/python-developer-jobs-in-pune',
    count: 3,
    total: 40000,
  });
  // The rest as they were
  expect(out.slice(1)).toEqual(PAGES.slice(1));
});

it('asks nothing when every page has its count', async () => {
  const counted = PAGES.slice(1);
  expect(await countSearchedPages(counted, 'http://nginx/api/v1')).toBe(counted);
  expect(mockFetch).not.toHaveBeenCalled();
});

it('keeps the pages as they were when the counts can’t be read', async () => {
  mockFetch.mockRejectedValue(new Error('down'));
  expect(await countSearchedPages(PAGES, 'http://nginx/api/v1')).toBe(PAGES);
  mockFetch.mockResolvedValue(new Response('{}', { status: 503 }));
  expect(await countSearchedPages(PAGES, 'http://nginx/api/v1')).toBe(PAGES);
});
