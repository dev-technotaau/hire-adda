/** @jest-environment node */
/**
 * Our MCP server's tools (lib/agent/mcp/tools.ts, 9 Dec 2026): the search as
 * /.well-known/search runs it, and any public page as Markdown, redirects
 * followed and pages kept out of search engines left unread.
 */
import { NextResponse, type NextRequest } from 'next/server';

const mockRun = jest.fn();
const mockPage = jest.fn();
const mockRecordSearch = jest.fn();
jest.mock('../../search/handler', () => ({
  runAgentSearch: (...args: unknown[]) => mockRun(...args),
  recordSearch: (...args: unknown[]) => mockRecordSearch(...args),
  RATE_LIMITED_TEXT: 'Too many questions from this address: at most 120 a minute.',
  UNAVAILABLE_TEXT: 'Search is unavailable just now. Try again in a minute.',
}));
jest.mock('../../markdown-page', () => ({
  answerAsMarkdown: (...args: unknown[]) => mockPage(...args),
}));

import { callTool, pageOf, TOOLS } from '../tools';

const ORIGIN = 'https://hireadda.in';
const ASKER = new Headers({
  host: 'hireadda.in',
  'x-real-ip': '203.0.113.9',
  cookie: 'ha_access_token=secret',
});

const markdown = (status: number, body: string, headers: Record<string, string> = {}) =>
  new NextResponse(body, {
    status,
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'content-signal': 'ai-train=yes, search=yes, ai-input=yes',
      ...headers,
    },
  });

beforeAll(() => {
  process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
});
beforeEach(() => {
  mockRun.mockReset();
  mockPage.mockReset();
  mockRecordSearch.mockReset();
  delete process.env.AGENT_SEARCH;
  delete process.env.AGENT_MARKDOWN;
});

describe('the tool definitions', () => {
  it('have names, titles and object schemas, and say they only read', () => {
    for (const tool of TOOLS) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/);
      expect(tool.title.length).toBeGreaterThan(0);
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      expect(tool.annotations.readOnlyHint).toBe(true);
    }
  });
});

describe('search', () => {
  it('runs the question as /.well-known/search does, as the agent, and answers its Markdown', async () => {
    const run = {
      kind: 'answer',
      outcome: 'nothing_found',
      answer: {
        question: 'python developer in pune',
        results: [],
        words: 'python developer',
        place: 'Pune',
        corrected: null,
        unavailable: [],
      },
    };
    mockRun.mockResolvedValue(run);
    const answer = await callTool(ASKER, 'search', {
      q: '  python   developer in pune ',
      types: ['jobs'],
      limit: 5,
    });
    expect(answer?.isError).toBe(false);
    expect(answer?.text).toContain('# Search results for: "python developer in pune"');
    const [headers, ask] = mockRun.mock.calls[0];
    expect(headers).toBe(ASKER);
    expect(ask).toEqual({ q: 'python developer in pune', limit: 5, types: ['jobs'] });
    // Counted for the AI agents dashboard as a question that came by MCP (11 Dec 2026)
    const [asker, door, , event, counted] = mockRecordSearch.mock.calls[0];
    expect(asker).toBe(ASKER);
    expect(door).toBe('mcp');
    expect(event).toMatchObject({
      method: 'tools/call',
      outcome: 'nothing_found',
      question: 'python developer in pune',
      limit: 5,
      types: ['jobs'],
    });
    expect(counted).toBe(run);
  });

  it('says what went wrong as an error result', async () => {
    expect((await callTool(ASKER, 'search', {}))?.isError).toBe(true);
    expect((await callTool(ASKER, 'search', { q: 'x'.repeat(301) }))?.text).toContain(
      '300 characters',
    );
    mockRun.mockResolvedValue({ kind: 'limited', retryAfter: '42' });
    expect((await callTool(ASKER, 'search', { q: 'a' }))?.text).toBe(
      'Too many questions from this address: at most 120 a minute. Try again in 42 seconds.',
    );
    mockRun.mockResolvedValue({ kind: 'unavailable' });
    expect((await callTool(ASKER, 'search', { q: 'a' }))?.isError).toBe(true);
    process.env.AGENT_SEARCH = 'off';
    expect((await callTool(ASKER, 'search', { q: 'a' }))?.text).toContain('switched off');
    // Each counted with how it went
    expect(mockRecordSearch.mock.calls.map((c) => [c[1], c[3].outcome, c[3].reason])).toEqual([
      ['mcp', 'bad_request', 'QUERY_MISSING'],
      ['mcp', 'bad_request', 'QUERY_TOO_LONG'],
      ['mcp', 'rate_limited', undefined],
      ['mcp', 'unavailable', undefined],
      ['mcp', 'off', undefined],
    ]);
  });
});

