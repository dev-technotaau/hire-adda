/**
 * Tests for the BFF proxy (src/app/api/proxy/[...path]/route.ts).
 *
 * Every request the site makes passes through this one handler, so its
 * failures are never small. The cases below (ported from the WhatsApp Cloud
 * Module's test, for Hire Adda's cookie-session proxy):
 *
 *  - `.` and `..` segments, and any path that resolves outside its backend root
 *    (`%2e%2e` included), are refused before the backend is called: segments
 *    are joined verbatim, so they could walk out of the intended root. A
 *    segment that only CONTAINS two dots (a moderation keyword) is forwarded.
 *  - Range is forwarded on the way in and accept-ranges/content-range on the
 *    way out, so the backend's 206 partials reach the browser: without them
 *    every scrubber drag on a WhatsApp video re-downloaded the whole file, and
 *    Safari — which probes with `Range: bytes=0-1` — refused to play it.
 *  - A download keeps its own file name (content-disposition).
 *  - A 204 passes through with no body (the Response constructor throws on any
 *    body there, which turned every successful 204 into a 500).
 *
 * `next/server` is stubbed with a response recorder so the assertions are about
 * status and headers, not about Next's runtime.
 */

const CONFIG = {
  BACKEND_URL: 'http://backend:5000/api/v1',
  BFF_SECRET: 'bff-secret',
  COOKIE_NAMES: {
    ACCESS_TOKEN: 'ha_access_token',
    REFRESH_TOKEN: 'ha_refresh_token',
    AUTH_SESSION: 'ha_auth_session',
    REMEMBER_ME: 'ha_remember_me',
  },
  accessTokenCookieOptions: () => ({}),
  refreshTokenCookieOptions: () => ({}),
  sessionCookieOptions: () => ({}),
};
jest.mock('../auth/_lib/config', () => CONFIG);
jest.mock('../auth/_lib/refresh', () => ({
  attemptServerRefresh: jest.fn().mockResolvedValue(null),
}));
jest.mock('../auth/_lib/tracking-header', () => ({
  TRACKING_HEADER: 'x-ha-trk',
  trackingHeaderValue: () => null,
}));
jest.mock('../auth/_lib/visitor-ip', () => ({ visitorIpOf: () => null }));

let cookieJar: Record<string, string> = {};
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name in cookieJar ? { name, value: cookieJar[name] } : undefined),
  }),
}));

/**
 * Case-insensitive stand-in for `Headers`.
 *
 * jsdom's implementation enforces the browser's forbidden-header list, so
 * `set('range', …)` is silently discarded — under it a proxy that forwards Range
 * correctly is indistinguishable from one that drops it. The route runs on the
 * server, where undici applies no such filter, so the tests use a container that
 * simply stores what it is handed.
 */
class TestHeaders {
  private readonly entriesByName = new Map<string, string>();

  constructor(init?: Record<string, string> | TestHeaders) {
    if (!init) return;
    const pairs = init instanceof TestHeaders ? [...init.entries()] : Object.entries(init);
    for (const [name, value] of pairs) this.set(name, value);
  }

  get(name: string): string | null {
    return this.entriesByName.get(name.toLowerCase()) ?? null;
  }

  set(name: string, value: string): void {
    this.entriesByName.set(name.toLowerCase(), String(value));
  }

  has(name: string): boolean {
    return this.entriesByName.has(name.toLowerCase());
  }

  entries(): IterableIterator<[string, string]> {
    return this.entriesByName.entries();
  }
}
global.Headers = TestHeaders as unknown as typeof Headers;

interface ResponseInitLike {
  status?: number;
  headers?: Record<string, string> | Headers;
}

/** Records what the route decided, in place of a real Web Response. */
class MockNextResponse {
  readonly status: number;
  readonly headers: TestHeaders;
  readonly body: unknown;

