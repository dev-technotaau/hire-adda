/** @jest-environment node */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { NextRequest } from 'next/server';
import { answerFromPageCache, FILL_HEADER, isPageCacheFill } from '..';
import { PLACEHOLDER_NONCE } from '../nonce';
import { pageCacheStats, pageStore } from '../store';

const TRACE = 'aaaabbbbccccddddeeeeffff00001111-2222333344445555-1';
const HTML = (extra = '') =>
  `<!DOCTYPE html><html><head><meta name="sentry-trace" content="${TRACE}"/><script nonce="${PLACEHOLDER_NONCE}">1</script></head>` +
  `<body>${extra}<script nonce="${PLACEHOLDER_NONCE}">self.__next_f.push([1,"{\\"n\\":\\"${PLACEHOLDER_NONCE}\\"}"])</script></body></html>`;

const seen: { path: string; host?: string; fill?: string }[] = [];
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push({
      path: req.url ?? '',
      host: req.headers.host,
      fill: req.headers[FILL_HEADER] as string | undefined,
    });
    const path = (req.url ?? '').split('?')[0];
    const html = (
      status: number,
      headers: Record<string, string | string[]> = {},
      body = HTML(),
    ) => {
      res.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate',
        vary: 'rsc, next-router-state-tree',
        link: '</_next/static/a.css>; rel=preload; as=style',
        'x-frame-options': 'SAMEORIGIN',
        'content-security-policy': `script-src 'nonce-${PLACEHOLDER_NONCE}'`,
        'x-nonce': PLACEHOLDER_NONCE,
        ...headers,
      });
      res.end(body);
    };
    if (path === '/jobs/cookie') return html(200, { 'set-cookie': 'x=1; Path=/' });
    if (path === '/jobs/missing') return html(404);
    if (path === '/jobs/moved') {
      res.writeHead(308, { location: 'https://hireadda.in/jobs/new-place' });
      return res.end();
    }
    if (path === '/jobs/slow') return void setTimeout(() => html(200), 1500).unref();
    if (path === '/jobs/no-nonce') return html(200, {}, '<html><script>1</script></html>');
    if (path === '/companies') return void setTimeout(() => html(200, {}, HTML('companies')), 100);
    return html(200);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.PORT = String((server.address() as AddressInfo).port);
  process.env.BFF_SECRET = 'test-bff-secret-of-reasonable-length';
  process.env.PAGE_CACHE_ENABLED = 'true';
  process.env.PAGE_CACHE_FILL_TIMEOUT_MS = '1000';
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  delete process.env.PAGE_CACHE_ENABLED;
});

beforeEach(() => {
  seen.length = 0;
  pageStore(128 * 1024 * 1024, 4 * 1024 * 1024).clear();
  process.env.PAGE_CACHE_ENABLED = 'true';
  delete process.env.PAGE_CACHE_GROUPS;
});

const securityHeaders = (nonce: string) => ({
  'content-security-policy': `script-src 'nonce-${nonce}'`,
  'x-nonce': nonce,
  'reporting-endpoints': 'default="https://api.hireadda.in/api/csp-report"',
});
const ctx = { framable: false, securityHeaders };
const get = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(`https://hireadda.in${path}`, { headers: { host: 'hireadda.in', ...headers } });

async function read(res: Response | null) {
  expect(res).not.toBeNull();
  return { res: res!, body: await res!.text() };
}

