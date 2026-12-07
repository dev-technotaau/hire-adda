/** @jest-environment node */
import { NextRequest, NextResponse } from 'next/server';

const mockAnswer = jest.fn();
const mockIsFill = jest.fn();
jest.mock('@/lib/page-cache', () => ({
  answerFromPageCache: (...args: unknown[]) => mockAnswer(...args),
  isPageCacheFill: (...args: unknown[]) => mockIsFill(...args),
  PLACEHOLDER_NONCE: 'aGEtcGFnZS1jYWNoZS0wMDAwLW5vbmNlLXBsYWNlaG9sZGVy',
}));

import { proxy } from '@/proxy';

const PLACEHOLDER = 'aGEtcGFnZS1jYWNoZS0wMDAwLW5vbmNlLXBsYWNlaG9sZGVy';
const token = (role: string) =>
  `x.${Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.y`;
const req = (path: string, init: { cookie?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://hireadda.in${path}`, {
    headers: { ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.headers ?? {}) },
  });

beforeEach(() => {
  mockAnswer.mockReset().mockResolvedValue(null);
  mockIsFill.mockReset().mockReturnValue(false);
});

describe('proxy and the page cache', () => {
  it("answers the cache's own fill with the placeholder nonce, before anything else", async () => {
    mockIsFill.mockReturnValue(true);
    const res = await proxy(req('/jobs'));
    expect(res.headers.get('x-nonce')).toBe(PLACEHOLDER);
    expect(res.headers.get('content-security-policy')).toContain(`'nonce-${PLACEHOLDER}'`);
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it('sends a signed-in visitor on the home page to their dashboard first', async () => {
    const res = await proxy(req('/', { cookie: `ha_access_token=${token('CANDIDATE')}` }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://hireadda.in/candidate');
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it('lets the cache answer guests on public pages', async () => {
    const cached = new NextResponse('cached', { headers: { 'x-page-cache': 'HIT' } });
    mockAnswer.mockResolvedValue(cached);
    for (const path of ['/', '/about', '/jobs/sales-jobs', '/companies/acme']) {
      expect(await proxy(req(path))).toBe(cached);
    }
    expect(mockAnswer).toHaveBeenCalledTimes(4);
    const [, ctx] = mockAnswer.mock.calls[0];
    expect(ctx.framable).toBe(false);
    // The cache gets the same header builder as fresh renders.
    const headers = ctx.securityHeaders(PLACEHOLDER, false);
    expect(headers['Content-Security-Policy']).toContain(`'nonce-${PLACEHOLDER}'`);
    expect(headers['x-nonce']).toBe(PLACEHOLDER);
  });

  it('renders normally, with a fresh nonce, when the cache does not answer', async () => {
    const res = await proxy(req('/jobs'));
    const nonce = res.headers.get('x-nonce');
    expect(nonce).toHaveLength(48);
    expect(nonce).not.toBe(PLACEHOLDER);
    expect(res.headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`);
  });

  it('passes the heatmap preview on as framable', async () => {
    await proxy(req('/jobs?ha_heatmap=1'));
    expect(mockAnswer.mock.calls[0][1].framable).toBe(true);
  });

  it('never consults the cache for dashboards, sign-in pages, the API or server actions', async () => {
    expect((await proxy(req('/candidate/profile'))).status).toBe(307);
    await proxy(req('/auth/login'));
    await proxy(req('/api/proxy/v1/jobs'));
    expect((await proxy(req('/jobs', { headers: { 'next-action': 'x' } }))).status).toBe(404);
    expect(mockAnswer).not.toHaveBeenCalled();
  });
});
