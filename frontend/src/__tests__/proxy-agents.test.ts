/** @jest-environment node */
/**
 * proxy.ts and AI agents (lib/agent): /.well-known/search answered here for
 * every method, pages as Markdown before any sign-in redirect, the HTML page
 * when Markdown can't be had, and Vary: Accept on every page.
 */
import { NextRequest, NextResponse } from 'next/server';

const mockWants = jest.fn();
const mockMarkdown = jest.fn();
const mockSearch = jest.fn();
const mockCache = jest.fn();
jest.mock('@/lib/agent/markdown-page', () => ({
  wantsMarkdownPage: (r: unknown) => mockWants(r),
  answerAsMarkdown: (r: unknown) => mockMarkdown(r),
}));
jest.mock('@/lib/agent/search/handler', () => ({
  agentSearchResponse: (r: unknown) => mockSearch(r),
}));
jest.mock('@/lib/page-cache', () => ({
  answerFromPageCache: (...args: unknown[]) => mockCache(...args),
  isPageCacheFill: () => false,
  PLACEHOLDER_NONCE: 'aGEtcGFnZS1jYWNoZS0wMDAwLW5vbmNlLXBsYWNlaG9sZGVy',
}));

import { config, proxy } from '@/proxy';

const token = (role: string) =>
  `x.${Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.y`;
const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://hireadda.in${path}`, {
    method: init.method ?? 'GET',
    headers: init.headers ?? {},
  });

beforeEach(() => {
  mockWants.mockReset().mockReturnValue(false);
  mockMarkdown.mockReset().mockResolvedValue(null);
  mockSearch
    .mockReset()
    .mockImplementation(async () => new NextResponse('# results', { status: 200 }));
  mockCache.mockReset().mockResolvedValue(null);
});

describe('proxy and AI agents', () => {
  it('answers /.well-known/search itself, for every method, QUERY included', async () => {
    for (const method of ['GET', 'HEAD', 'POST', 'QUERY', 'OPTIONS', 'DELETE']) {
      const res = await proxy(req('/.well-known/search?q=a', { method }));
      // The handler's own answer, whatever it is (mocked here)
      expect(await res.text()).toBe('# results');
    }
    expect(mockSearch).toHaveBeenCalledTimes(6);
    expect(mockCache).not.toHaveBeenCalled();
  });

  it('runs on that address and the API catalog alone among /.well-known ones', () => {
    expect(config.matcher).toContain('/.well-known/search');
    expect(config.matcher).toContain('/.well-known/api-catalog');
    expect(config.matcher).toHaveLength(3);
    expect(config.matcher[0]).toContain('\\.well-known');
  });

  it('answers /.well-known/api-catalog itself, as RFC 9727 asks (8 Dec 2026)', async () => {
    const res = await proxy(req('/.well-known/api-catalog'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/linkset+json');
    expect(res.headers.get('link')).toContain('rel="api-catalog"');
    const head = await proxy(req('/.well-known/api-catalog', { method: 'HEAD' }));
    expect(head.headers.get('link')).toContain('rel="api-catalog"');
    expect(mockSearch).not.toHaveBeenCalled();
    expect(mockCache).not.toHaveBeenCalled();
  });

  it('answers a page as Markdown before any sign-in redirect', async () => {
    const markdown = new NextResponse('---\n---\n# Home', { status: 200 });
    mockWants.mockReturnValue(true);
    mockMarkdown.mockResolvedValue(markdown);
    const res = await proxy(
      req('/', {
        headers: { accept: 'text/markdown', cookie: `ha_access_token=${token('CANDIDATE')}` },
      }),
    );
    expect(res).toBe(markdown);
    expect(mockCache).not.toHaveBeenCalled();
  });

  it('serves the HTML page, saying it varies by Accept, when Markdown can’t be had', async () => {
    mockWants.mockReturnValue(true);
    const res = await proxy(req('/about', { headers: { accept: 'text/markdown' } }));
    expect(mockMarkdown).toHaveBeenCalledTimes(1);
    expect(res.headers.get('vary')).toBe('Accept');
    expect(res.headers.get('x-nonce')).toHaveLength(48);
  });

  it('says every page varies by Accept: fresh, cached and redirects', async () => {
    expect((await proxy(req('/jobs'))).headers.get('vary')).toBe('Accept');
    mockCache.mockResolvedValue(
      new NextResponse('cached', { headers: { vary: 'rsc, next-router-state-tree' } }),
    );
    expect((await proxy(req('/about'))).headers.get('vary')).toBe(
      'rsc, next-router-state-tree, Accept',
    );
    mockCache.mockResolvedValue(new NextResponse('cached', { headers: { vary: 'Accept, rsc' } }));
    expect((await proxy(req('/about'))).headers.get('vary')).toBe('Accept, rsc');
    const redirect = await proxy(req('/candidate/profile'));
    expect(redirect.status).toBe(307);
    expect(redirect.headers.get('vary')).toBe('Accept');
  });

  it('leaves files and the API as they were', async () => {
    expect((await proxy(req('/api/proxy/v1/jobs'))).headers.get('vary')).toBeNull();
    expect((await proxy(req('/manifest.json'))).headers.get('vary')).toBeNull();
    expect(mockWants).not.toHaveBeenCalled();
  });
});
