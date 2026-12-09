/** @jest-environment node */
/**
 * The /.well-known files made by code (lib/well-known.ts and its answer,
 * lib/well-known-response.ts, 9 Dec 2026): security.txt renewing itself,
 * tdmrep.json, passkey-endpoints and ai-catalog.json.
 */
import { NextRequest } from 'next/server';
import { AI_TRAINING_ALLOWED } from '@/lib/agent/site';
import { PRIVATE_DISALLOW_PATHS } from '@/lib/crawl-policy';
import {
  aiCatalog,
  passkeyEndpoints,
  SECURITY_TXT_DAYS,
  securityTxt,
  securityTxtExpires,
  tdmRep,
} from '@/lib/well-known';
import { WELL_KNOWN_PATHS, wellKnownResponse } from '@/lib/well-known-response';

const ORIGIN = 'https://hireadda.in';

beforeAll(() => {
  process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
});

describe('security.txt (RFC 9116)', () => {
  const now = new Date('2026-12-09T15:42:10Z');
  const text = securityTxt(ORIGIN, now);
  const fields = (name: string) =>
    text
      .split('\n')
      .filter((line) => line.startsWith(`${name}: `))
      .map((line) => line.slice(name.length + 2));

  it('expires under a year ahead, from the start of the day, so it renews itself', () => {
    expect(fields('Expires')).toEqual(['2027-06-07T00:00:00.000Z']);
    expect(securityTxtExpires(now)).toBe('2027-06-07T00:00:00.000Z');
    const days = (Date.parse(securityTxtExpires(now)) - now.getTime()) / 86_400_000;
    expect(days).toBeLessThan(365);
    expect(days).toBeGreaterThan(SECURITY_TXT_DAYS - 1);
    // The same all day: a stable ETag
    expect(securityTxt(ORIGIN, new Date('2026-12-09T23:59:59Z'))).toBe(text);
  });

  it('keeps every field the hand-kept file had', () => {
    expect(fields('Contact')).toEqual(['mailto:security@hireadda.in', 'mailto:admin@hireadda.in']);
    expect(fields('Policy')).toEqual([`${ORIGIN}/security#disclosure`]);
    expect(fields('Acknowledgments')).toEqual([`${ORIGIN}/security#acknowledgements`]);
    expect(fields('Preferred-Languages')).toEqual(['en, hi']);
    expect(fields('Hiring')).toEqual([`${ORIGIN}/jobs`]);
  });

  it('names every host whose address leads to it as canonical', () => {
    expect(fields('Canonical')).toEqual([
      'https://hireadda.in/.well-known/security.txt',
      'https://www.hireadda.in/.well-known/security.txt',
      'https://api.hireadda.in/.well-known/security.txt',
    ]);
    // A copy elsewhere names only itself
    const staging = securityTxt('https://staging.hireadda.in', now);
    expect(staging).toContain('Canonical: https://staging.hireadda.in/.well-known/security.txt');
    expect(staging).not.toContain('api.hireadda.in');
  });

  it('has each field once where the RFC allows only one', () => {
    for (const name of ['Expires', 'Preferred-Languages', 'Policy']) {
      expect(fields(name)).toHaveLength(1);
    }
  });
});

describe('tdmrep.json (W3C TDMRep)', () => {
  it('reserves the private areas first, then says the rest follows the training switch', () => {
    const rules = tdmRep(true);
    expect(rules.slice(0, -1)).toEqual(
      PRIVATE_DISALLOW_PATHS.map((location) => ({ location, 'tdm-reservation': 1 })),
    );
    expect(rules.at(-1)).toEqual({ location: '/', 'tdm-reservation': AI_TRAINING_ALLOWED ? 0 : 1 });
  });

  it('reserves everything off the live site', () => {
    expect(tdmRep(false)).toEqual([{ location: '/', 'tdm-reservation': 1 }]);
  });
});

describe('passkey-endpoints and ai-catalog.json', () => {
  it('sends password managers to the signed-in role’s own passkeys', () => {
    expect(passkeyEndpoints(ORIGIN)).toEqual({
      enroll: `${ORIGIN}/settings/security`,
      manage: `${ORIGIN}/settings/security`,
    });
  });

  it('lists our MCP server’s card', () => {
    expect(aiCatalog(ORIGIN)).toEqual({
      specVersion: '1.0',
      entries: [
        {
          identifier: 'urn:air:hireadda.in:mcp:hire-adda',
          type: 'application/mcp-server-card+json',
          url: `${ORIGIN}/mcp/server-card`,
        },
      ],
    });
  });
});

describe('wellKnownResponse', () => {
  const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    new NextRequest(`${ORIGIN}${path}`, {
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
    });

  it.each([
    ['/.well-known/security.txt', 'text/plain; charset=utf-8'],
    ['/.well-known/tdmrep.json', 'application/json'],
    ['/.well-known/passkey-endpoints', 'application/json'],
    ['/.well-known/ai-catalog.json', 'application/ai-catalog+json'],
  ])('answers %s itself: 200, never a redirect, readable by anyone', async (path, type) => {
    const res = wellKnownResponse(req(path));
    expect(res?.status).toBe(200);
    expect(res?.headers.get('content-type')).toBe(type);
    expect(res?.headers.get('access-control-allow-origin')).toBe('*');
    expect(res?.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res?.headers.get('etag')).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    expect((await res?.text())?.length).toBeGreaterThan(10);
  });

  it('answers 304 for a copy still current, HEAD without a body, and 405 to writes', async () => {
    const first = wellKnownResponse(req('/.well-known/tdmrep.json'));
    const etag = first?.headers.get('etag') as string;
    expect(
      wellKnownResponse(req('/.well-known/tdmrep.json', { headers: { 'if-none-match': etag } }))
        ?.status,
    ).toBe(304);
    const head = wellKnownResponse(req('/.well-known/tdmrep.json', { method: 'HEAD' }));
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe('');
    const post = wellKnownResponse(req('/.well-known/tdmrep.json', { method: 'POST' }));
    expect(post?.status).toBe(405);
    expect(post?.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
    expect(wellKnownResponse(req('/.well-known/tdmrep.json', { method: 'OPTIONS' }))?.status).toBe(
      204,
    );
  });

  it('leaves every other address alone', () => {
    for (const path of [
      '/.well-known/gpc.json',
      '/.well-known/search',
      '/security.txt',
      '/about',
    ]) {
      expect(wellKnownResponse(req(path))).toBeNull();
    }
  });

  it('lists the same paths the proxy’s matcher names', async () => {
    const { config } = await import('@/proxy');
    for (const path of WELL_KNOWN_PATHS) expect(config.matcher).toContain(path);
  });
});