describe('answerFromPageCache', () => {
  it('fills on a miss, then answers from memory with a fresh nonce each time', async () => {
    const first = await read(await answerFromPageCache(get('/jobs?utm_source=mail&page=2'), ctx));
    const second = await read(await answerFromPageCache(get('/jobs?page=2&gclid=x'), ctx));

    expect(first.res.headers.get('x-page-cache')).toBe('MISS');
    expect(second.res.headers.get('x-page-cache')).toBe('HIT');
    expect(seen).toHaveLength(1);
    // Rendered for no one in particular: tracking parameters dropped, marked as a fill.
    expect(seen[0]).toMatchObject({ path: '/jobs?page=2', host: 'hireadda.in' });
    expect(seen[0].fill).toMatch(/^[0-9a-f]{64}$/);

    for (const { res, body } of [first, second]) {
      const nonce = res.headers.get('x-nonce')!;
      expect(nonce).toHaveLength(48);
      expect(res.headers.get('content-security-policy')).toBe(`script-src 'nonce-${nonce}'`);
      expect(body.split(nonce)).toHaveLength(4);
      expect(body).not.toContain(PLACEHOLDER_NONCE);
      expect(body).not.toContain(TRACE);
      expect(res.headers.get('vary')).toBe('rsc, next-router-state-tree');
      expect(res.headers.get('link')).toContain('rel=preload');
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    }
    expect(first.res.headers.get('x-nonce')).not.toBe(second.res.headers.get('x-nonce'));
  });

  it('fills once for many visitors arriving together', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => answerFromPageCache(get('/companies'), ctx)),
    );
    expect(seen).toHaveLength(1);
    const nonces = new Set(results.map((r) => r!.headers.get('x-nonce')));
    expect(nonces.size).toBe(5);
    for (const r of results) expect(await r!.text()).toContain('companies');
  });

  it('never stores or replays a page that sets a cookie', async () => {
    expect(await answerFromPageCache(get('/jobs/cookie'), ctx)).toBeNull();
    expect(await answerFromPageCache(get('/jobs/cookie'), ctx)).toBeNull();
    expect(seen).toHaveLength(2);
    expect(pageCacheStats().entries).toBe(0);
  });

  it('serves a not-found page once without storing it', async () => {
    const { res, body } = await read(await answerFromPageCache(get('/jobs/missing'), ctx));
    expect(res.status).toBe(404);
    expect(body).toContain(res.headers.get('x-nonce')!);
    await answerFromPageCache(get('/jobs/missing'), ctx);
    expect(seen).toHaveLength(2);
  });

  it('passes a redirect through', async () => {
    const res = await answerFromPageCache(get('/jobs/moved'), ctx);
    expect(res?.status).toBe(308);
    expect(res?.headers.get('location')).toBe('https://hireadda.in/jobs/new-place');
  });

  it('falls back to the normal render when a fill is slow or holds no placeholder', async () => {
    expect(await answerFromPageCache(get('/jobs/slow'), ctx)).toBeNull();
    expect(await answerFromPageCache(get('/jobs/no-nonce'), ctx)).toBeNull();
    expect(pageCacheStats().events.fill_error).toBeGreaterThan(0);
  });

  it('stays out of the way when it should', async () => {
    expect(await answerFromPageCache(get('/jobs'), { ...ctx, framable: true })).toBeNull();
    expect(await answerFromPageCache(get('/jobs', { rsc: '1' }), ctx)).toBeNull();
    expect(await answerFromPageCache(get('/candidate'), ctx)).toBeNull();
    expect(await answerFromPageCache(get('/jobs?q=driver'), ctx)).toBeNull();
    process.env.PAGE_CACHE_GROUPS = 'static';
    expect(await answerFromPageCache(get('/jobs'), ctx)).toBeNull();
    process.env.PAGE_CACHE_ENABLED = 'false';
    expect(await answerFromPageCache(get('/about'), ctx)).toBeNull();
    expect(seen).toHaveLength(0);
  });
});

describe('isPageCacheFill', () => {
  it('accepts only this process own token', async () => {
    await answerFromPageCache(get('/jobs'), ctx);
    const token = seen[0].fill!;
    expect(isPageCacheFill(get('/jobs', { [FILL_HEADER]: token }))).toBe(true);
    expect(
      isPageCacheFill(
        get('/jobs', { [FILL_HEADER]: token.replace(/.$/, token.endsWith('0') ? '1' : '0') }),
      ),
    ).toBe(false);
    expect(isPageCacheFill(get('/jobs', { [FILL_HEADER]: 'short' }))).toBe(false);
    expect(isPageCacheFill(get('/jobs'))).toBe(false);
  });
});