describe('read_page', () => {
  it('takes our addresses and paths, .md ones too, and nothing else', () => {
    expect(pageOf('https://hireadda.in/about', ORIGIN)).toEqual({ path: '/about' });
    expect(pageOf('https://www.hireadda.in/jobs?page=2#x', ORIGIN)).toEqual({
      path: '/jobs?page=2',
    });
    expect(pageOf('/jobs/in/pune', ORIGIN)).toEqual({ path: '/jobs/in/pune' });
    expect(pageOf('/about.md', ORIGIN)).toEqual({ path: '/about' });
    expect(pageOf('https://hireadda.in/index.html.md', ORIGIN)).toEqual({ path: '/' });
    for (const bad of [
      'https://evil.example/about',
      '//evil.example/x',
      'javascript:alert(1)',
      '',
      42,
    ]) {
      expect(pageOf(bad, ORIGIN)).toHaveProperty('error');
    }
    for (const closed of ['/candidate/profile', '/auth/login', '/robots.txt', '/billing/plans']) {
      expect(pageOf(closed, ORIGIN)).toHaveProperty('error');
    }
  });

  it('reads the page as at its .md address, with the agent’s address and never its cookies', async () => {
    mockPage.mockResolvedValue(markdown(200, '# About Hire Adda\n'));
    const answer = await callTool(ASKER, 'read_page', { url: '/about?utm_source=x' });
    expect(answer).toEqual({ text: '# About Hire Adda', isError: false });
    const [request, ask] = mockPage.mock.calls[0] as [NextRequest, unknown];
    // Counted on the AI agents dashboard as a page read by MCP
    expect(ask).toEqual({ path: '/about', alias: true, door: 'mcp' });
    expect(request.nextUrl.href).toBe('https://hireadda.in/about?utm_source=x');
    expect(request.headers.get('x-real-ip')).toBe('203.0.113.9');
    expect(request.headers.get('cookie')).toBeNull();
  });

  it('follows redirects to our own pages, and says where one left the site', async () => {
    mockPage
      .mockResolvedValueOnce(
        markdown(308, 'Moved', { location: 'https://hireadda.in/new-place.md' }),
      )
      .mockResolvedValueOnce(markdown(200, '# New place'));
    expect((await callTool(ASKER, 'read_page', { url: '/old-place' }))?.text).toBe('# New place');
    expect((mockPage.mock.calls[1][1] as { path: string }).path).toBe('/new-place');

    mockPage
      .mockReset()
      .mockResolvedValue(markdown(302, 'Moved', { location: 'https://example.com/x' }));
    const away = await callTool(ASKER, 'read_page', { url: '/out' });
    expect(away).toEqual({ text: '/out has moved to https://example.com/x.', isError: true });
  });

  it('doesn’t read a page kept out of search engines, as its Content-Signal asks', async () => {
    mockPage.mockResolvedValue(
      markdown(200, '# Hidden', { 'content-signal': 'ai-train=no, search=no, ai-input=no' }),
    );
    const answer = await callTool(ASKER, 'read_page', { url: '/jobs/hidden' });
    expect(answer?.isError).toBe(true);
    expect(answer?.text).not.toContain('# Hidden');
  });

  it('says what went wrong as an error result', async () => {
    mockPage.mockResolvedValue(markdown(404, '# Page not found'));
    expect(await callTool(ASKER, 'read_page', { url: '/nope' })).toEqual({
      text: '# Page not found',
      isError: true,
    });
    mockPage.mockResolvedValue(markdown(429, 'Too many pages at once.', { 'retry-after': '7' }));
    expect((await callTool(ASKER, 'read_page', { url: '/about' }))?.text).toContain(
      'Retry after 7 seconds',
    );
    process.env.AGENT_MARKDOWN = 'off';
    expect((await callTool(ASKER, 'read_page', { url: '/about' }))?.text).toContain('switched off');
  });

  it('has no other tools', async () => {
    expect(await callTool(ASKER, 'delete_everything', {})).toBeNull();
  });
});
