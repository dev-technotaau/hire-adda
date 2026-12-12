/** @jest-environment node */
/**
 * Pages as Markdown for agents (lib/agent/markdown-page.ts): rendered by this
 * process for no one in particular, converted, kept a short while, and the
 * HTML page whenever that can't be done.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { NextRequest } from 'next/server';
import {
  answerAsMarkdown,
  answerMarkdownAddress,
  isMarkdownRender,
  markdownQuery,
  MARKDOWN_RENDER_HEADER,
  wantsMarkdownPage,
} from '../markdown-page';
import { agentMarkdownStats, markdownStore } from '../markdown-store';
import { AGENT_ANSWER_CSP } from '../site';
import { agentTrafficState } from '../traffic';

const html = (main: string) =>
  `<!DOCTYPE html><html lang="en"><head><title>T | Hire Adda</title></head><body><main>${main}</main></body></html>`;

/** next.config.ts's X-Robots-Tag for every page */
const SITE_WIDE = 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';

const seen: Array<{ path: string; headers: http.IncomingHttpHeaders }> = [];
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push({ path: req.url ?? '', headers: req.headers });
    const path = (req.url ?? '').split('?')[0];
    const page = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
      res.end(body);
    };
    if (path === '/missing') return page(404, html('<h1>Page not found</h1>'));
    if (path === '/moved') {
      res.writeHead(308, { location: 'http://hireadda.in/new-place' });
      return res.end();
    }
    if (path === '/busy') return page(429, 'Too many pages at once', { 'retry-after': '7' });
    if (path === '/feed') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{}');
    }
    if (path === '/slow')
      return void setTimeout(() => page(200, html('<p>late</p>')), 1500).unref();
    if (path === '/wait')
      return void setTimeout(() => page(200, html('<p>waited</p>')), 200).unref();
    if (path === '/cookie') return page(200, html('<p>c</p>'), { 'set-cookie': 'a=1; Path=/' });
    if (path === '/big') return page(200, 'x'.repeat(6 * 1024 * 1024 + 10));
    // As Next sends pages: next.config.ts's site-wide X-Robots-Tag, the page's own meta tags
    if (path === '/hidden-job') {
      return page(
        200,
        '<!DOCTYPE html><html lang="en"><head><title>Telecaller | Hire Adda</title>' +
          '<meta name="robots" content="noindex, follow"/>' +
          '<link rel="canonical" href="https://hireadda.in/hidden-job"/></head>' +
          '<body><main><h1>Telecaller</h1></main></body></html>',
        { 'x-robots-tag': SITE_WIDE },
      );
    }
    if (path === '/open-job') {
      return page(
        200,
        '<!DOCTYPE html><html lang="en"><head><title>Tester | Hire Adda</title>' +
          '<meta name="robots" content="index, follow"/>' +
          '<link rel="canonical" href="https://hireadda.in/open-job"/></head>' +
          '<body><main><h1>Tester</h1></main></body></html>',
        { 'x-robots-tag': SITE_WIDE },
      );
    }
    return page(200, html(`<h1>About Hire Adda</h1><p>Path ${req.url}</p>`));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.PORT = String((server.address() as AddressInfo).port);
  process.env.AGENT_MARKDOWN_TIMEOUT_MS = '1000';
  process.env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
  process.env.BFF_SECRET = 'test-bff-secret';
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

beforeEach(() => {
  seen.length = 0;
  markdownStore(32 * 1024 * 1024, 2 * 1024 * 1024).clear();
  delete process.env.AGENT_MARKDOWN;
  delete process.env.AGENT_MARKDOWN_CONCURRENCY;
});

const MD = { accept: 'text/markdown', host: 'hireadda.in', 'x-real-ip': '203.0.113.9' };
const req = (path: string, headers: Record<string, string> = MD, method = 'GET') =>
  new NextRequest(`https://hireadda.in${path}`, { headers, method });