  constructor(body: unknown, init: ResponseInitLike = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.headers = new TestHeaders(
      init.headers as Record<string, string> | TestHeaders | undefined,
    );
  }

  static json(data: unknown, init: ResponseInitLike = {}) {
    const res = new MockNextResponse(data, init);
    res.headers.set('content-type', 'application/json');
    return res;
  }
}
jest.mock('next/server', () => ({ NextResponse: MockNextResponse }));

type ProxyHandler = (
  request: unknown,
  context: { params: Promise<{ path: string[] }> },
) => Promise<MockNextResponse>;

let route: { GET: ProxyHandler; POST: ProxyHandler; DELETE: ProxyHandler };

/** Loaded lazily so the mock factories above are initialised before they run. */
beforeAll(async () => {
  route = (await import('./[...path]/route')) as unknown as typeof route;
});

interface RequestOptions {
  method?: string;
  search?: string;
  headers?: Record<string, string>;
}

function makeRequest({ method = 'GET', search = '', headers = {} }: RequestOptions = {}) {
  return {
    method,
    headers: new Headers(headers),
    nextUrl: { searchParams: new URLSearchParams(search) },
    arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(8)),
  };
}

interface UpstreamOptions {
  status?: number;
  headers?: Record<string, string>;
}

/** What the backend answers with, as undici would present it. */
function upstream({ status = 200, headers = {} }: UpstreamOptions = {}) {
  return {
    status,
    headers: new Headers(headers),
    arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(4)),
  };
}

const fetchMock = jest.fn();

/** The RequestInit the route handed to fetch. */
const fetchInit = () => fetchMock.mock.calls[0][1] as RequestInit & { headers: TestHeaders };

const call = (
  handler: ProxyHandler,
  path: string[],
  options?: RequestOptions,
): Promise<MockNextResponse> =>
  handler(makeRequest(options), { params: Promise.resolve({ path }) });

