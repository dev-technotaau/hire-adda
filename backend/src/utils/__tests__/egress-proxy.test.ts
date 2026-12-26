/**
 * The crawler's way out (26 Dec 2026): by its proxy or not at all. A real TLS
 * proxy and real sites on this machine stand in for Squid and the internet; no
 * name here can be looked up, so a page that arrives came through the proxy.
 */
import http from 'http';
import https from 'https';
import net, { type AddressInfo } from 'net';
import tls from 'tls';
import {
  PROXY_NAME,
  egressAgent,
  egressFetch,
  egressReady,
  egressState,
  noteProxyCheck,
  openTunnel,
  outsideAgent,
  outsideFetch,
  proxyHealth,
  resetEgressForTests,
  takeProxyTraffic,
} from '../egress-proxy';
import { testCertificate, type TestCertificate } from './test-certificate';

const LOGIN = 'hireadda:s3cret/word';
const PROXY_AUTH = `Basic ${Buffer.from(LOGIN).toString('base64')}`;

/** What the proxy does with a target: tunnel to a local port, or answer as Squid would */
type Way = number | { status: number; error?: string };
const ways = new Map<string, Way>();
const atProxy: Array<{ method: string; target: string; auth?: string; host?: string }> = [];
const atSite: Array<{ path: string; headers: http.IncomingHttpHeaders }> = [];

let proxyCert: TestCertificate;
let siteCert: TestCertificate;
let proxy: https.Server;
let site: https.Server;
const trusted = tls.getCACertificates('default');
const environment = { ...process.env };

/** Every connection to the two servers, tunnels too: all closed at the end */
const sockets = new Set<net.Socket>();
const hangUp = () => sockets.forEach((socket) => socket.destroy());

const listen = (server: net.Server) => {
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  );
};
const portOf = (server: net.Server) => (server.address() as AddressInfo).port;

/** The proxy set for this process, `over` replacing parts of its setting */
function useProxy(over: { login?: string; port?: number; cert?: string } = {}) {
  const [user, password] = (over.login ?? LOGIN).split(':');
  process.env.INGEST_EGRESS_PROXY_URL = `https://${user}:${encodeURIComponent(password!)}@127.0.0.1:${over.port ?? portOf(proxy)}`;
  process.env.INGEST_EGRESS_PROXY_CERT = Buffer.from(over.cert ?? proxyCert.cert).toString(
    'base64'
  );
}

/** Why a request failed */
const failure = async (request: Promise<unknown>) => {
  const err = (await request.then(
    () => null,
    (e: unknown) => e
  )) as (Error & { cause?: Error & { code?: string } }) | null;
  const { name, code, message } = err?.cause ?? (err as Error & { code?: string });
  return { name, code, message };
};