describe('wantsMarkdownPage', () => {
  it('takes page requests that ask for Markdown, and nothing else', () => {
    expect(wantsMarkdownPage(req('/about'))).toBe(true);
    expect(wantsMarkdownPage(req('/about', MD, 'HEAD'))).toBe(true);
    expect(wantsMarkdownPage(req('/about', { accept: 'text/html,*/*;q=0.8' }))).toBe(false);
    expect(wantsMarkdownPage(req('/about', MD, 'POST'))).toBe(false);
    for (const path of ['/api/proxy/x', '/_next/data/x', '/logo.png']) {
      expect(wantsMarkdownPage(req(path))).toBe(false);
    }
    expect(wantsMarkdownPage(req('/about', { ...MD, rsc: '1' }))).toBe(false);
    process.env.AGENT_MARKDOWN = 'off';
    expect(wantsMarkdownPage(req('/about'))).toBe(false);
  });

  it('knows its own renders, and no one can pretend to be one', () => {
    expect(isMarkdownRender(req('/about', { ...MD, [MARKDOWN_RENDER_HEADER]: 'guess' }))).toBe(
      false,
    );
  });
});

describe('markdownQuery', () => {
  it('orders the query, drops tracking, and never keeps a search', () => {
    expect(markdownQuery(new URLSearchParams('b=2&utm_source=x&a=1'))).toEqual({
      search: '?a=1&b=2',
      keep: true,
    });
    expect(markdownQuery(new URLSearchParams('q=python&page=2'))).toEqual({
      search: '?page=2&q=python',
      keep: false,
    });
    expect(markdownQuery(new URLSearchParams('')).search).toBe('');
  });
});