beforeEach(() => {
  jest.clearAllMocks();
  cookieJar = { ha_access_token: 'access-token' };
  fetchMock.mockResolvedValue(upstream());
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('path traversal', () => {
  it.each([
    [['..', 'admin']],
    [['super-admin', '..', 'auth']],
    [['.']],
    // Percent-encoded dots: the URL parser treats %2e%2e as `..`
    [['%2e%2e', 'metrics']],
    [['health', '%2E%2E', 'metrics']],
  ])('rejects %j before reaching the backend', async (path) => {
    const res = await call(route.GET, path);

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards a segment that only contains two dots', async () => {
    // A moderation keyword is part of the path when it is deleted
    await call(route.DELETE, ['admin', 'moderation', 'keywords', 'wait..what'], {
      method: 'DELETE',
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://backend:5000/api/v1/admin/moderation/keywords/wait..what',
    );
  });
});

describe('forwarding', () => {
  it('builds the backend URL from the path and query string', async () => {
    await call(route.GET, ['super-admin', 'whatsapp', 'conversations'], { search: 'page=2' });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://backend:5000/api/v1/super-admin/whatsapp/conversations?page=2',
    );
  });

  it('routes health probes to the backend root, not under /api/v1', async () => {
    await call(route.GET, ['health', 'ready']);

    expect(fetchMock.mock.calls[0][0]).toBe('http://backend:5000/health/ready');
  });

  it('attaches the access token and the BFF secret', async () => {
    await call(route.GET, ['auth', 'me']);

    expect(fetchInit().headers.get('authorization')).toBe('Bearer access-token');
    expect(fetchInit().headers.get('x-bff-secret')).toBe('bff-secret');
  });

  it('carries the Idempotency-Key a WhatsApp media send requires', async () => {
    await call(route.POST, ['super-admin', 'whatsapp', 'conversations', 'c1', 'media'], {
      method: 'POST',
      headers: { 'idempotency-key': 'key-1' },
    });

    expect(fetchInit().headers.get('idempotency-key')).toBe('key-1');
  });

  it('forwards Range so <video>/<audio> can seek', async () => {
    await call(route.GET, ['super-admin', 'whatsapp', 'media', 'm1'], {
      headers: { range: 'bytes=0-1' },
    });

    expect(fetchInit().headers.get('range')).toBe('bytes=0-1');
  });

  it('sets no Range when the browser asked for none', async () => {
    await call(route.GET, ['super-admin', 'whatsapp', 'media', 'm1']);

    expect(fetchInit().headers.has('range')).toBe(false);
  });

  it('sends a body for writes and none for reads', async () => {
    await call(route.POST, ['x'], { method: 'POST' });
    expect(fetchInit().body).toBeInstanceOf(ArrayBuffer);

    fetchMock.mockClear();
    await call(route.GET, ['x']);
    expect(fetchInit().body).toBeUndefined();
  });
});

describe('response headers', () => {
  it('keeps a 206 partial recognisable as a slice of a larger file', async () => {
    fetchMock.mockResolvedValue(
      upstream({
        status: 206,
        headers: {
          'content-type': 'video/mp4',
          'accept-ranges': 'bytes',
          'content-range': 'bytes 0-1/1048576',
        },
      }),
    );

    const res = await call(route.GET, ['super-admin', 'whatsapp', 'media', 'm1'], {
      headers: { range: 'bytes=0-1' },
    });

    expect(res.status).toBe(206);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-range')).toBe('bytes 0-1/1048576');
  });

  it("keeps a download's own file name", async () => {
    fetchMock.mockResolvedValue(
      upstream({
        headers: {
          'content-type': 'text/csv',
          'content-disposition': 'attachment; filename="wa-contacts.csv"',
        },
      }),
    );

    const res = await call(route.GET, ['super-admin', 'whatsapp', 'contacts', 'export']);

    expect(res.headers.get('content-disposition')).toBe('attachment; filename="wa-contacts.csv"');
  });

  it('forwards only the headers the browser needs', async () => {
    fetchMock.mockResolvedValue(
      upstream({
        headers: {
          'content-type': 'application/json',
          'x-request-id': 'req-1',
          'set-cookie': 'leak=1',
          server: 'express',
        },
      }),
    );

    const res = await call(route.GET, ['x']);

    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('x-request-id')).toBe('req-1');
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(res.headers.has('server')).toBe(false);
  });

  it('keeps a file’s own policy (a private file sent from this origin)', async () => {
    fetchMock.mockResolvedValue(
      upstream({
        headers: {
          'content-type': 'image/svg+xml',
          'content-disposition': 'attachment; filename="logo.svg"',
          'content-security-policy': "default-src 'none'; sandbox",
          'x-content-type-options': 'nosniff',
        },
      }),
    );

    const res = await call(route.GET, ['x']);

    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  });

  it('streams a file through rather than holding it whole', async () => {
    // Stands in for the body stream (jsdom has no ReadableStream); passed on as it is
    const stream = { locked: false };
    const answer = {
      ...upstream({
        headers: {
          'content-type': 'application/zip',
          'content-disposition': 'attachment; filename="resumes.zip"',
        },
      }),
      body: stream,
    };
    fetchMock.mockResolvedValue(answer);

    const res = await call(route.GET, ['x']);

    expect(res.body).toBe(stream);
    expect(answer.arrayBuffer).not.toHaveBeenCalled();
  });

  it('gives an answer that is not a file a policy that lets nothing load, not the API’s', async () => {
    fetchMock.mockResolvedValue(
      upstream({
        headers: {
          'content-type': 'application/json',
          'content-security-policy': "default-src 'self'",
        },
      }),
    );

    const res = await call(route.GET, ['x']);

    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });

  it('passes a 204 through with no body', async () => {
    fetchMock.mockResolvedValue(upstream({ status: 204 }));

    const res = await call(route.DELETE, ['x'], { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
  });
});