beforeAll(async () => {
  proxyCert = testCertificate(PROXY_NAME);
  siteCert = testCertificate('site.test');
  proxy = https.createServer({
    cert: proxyCert.cert,
    key: proxyCert.key,
    minVersion: 'TLSv1.3',
  });
  proxy.on('connect', (req: http.IncomingMessage, client: net.Socket) => {
    client.on('error', () => undefined);
    const auth = req.headers['proxy-authorization'];
    atProxy.push({ method: 'CONNECT', target: req.url!, auth, host: req.headers.host });
    if (auth !== PROXY_AUTH) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const way = ways.get(req.url!) ?? { status: 503, error: 'ERR_DNS_FAIL 0' };
    if (typeof way !== 'number') {
      const why = way.error ? `X-Squid-Error: ${way.error}\r\n` : '';
      client.end(`HTTP/1.1 ${way.status} Refused\r\n${why}Content-Length: 0\r\n\r\n`);
      return;
    }
    const up = net.connect(way, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection established\r\n\r\n');
      up.pipe(client);
      client.pipe(up);
    });
    up.on('error', () => client.destroy());
    client.on('close', () => up.destroy());
  });
  proxy.on('request', (req, res) => {
    const auth = req.headers['proxy-authorization'];
    atProxy.push({ method: req.method!, target: req.url!, auth, host: req.headers.host });
    if (auth !== PROXY_AUTH) {
      res.writeHead(407).end();
      return;
    }
    const way = ways.get(req.url!);
    if (way && typeof way !== 'number') {
      res.writeHead(way.status, way.error ? { 'X-Squid-Error': way.error } : {}).end('Squid says');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('a plain page');
  });
  site = https.createServer({ cert: siteCert.cert, key: siteCert.key }, (req, res) => {
    atSite.push({ path: req.url!, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<h1>${req.url}</h1>`);
  });
  await Promise.all([listen(proxy), listen(site)]);
});

afterAll(async () => {
  resetEgressForTests();
  hangUp();
  await Promise.all([proxy, site].map((s) => new Promise((resolve) => s.close(resolve))));
});

beforeEach(() => {
  process.env = { ...environment, NODE_ENV: 'production' };
  resetEgressForTests();
  ways.clear();
  ways.set('site.test:443', portOf(site));
  atProxy.length = 0;
  atSite.length = 0;
  tls.setDefaultCACertificates([...trusted, siteCert.cert]);
});

afterEach(() => {
  process.env = { ...environment };
  tls.setDefaultCACertificates(trusted);
});

describe('without a usable proxy nothing leaves', () => {
  let direct: jest.SpyInstance;
  beforeEach(() => {
    direct = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('straight out'));
  });
  afterEach(() => direct.mockRestore());

  it('in production, when none is set', async () => {
    expect(egressState()).toMatchObject({ mode: 'closed' });
    expect(egressReady()).toMatchObject({
      ok: false,
      reason: expect.stringContaining("isn't set"),
    });
    expect(await failure(egressFetch('https://site.test/'))).toMatchObject({ code: 'EPROXYDOWN' });
    expect(await failure(openTunnel('site.test'))).toMatchObject({ code: 'EPROXYDOWN' });
    expect(direct).not.toHaveBeenCalled();
  });

  it.each([
    ['not an address', 'nonsense', undefined],
    ['plain http, where anyone could read the password', 'http://a:b@127.0.0.1:3129', undefined],
    ['no password', 'https://127.0.0.1:3129', undefined],
    ['no certificate', 'https://a:b@127.0.0.1:3129', 'bm90IGEgY2VydGlmaWNhdGU='],
  ])('anywhere, when the setting is %s', async (_what, url, cert) => {
    for (const where of ['production', 'development']) {
      process.env.NODE_ENV = where;
      process.env.INGEST_EGRESS_PROXY_URL = url;
      process.env.INGEST_EGRESS_PROXY_CERT = cert ?? Buffer.from(proxyCert.cert).toString('base64');
      expect(egressState()).toMatchObject({ mode: 'closed' });
      expect(await failure(egressFetch('http://site.test/'))).toMatchObject({ code: 'EPROXYDOWN' });
    }
    expect(direct).not.toHaveBeenCalled();
  });

  it('only a development machine with no proxy set asks directly', async () => {
    process.env.NODE_ENV = 'development';
    expect(egressState()).toEqual({ mode: 'direct' });
    expect(egressReady()).toEqual({ ok: true });
    expect(await (await egressFetch('https://site.test/')).text()).toBe('straight out');
    expect(direct).toHaveBeenCalledTimes(1);
  });
});

describe('through the proxy', () => {
  beforeEach(() => useProxy());

  it('reads an https page inside a tunnel: our password for the proxy only, one tunnel a site', async () => {
    const res = await egressFetch('https://site.test/careers?page=2', {
      headers: { 'User-Agent': 'HireAddaBot/1.0' },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<h1>/careers?page=2</h1>');
    // Its next request comes a second later (http/pacing.ts); the connection is free by then
    await new Promise((resolve) => setTimeout(resolve, 50));
    await (await egressFetch('https://site.test/jobs')).text();
    expect(atProxy).toEqual([
      { method: 'CONNECT', target: 'site.test:443', auth: PROXY_AUTH, host: 'site.test:443' },
    ]);
    expect(atSite.map((s) => s.path)).toEqual(['/careers?page=2', '/jobs']);
    expect(atSite[0]!.headers['user-agent']).toBe('HireAddaBot/1.0');
    for (const { headers } of atSite) expect(headers).not.toHaveProperty('proxy-authorization');
  });

  it("asks the proxy itself for an http page, under the site's name", async () => {
    const res = await egressFetch('http://plain.test/feed.xml?a=1');
    expect(await res.text()).toBe('a plain page');
    expect(atProxy).toEqual([
      {
        method: 'GET',
        target: 'http://plain.test/feed.xml?a=1',
        auth: PROXY_AUTH,
        host: 'plain.test',
      },
    ]);
  });

  it("carries a library's own https requests (R2, Cloudinary, link previews)", async () => {
    const body = await new Promise<string>((resolve, reject) => {
      const req = https.request(
        { hostname: 'site.test', path: '/object', agent: egressAgent() },
        (res) => {
          let text = '';
          res.on('data', (chunk) => (text += String(chunk)));
          res.on('end', () => resolve(text));
        }
      );
      req.on('error', reject);
      req.end();
    });
    expect(body).toBe('<h1>/object</h1>');
    expect(atProxy[0]).toMatchObject({ method: 'CONNECT', target: 'site.test:443' });
  });

  it("counts the traffic, and knows when the proxy's certificate runs out", async () => {
    takeProxyTraffic();
    await (await egressFetch('https://site.test/')).text();
    await (await egressFetch('http://plain.test/')).text();
    expect(proxyHealth().certExpiresAt).toBe(proxyCert.expiresAt.getTime());
    // A connection's bytes are known when it ends
    hangUp();
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const seen = takeProxyTraffic();
      if (seen.read === 0) continue;
      expect(seen.written).toBeGreaterThan(0);
      expect(takeProxyTraffic()).toEqual({ read: 0, written: 0 });
      return;
    }
    throw new Error('no traffic was counted');
  });
});

describe('what the proxy says of a site is told as a direct request would', () => {
  beforeEach(() => useProxy());

  it.each([
    ['a name that does not exist', { status: 503, error: 'ERR_DNS_FAIL 0' }, 'ENOTFOUND'],
    ['a refused connection', { status: 503, error: 'ERR_CONNECT_FAIL 111' }, 'ECONNREFUSED'],
    ['no answer', { status: 503, error: 'ERR_CONNECT_FAIL 110' }, 'ETIMEDOUT'],
    ['no way there', { status: 503, error: 'ERR_CONNECT_FAIL 113' }, 'EHOSTUNREACH'],
    ['a time-out', { status: 504 }, 'ETIMEDOUT'],
    [
      'an address it never connects to',
      { status: 403, error: 'ERR_ACCESS_DENIED 0' },
      'EPROXYREFUSED',
    ],
    ['anything else', { status: 500 }, 'EPROXYANSWER'],
  ])('%s', async (_what, answer, code) => {
    ways.set('other.test:443', answer);
    expect(await failure(egressFetch('https://other.test/'))).toMatchObject({ code });
    ways.set('http://other.test/', { error: 'ERR_UNKNOWN 0', ...answer });
    expect(await failure(egressFetch('http://other.test/'))).toMatchObject({ code });
    // The proxy itself is fine: the site's trouble never holds other work back
    expect(egressReady()).toEqual({ ok: true });
  });

  it("a site's own certificate trouble stays the site's", async () => {
    tls.setDefaultCACertificates(trusted);
    expect(await failure(egressFetch('https://site.test/'))).toMatchObject({
      code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
    });
    ways.set('wrong-name.test:443', portOf(site));
    tls.setDefaultCACertificates([...trusted, siteCert.cert]);
    expect(await failure(egressFetch('https://wrong-name.test/'))).toMatchObject({
      code: 'ERR_TLS_CERT_ALTNAME_INVALID',
    });
    expect(egressReady()).toEqual({ ok: true });
  });
});

describe("the proxy's own trouble is told apart, and never got round", () => {
  /** A port nothing listens on */
  const closedPort = async () => {
    const server = net.createServer();
    const port = await listen(server);
    await new Promise((resolve) => server.close(resolve));
    return port;
  };

  it.each(['https://site.test/', 'http://plain.test/'])('a wrong password (%s)', async (url) => {
    useProxy({ login: 'hireadda:wrong' });
    expect(await failure(egressFetch(url))).toMatchObject({
      code: 'EPROXYDOWN',
      message: expect.stringContaining('user name or password'),
    });
    expect(atSite).toEqual([]);
  });

  it.each(['https://site.test/', 'http://plain.test/'])(
    "a server that isn't ours never gets the password (%s)",
    async (url) => {
      // Someone else's certificate for the same name
      useProxy({ cert: testCertificate(PROXY_NAME).cert });
      expect(await failure(egressFetch(url))).toMatchObject({ code: 'EPROXYDOWN' });
      expect(atProxy).toEqual([]);
    }
  );

  it('after three failures nothing new starts, until it is back or a while has passed', async () => {
    useProxy({ port: await closedPort() });
    for (const url of ['https://site.test/', 'http://plain.test/', 'https://site.test/']) {
      expect(egressReady()).toEqual({ ok: true });
      expect(await failure(egressFetch(url))).toMatchObject({ code: 'EPROXYDOWN' });
    }
    expect(egressReady()).toMatchObject({
      ok: false,
      reason: expect.stringContaining('ECONNREFUSED'),
    });

    useProxy();
    await (await egressFetch('https://site.test/')).text();
    expect(egressReady()).toEqual({ ok: true });

    // An API pod tries it only when someone asks for something: it mustn't stay "down" for good
    for (let i = 0; i < 3; i++) noteProxyCheck('no answer');
    expect(egressReady()).toMatchObject({ ok: false });
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 4 * 60_000);
    expect(egressReady()).toEqual({ ok: true });
    clock.mockRestore();
  });

  it("the minute's check holds work back too, and lets it go once it goes through", () => {
    useProxy();
    for (let i = 0; i < 3; i++) noteProxyCheck('fetch failed');
    expect(egressReady()).toMatchObject({ ok: false });
    noteProxyCheck(null);
    expect(egressReady()).toEqual({ ok: true });
  });
});

describe('other services go by the proxy only in the ingest worker', () => {
  it('and straight out everywhere else', async () => {
    useProxy();
    const direct = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('straight out'));
    expect(outsideAgent()).toBeUndefined();
    expect(await (await outsideFetch('https://site.test/a')).text()).toBe('straight out');
    expect(atProxy).toEqual([]);

    process.env.EGRESS_THROUGH_PROXY = 'true';
    expect(outsideAgent()).toBe(egressAgent());
    expect(await (await outsideFetch('https://site.test/b')).text()).toBe('<h1>/b</h1>');
    expect(direct).toHaveBeenCalledTimes(1);
    direct.mockRestore();
  });
});