describe('answerAsMarkdown', () => {
  it('renders the page as a signed-out visitor gets it, as Markdown with its headers', async () => {
    const res = await answerAsMarkdown(
      req('/about?utm_source=x', { ...MD, cookie: 'ha_access_token=secret' }),
    );
    expect(res?.status).toBe(200);
    expect(res?.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res?.headers.get('vary')).toBe('Accept');
    expect(res?.headers.get('content-signal')).toBe('ai-train=yes, search=yes, ai-input=yes');
    expect(res?.headers.get('etag')).toMatch(/^W\/"md-[A-Za-z0-9_-]{32}"$/);
    expect(Number(res?.headers.get('x-markdown-tokens'))).toBeGreaterThan(0);
    expect(res?.headers.get('x-agent-markdown')).toBe('MISS');
    expect(res?.headers.get('set-cookie')).toBeNull();
    const text = await res?.text();
    expect(text).toContain('title: "T | Hire Adda"');
    expect(text).toContain('endpoint: "https://hireadda.in/.well-known/search?q={query}"');
    expect(text).toContain('# About Hire Adda');

    const [inner] = seen;
    expect(inner.path).toBe('/about');
    expect(inner.headers.accept).toBe('text/html,application/xhtml+xml');
    expect(inner.headers.cookie).toBeUndefined();
    expect(inner.headers['x-real-ip']).toBe('203.0.113.9');
    expect(inner.headers.host).toBe('hireadda.in');
    expect(inner.headers[MARKDOWN_RENDER_HEADER]).toMatch(/^[0-9a-f]{64}$/);
    expect(
      isMarkdownRender(
        req('/about', { [MARKDOWN_RENDER_HEADER]: String(inner.headers[MARKDOWN_RENDER_HEADER]) }),
      ),
    ).toBe(true);
  });

  it('answers the next agent from the kept copy, and 304 for a copy still current', async () => {
    const first = await answerAsMarkdown(req('/about'));
    const etag = first?.headers.get('etag') as string;
    const second = await answerAsMarkdown(req('/about'));
    expect(second?.headers.get('x-agent-markdown')).toBe('HIT');
    expect(await second?.text()).toBe(await first?.text());
    expect(seen).toHaveLength(1);
    const notModified = await answerAsMarkdown(req('/about', { ...MD, 'if-none-match': etag }));
    expect(notModified?.status).toBe(304);
    expect(await notModified?.text()).toBe('');
  });

  it('sends the headers without the page for HEAD', async () => {
    const res = await answerAsMarkdown(req('/about', MD, 'HEAD'));
    expect(res?.status).toBe(200);
    expect(res?.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(await res?.text()).toBe('');
  });

  it('converts an error page with its status, and keeps none', async () => {
    const res = await answerAsMarkdown(req('/missing'));
    expect(res?.status).toBe(404);
    expect(await res?.text()).toContain('# Page not found');
    await answerAsMarkdown(req('/missing'));
    expect(seen).toHaveLength(2);
  });

  it('passes on a redirect, on the scheme the agent came on', async () => {
    const res = await answerAsMarkdown(req('/moved'));
    expect(res?.status).toBe(308);
    expect(res?.headers.get('location')).toBe('https://hireadda.in/new-place');
  });

  it('passes on the request guard’s "too many" with its wait', async () => {
    const res = await answerAsMarkdown(req('/busy'));
    expect(res?.status).toBe(429);
    expect(res?.headers.get('retry-after')).toBe('7');
  });

  it('leaves to the HTML page what isn’t HTML, is too slow or too big', async () => {
    const before = agentMarkdownStats().events.fallback;
    expect(await answerAsMarkdown(req('/feed'))).toBeNull();
    expect(await answerAsMarkdown(req('/slow'))).toBeNull();
    expect(await answerAsMarkdown(req('/big'))).toBeNull();
    expect(agentMarkdownStats().events.fallback).toBe(before + 3);
  });

  it('never keeps a page that sets a cookie, or a search’s page', async () => {
    await answerAsMarkdown(req('/cookie'));
    await answerAsMarkdown(req('/cookie'));
    await answerAsMarkdown(req('/jobs?q=python&utm_campaign=y'));
    await answerAsMarkdown(req('/jobs?q=python'));
    expect(seen.map((s) => s.path)).toEqual([
      '/cookie',
      '/cookie',
      '/jobs?q=python',
      '/jobs?q=python',
    ]);
  });

  it('renders a page once for everyone asking at the same moment', async () => {
    const [a, b] = await Promise.all([
      answerAsMarkdown(req('/wait')),
      answerAsMarkdown(req('/wait')),
    ]);
    expect(a?.status).toBe(200);
    expect(b?.status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it('keeps a page out of search engines as Markdown when its HTML does (8 Dec 2026)', async () => {
    const res = await answerAsMarkdown(req('/hidden-job'));
    const rules = 'noindex, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';
    expect(res?.status).toBe(200);
    expect(res?.headers.get('x-robots-tag')).toBe(rules);
    expect(res?.headers.get('content-signal')).toBe('ai-train=no, search=no, ai-input=no');
    expect(res?.headers.get('link')).toBe('<https://hireadda.in/hidden-job>; rel="canonical"');
    expect(await res?.text()).toContain(`robots: "${rules}"`);

    // The kept copy, and a 304 for it, say the same
    const hit = await answerAsMarkdown(req('/hidden-job'));
    expect(hit?.headers.get('x-agent-markdown')).toBe('HIT');
    expect(hit?.headers.get('x-robots-tag')).toBe(rules);
    expect(hit?.headers.get('content-signal')).toBe('ai-train=no, search=no, ai-input=no');
    expect(hit?.headers.get('link')).toBe('<https://hireadda.in/hidden-job>; rel="canonical"');
    const etag = hit?.headers.get('etag') as string;
    const notModified = await answerAsMarkdown(
      req('/hidden-job', { ...MD, 'if-none-match': etag }),
    );
    expect(notModified?.status).toBe(304);
    expect(notModified?.headers.get('x-robots-tag')).toBe(rules);
    expect(seen).toHaveLength(1);
  });

  it('passes on the rules of a page search engines may index, with its canonical address', async () => {
    const res = await answerAsMarkdown(req('/open-job'));
    expect(res?.headers.get('x-robots-tag')).toBe(SITE_WIDE);
    expect(res?.headers.get('content-signal')).toBe('ai-train=yes, search=yes, ai-input=yes');
    expect(res?.headers.get('link')).toBe('<https://hireadda.in/open-job>; rel="canonical"');
    expect(await res?.text()).not.toContain('robots:');
  });

  it('marks its own notes (a redirect, a busy pod) as nothing to index', async () => {
    for (const path of ['/moved', '/busy']) {
      const res = await answerAsMarkdown(req(path));
      expect(res?.headers.get('x-robots-tag')).toBe('noindex');
      expect(res?.headers.get('link')).toBeNull();
    }
  });

  it('serves the HTML page past the renders it may run at once', async () => {
    process.env.AGENT_MARKDOWN_CONCURRENCY = '1';
    const before = agentMarkdownStats().events.busy;
    const [slow, other] = await Promise.all([
      answerAsMarkdown(req('/wait')),
      new Promise((r) => setTimeout(r, 50)).then(() => answerAsMarkdown(req('/other'))),
    ]);
    expect(slow?.status).toBe(200);
    expect(other).toBeNull();
    expect(agentMarkdownStats().events.busy).toBe(before + 1);
  });
});

describe('pages at their .md addresses (9 Dec 2026)', () => {
  const AGENT = { host: 'hireadda.in', 'x-real-ip': '203.0.113.9' };
  const at = (path: string, headers: Record<string, string> = AGENT, method = 'GET') =>
    new NextRequest(`https://hireadda.in${path}`, { headers, method });

  it('answers the page as Markdown whatever the Accept, with Content-Usage', async () => {
    const res = await answerMarkdownAddress(
      at('/about.md', { ...AGENT, accept: 'text/html' }),
      '/about',
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('content-signal')).toBe('ai-train=yes, search=yes, ai-input=yes');
    expect(res.headers.get('content-usage')).toBe('train-ai=y, ai-use=y, search=y');
    expect(await res.text()).toContain('# About Hire Adda');
    expect(seen.map((s) => s.path)).toEqual(['/about']);
  });

  it('keeps the query, and the page found by Accept shares its kept copy', async () => {
    await answerMarkdownAddress(at('/jobs.md?page=2'), '/jobs');
    expect(seen[0].path).toBe('/jobs?page=2');
    const byAccept = await answerAsMarkdown(req('/jobs?page=2'));
    expect(byAccept?.headers.get('x-agent-markdown')).toBe('HIT');
  });

  it('leads a redirect to the .md address of where the page went, and only there', async () => {
    const [byAccept, atAddress] = await Promise.all([
      answerAsMarkdown(req('/moved')),
      answerMarkdownAddress(at('/moved.md'), '/moved'),
    ]);
    expect(byAccept?.headers.get('location')).toBe('https://hireadda.in/new-place');
    expect(atAddress.status).toBe(308);
    expect(atAddress.headers.get('location')).toBe('https://hireadda.in/new-place.md');
    expect(await atAddress.text()).toBe('Moved to https://hireadda.in/new-place.md\n');
  });

  it('answers 404 for a page that can’t be read as Markdown: there is no HTML page to send', async () => {
    const res = await answerMarkdownAddress(at('/feed.md'), '/feed');
    expect(res.status).toBe(404);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('content-usage')).toBe('train-ai=n, ai-use=n, search=n');
    expect(await res.text()).toBe('There is no Markdown copy of /feed.\n');
  });

  it('answers 503 with Retry-After past the renders it may run at once', async () => {
    process.env.AGENT_MARKDOWN_CONCURRENCY = '1';
    const [, busy] = await Promise.all([
      answerAsMarkdown(req('/wait')),
      new Promise((r) => setTimeout(r, 50)).then(() =>
        answerMarkdownAddress(at('/other.md'), '/other'),
      ),
    ]);
    expect(busy.status).toBe(503);
    expect(busy.headers.get('retry-after')).toBe('5');
  });

  it('says no to search, AI answers and training for a page kept out of search engines', async () => {
    const res = await answerMarkdownAddress(at('/hidden-job.md'), '/hidden-job');
    expect(res.headers.get('content-signal')).toBe('ai-train=no, search=no, ai-input=no');
    expect(res.headers.get('content-usage')).toBe('train-ai=n, ai-use=n, search=n');
  });

  it('has no copy of a signed-in area or a sign-in page, and none when switched off', async () => {
    for (const target of ['/candidate/profile', '/auth/login', '/billing/plans']) {
      const res = await answerMarkdownAddress(at(`${target}.md`), target);
      expect(res.status).toBe(404);
    }
    process.env.AGENT_MARKDOWN = 'off';
    expect((await answerMarkdownAddress(at('/about.md'), '/about')).status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it('takes GET and HEAD only, and renders nothing for Next’s own fetch', async () => {
    const post = await answerMarkdownAddress(at('/about.md', AGENT, 'POST'), '/about');
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
    const head = await answerMarkdownAddress(at('/about.md', AGENT, 'HEAD'), '/about');
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    seen.length = 0;
    for (const nextFetch of [{ rsc: '1' }, { 'next-router-prefetch': '1' }]) {
      const res = await answerMarkdownAddress(
        at('/about.md', { ...AGENT, ...nextFetch }),
        '/about',
      );
      expect(res.status).toBe(204);
    }
    expect(seen).toHaveLength(0);
  });
});

describe('what the AI agents dashboard records, and the answers’ CSP (11 Dec 2026)', () => {
  const AGENT = { ...MD, 'user-agent': 'Mozilla/5.0 (compatible; ClaudeBot/1.0)' };
  const events = () => agentTrafficState().queue;
  beforeEach(() => {
    agentTrafficState().queue.length = 0;
  });

  it('a page converted, then from its kept copy, with its sizes for the token savings', async () => {
    await answerAsMarkdown(req('/about', AGENT));
    await answerAsMarkdown(req('/about', AGENT));
    const [first, second] = events();
    expect(first).toMatchObject({
      channel: 'markdown',
      door: 'accept',
      method: 'GET',
      outcome: 'rendered',
      status: 200,
      cache: 'MISS',
      path: '/about',
      agent: 'ClaudeBot',
      agentKind: 'ai_training',
    });
    expect(first.htmlBytes).toBeGreaterThan(0);
    expect(first.markdownBytes).toBeGreaterThan(0);
    expect(first.tokens).toBeGreaterThan(0);
    expect(second).toMatchObject({
      outcome: 'cached',
      cache: 'HIT',
      htmlBytes: first.htmlBytes,
      markdownBytes: first.markdownBytes,
    });
  });

  it('why a page fell back to its HTML', async () => {
    expect(await answerAsMarkdown(req('/feed', AGENT))).toBeNull();
    expect(await answerAsMarkdown(req('/big', AGENT))).toBeNull();
    expect(await answerAsMarkdown(req('/slow', AGENT))).toBeNull();
    expect(events().map((e) => [e.outcome, e.reason, e.htmlBytes])).toEqual([
      ['fallback', 'not_html', null],
      ['fallback', 'too_large', null],
      ['fallback', 'timeout', null],
    ]);
  });

  it('a page not modified, and a redirect', async () => {
    const first = await answerAsMarkdown(req('/about', AGENT));
    await answerAsMarkdown(
      req('/about', { ...AGENT, 'if-none-match': first?.headers.get('etag') ?? '' }),
    );
    await answerAsMarkdown(req('/moved', AGENT));
    expect(events().map((e) => [e.outcome, e.status])).toEqual([
      ['rendered', 200],
      ['not_modified', 304],
      ['redirect', 308],
    ]);
  });

  it('a .md address: the page, a refusal, and a page with no copy', async () => {
    const at = (path: string, method = 'GET') =>
      new NextRequest(`https://hireadda.in${path}`, { headers: AGENT, method });
    await answerMarkdownAddress(at('/about.md'), '/about');
    await answerMarkdownAddress(at('/about.md', 'POST'), '/about');
    await answerMarkdownAddress(at('/candidate/profile.md'), '/candidate/profile');
    expect(events().map((e) => [e.door, e.outcome, e.reason, e.status])).toEqual([
      ['md_address', 'rendered', null, 200],
      ['md_address', 'bad_request', 'METHOD_NOT_ALLOWED', 405],
      ['md_address', 'not_found', 'no_markdown_copy', 404],
    ]);
  });

  it('every Markdown answer and note loads nothing: a strict CSP', async () => {
    const page = await answerAsMarkdown(req('/about', AGENT));
    expect(page?.headers.get('content-security-policy')).toBe(AGENT_ANSWER_CSP);
    const refused = await answerMarkdownAddress(
      new NextRequest('https://hireadda.in/about.md', { headers: AGENT, method: 'POST' }),
      '/about',
    );
    expect(refused.headers.get('content-security-policy')).toBe(AGENT_ANSWER_CSP);
    expect(AGENT_ANSWER_CSP).toMatch(/default-src 'none'/);
    expect(AGENT_ANSWER_CSP).toMatch(/sandbox/);
  });
});
