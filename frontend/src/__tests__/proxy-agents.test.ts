/** @jest-environment node */
/**
 * proxy.ts and AI agents (lib/agent): /.well-known/search answered here for
 * every method, pages as Markdown before any sign-in redirect, the HTML page
 * when Markdown can't be had, and Vary: Accept on every page. Since 9 Dec
 * 2026: the /.well-known files made by code, the MCP server and its card,
 * and pages at their .md addresses.
 */
import { NextRequest, NextResponse } from 'next/server';

const mockWants = jest.fn();
const mockMarkdown = jest.fn();
const mockAddress = jest.fn();
const mockSearch = jest.fn();
const mockCache = jest.fn();
const mockMcp = jest.fn();
const mockCard = jest.fn();
jest.mock('@/lib/agent/markdown-page', () => ({
  wantsMarkdownPage: (r: unknown) => mockWants(r),
  answerAsMarkdown: (r: unknown) => mockMarkdown(r),
  answerMarkdownAddress: (...args: unknown[]) => mockAddress(...args),
}));
jest.mock('@/lib/agent/mcp/handler', () => ({
  mcpResponse: (r: unknown) => mockMcp(r),
}));
jest.mock('@/lib/agent/mcp/server-card', () => ({
  ...jest.requireActual('@/lib/agent/mcp/server-card'),
  mcpServerCardResponse: (r: unknown) => mockCard(r),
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
  mockAddress.mockReset().mockImplementation(async () => new NextResponse('# md', { status: 200 }));
  mockMcp
    .mockReset()
    .mockImplementation(async () => new NextResponse('{"mcp":1}', { status: 200 }));
  mockCard.mockReset().mockImplementation(() => new NextResponse('{"card":1}', { status: 200 }));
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

  it('runs on that address, the API catalog and the files it makes alone among /.well-known ones', () => {
    expect(config.matcher).toEqual([
      expect.stringContaining('\\.well-known'),
      '/.well-known/search',
      '/.well-known/api-catalog',
      '/.well-known/security.txt',
      '/.well-known/tdmrep.json',
      '/.well-known/passkey-endpoints',
      '/.well-known/ai-catalog.json',
    ]);
  });

  it('answers the /.well-known files it makes itself (9 Dec 2026)', async () => {
    const security = await proxy(req('/.well-known/security.txt'));
    expect(security.status).toBe(200);
    expect(security.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await security.text()).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T00:00:00\.000Z$/m);
    const passkeys = await proxy(req('/.well-known/passkey-endpoints'));
    expect(passkeys.status).toBe(200);
    expect(JSON.parse(await passkeys.text())).toHaveProperty('manage');
    for (const path of ['/.well-known/tdmrep.json', '/.well-known/ai-catalog.json']) {
      expect((await proxy(req(path))).status).toBe(200);
    }
    expect(mockCache).not.toHaveBeenCalled();
  });

  it('answers the MCP server and its card, never as pages (9 Dec 2026)', async () => {
    const cookie = `ha_access_token=${token('CANDIDATE')}`;
    const mcp = await proxy(req('/mcp', { method: 'POST', headers: { cookie } }));
    expect(await mcp.text()).toBe('{"mcp":1}');
    expect(await (await proxy(req('/mcp/server-card'))).text()).toBe('{"card":1}');
    expect(mockCache).not.toHaveBeenCalled();
    expect(mockWants).not.toHaveBeenCalled();
  });

  it('answers a page at its .md address before the file rule and any sign-in redirect (9 Dec 2026)', async () => {
    const cookie = `ha_access_token=${token('EMPLOYER')}`;
    expect(await (await proxy(req('/about.md', { headers: { cookie } }))).text()).toBe('# md');
    expect(mockAddress.mock.calls[0][1]).toBe('/about');
    await proxy(req('/index.html.md'));
    expect(mockAddress.mock.calls[1][1]).toBe('/');
    // A file's address isn't a page's: left to the file rule
    const file = await proxy(req('/robots.txt.md'));
    expect(mockAddress).toHaveBeenCalledTimes(2);
    expect(file.headers.get('vary')).toBeNull();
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
