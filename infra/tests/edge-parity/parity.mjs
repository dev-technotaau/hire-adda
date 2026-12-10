#!/usr/bin/env node
/**
 * Edge parity suite: what the front door does, checked from outside.
 *
 * Every check maps to an item in docs/ingress-replacement/PLAN.md §2.3 (E1–E38)
 * or a gap from §2.4 (G1–G10). The same suite ran against ingress-nginx ("baseline",
 * until its removal on 7 Dec 2026) and runs against Envoy Gateway ("gateway"); the phase only
 * changes the few expectations the owner decided to change (D3, D5).
 *
 * Modes:
 *   --mode public  Use public DNS, as visitors do (Cloudflare for proxied hosts).
 *   --mode origin  Connect to --origin <ip> on --https-port/--http-port, with the
 *                  real host name as SNI and Host (like curl --resolve). Through
 *                  an SSH tunnel this reaches the new front door before any
 *                  traffic does: --origin 127.0.0.1 --https-port 10443.
 *
 * Safe for production: GET/HEAD/POST to paths that don't exist (404), one real
 * read-only search, bodies of at most 1 KB, and header-only Content-Length
 * probes for the size limits. In the gateway phase the size checks upload one
 * byte over each limit instead (about 58 MB in all; Envoy refuses them before
 * any app sees them), so run that phase through the SSH tunnel, not a slow
 * link. Rate-limit checks send bursts, so they only run with --include-limits
 * (use them against the new front door, never during busy hours).
 *
 * Usage:
 *   node parity.mjs --mode origin --origin 145.223.19.154 --phase baseline
 *   node parity.mjs --mode origin --origin 127.0.0.1 --https-port 10443 --http-port 10080 --phase gateway
 *   node parity.mjs --mode public --phase gateway --json out.json
 */
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { writeFileSync } from 'node:fs';

// ── Options ────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const flag = (name) => argv.includes(`--${name}`);

const MODE = opt('mode', 'origin');
const ORIGIN = opt('origin', '145.223.19.154');
const HTTPS_PORT = Number(opt('https-port', '443'));
const HTTP_PORT = Number(opt('http-port', '80'));
const PHASE = opt('phase', 'baseline');
const ONLY = (opt('only', '') || '').split(',').filter(Boolean);
const JSON_OUT = opt('json', '');
const INCLUDE_LIMITS = flag('include-limits');
const ECHO_HOST = opt('echo-host', 'edge-test.hireadda.in');

if (!['public', 'origin'].includes(MODE)) throw new Error('--mode must be public or origin');
if (!['baseline', 'gateway'].includes(PHASE)) throw new Error('--phase must be baseline or gateway');

const H = {
  web: 'hireadda.in',
  www: 'www.hireadda.in',
  mtasts: 'mta-sts.hireadda.in',
  api: 'api.hireadda.in',
  mail: 'mail.hireadda.in',
  grafana: 'grafana.hireadda.in',
  logs: 'logs.hireadda.in',
  argocd: 'argocd.hireadda.in',
  autoconfig: 'autoconfig.hireadda.in',
  autodiscover: 'autodiscover.hireadda.in',
};
/** Reached straight at the server even in public mode (DNS-only records). */
const DIRECT = new Set([H.mail, H.autoconfig, H.autodiscover]);
const XSS = 'x=%3Cscript%3Ealert(1)%3C%2Fscript%3E';
const PROBE = '/__edge_probe';

// ── HTTP helpers ───────────────────────────────────────────────────────────
function target(host, scheme) {
  const port = scheme === 'https' ? HTTPS_PORT : HTTP_PORT;
  if (MODE === 'origin') return { connectHost: ORIGIN, port };
  return { connectHost: host, port: scheme === 'https' ? 443 : 80 };
}

/** Streams `size` bytes in 1 MB chunks, waiting whenever the socket is full. */
async function writeBody(req, size) {
  const chunk = Buffer.alloc(1024 * 1024, 0x61);
  let left = size;
  while (left > 0 && !req.destroyed) {
    const n = Math.min(left, chunk.length);
    const ok = req.write(n === chunk.length ? chunk : chunk.subarray(0, n));
    left -= n;
    if (!ok) await new Promise((r) => req.once('drain', r));
  }
  if (!req.destroyed) req.end();
}

/**
 * One request. Never follows redirects. `declaredLength` sends a
 * Content-Length header without a body (size-limit probes: ingress-nginx
 * answers 413 before reading it). `bodySize` streams a real body of that many
 * bytes (Envoy reads a body up to the limit, holding it for the firewall, and
 * answers 413 once it goes over).
 */
function request({
  host,
  path = '/',
  method = 'GET',
  headers = {},
  scheme = 'https',
  body,
  declaredLength,
  bodySize,
  timeoutMs = 20000,
  agent,
}) {
  const { connectHost, port } = target(host, scheme);
  const lib = scheme === 'https' ? https : http;
  return new Promise((resolve) => {
    const started = Date.now();
    const reqHeaders = { Host: host, 'User-Agent': 'hireadda-edge-parity/1', ...headers };
    if (declaredLength !== undefined) reqHeaders['Content-Length'] = String(declaredLength);
    else if (bodySize !== undefined) reqHeaders['Content-Length'] = String(bodySize);
    else if (body !== undefined) reqHeaders['Content-Length'] = String(Buffer.byteLength(body));
    const req = lib.request(
      {
        host: connectHost,
        port,
        path,
        method,
        headers: reqHeaders,
        servername: scheme === 'https' ? host : undefined,
        rejectUnauthorized: true,
        agent: agent ?? false,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          if (size < 65536) chunks.push(c);
          size += c.length;
        });
        res.on('end', () =>
          resolve({
            ok: true,
            status: res.statusCode,
            headers: res.headers,
            rawHeaders: res.rawHeaders,
            body: Buffer.concat(chunks).toString('utf8'),
            ms: Date.now() - started,
          }),
        );
        res.on('error', (e) => resolve({ ok: false, error: e.code || e.message }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, error: e.code || e.message }));
    if (bodySize !== undefined) {
      writeBody(req, bodySize).catch(() => {});
    } else if (declaredLength !== undefined) {
      // A declared length and no body: send the headers now, then wait for
      // the front door's answer (ingress-nginx refuses before reading a body).
      req.flushHeaders();
    } else {
      if (body !== undefined) req.write(body);
      req.end();
    }
  });
}

/** Raw headers as [name, value] pairs, lower-cased names. */
function headerPairs(res) {
  const out = [];
  for (let i = 0; i < (res.rawHeaders || []).length; i += 2) {
    out.push([res.rawHeaders[i].toLowerCase(), res.rawHeaders[i + 1]]);
  }
  return out;
}
function headerValues(res, name) {
  return headerPairs(res)
    .filter(([n]) => n === name)
    .map(([, v]) => v);
}

/** A TLS handshake only. */
function tlsProbe({ host, servername = host, minVersion, maxVersion, ecdhCurve, rejectUnauthorized = true }) {
  const { connectHost, port } = target(host, 'https');
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: connectHost,
        port,
        servername,
        minVersion,
        maxVersion,
        ecdhCurve,
        rejectUnauthorized,
        ALPNProtocols: ['http/1.1'],
        timeout: 15000,
      },
      () => {
        const cert = socket.getPeerCertificate();
        resolve({
          ok: true,
          protocol: socket.getProtocol(),
          authorized: socket.authorized,
          san: cert?.subjectaltname || '',
          keyType: cert?.asn1Curve || cert?.nistCurve ? `ECDSA ${cert.nistCurve || cert.asn1Curve}` : cert?.bits ? `RSA ${cert.bits}` : 'unknown',
          validTo: cert?.valid_to || '',
        });
        socket.end();
      },
    );
    socket.on('timeout', () => socket.destroy(new Error('timeout')));
    socket.on('error', (e) => resolve({ ok: false, error: e.code || e.message }));
  });
}

/** WebSocket upgrade handshake (no frames sent). */
function upgrade({ host, path }) {
  const { connectHost, port } = target(host, 'https');
  return new Promise((resolve) => {
    const req = https.request({
      host: connectHost,
      port,
      path,
      servername: host,
      headers: {
        Host: host,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': Buffer.from('hireadda-parity!').toString('base64'),
        'User-Agent': 'hireadda-edge-parity/1',
      },
      agent: false,
      timeout: 15000,
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve({ ok: true, status: res.statusCode });
    });
    req.on('response', (res) => {
      res.resume();
      resolve({ ok: true, status: res.statusCode });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, error: e.code || e.message }));
    req.end();
  });
}

// ── Checks ─────────────────────────────────────────────────────────────────
const results = [];
const checks = [];
/**
 * `when`: which modes/phases a check applies to.
 * `expectFail`: the check documents a known gap in that phase (reported, not
 * counted as a failure).
 */
function check(id, title, fn, { modes = ['public', 'origin'], phases = ['baseline', 'gateway'], expectFailIn = [] } = {}) {
  checks.push({ id, title, fn, modes, phases, expectFailIn });
}
const pass = (detail = '') => ({ pass: true, detail });
const fail = (detail = '') => ({ pass: false, detail });
const describe = (r) => (r.ok ? `${r.status}` : `error ${r.error}`);

const PROXIED_TLS_HOSTS = [H.web, H.www, H.mtasts, H.api, H.grafana, H.logs, H.argocd];
const ALL_TLS_HOSTS = [...PROXIED_TLS_HOSTS, H.mail];

// E1 — certificates and TLS versions
for (const host of [...ALL_TLS_HOSTS, H.autoconfig, H.autodiscover]) {
  const isAuto = host === H.autoconfig || host === H.autodiscover;
  check(
    'E1',
    `TLS 1.3 with a valid certificate: ${host}`,
    async () => {
      const r = await tlsProbe({ host });
      if (!r.ok) return fail(r.error);
      return r.authorized && r.protocol === 'TLSv1.3'
        ? pass(`${r.protocol}, key ${r.keyType}, until ${r.validTo}`)
        : fail(`${r.protocol}, authorized=${r.authorized}`);
    },
    { expectFailIn: isAuto ? ['baseline'] : [] },
  );
}
for (const host of ALL_TLS_HOSTS) {
  check('E1', `TLS 1.2 still accepted: ${host}`, async () => {
    const r = await tlsProbe({ host, maxVersion: 'TLSv1.2' });
    return r.ok && r.protocol === 'TLSv1.2' ? pass() : fail(r.error || r.protocol);
  });
}

// E2 — post-quantum key exchange at the origin (Cloudflare → server leg)
for (const host of [H.web, H.api, H.mail]) {
  for (const curve of ['X25519MLKEM768', 'X25519', 'P-256']) {
    check(
      'E2',
      `Key exchange ${curve} offered: ${host}`,
      async () => {
        const r = await tlsProbe({ host, ecdhCurve: curve });
        return r.ok ? pass(r.protocol) : fail(r.error);
      },
      { modes: ['origin'] },
    );
  }
}

// E3 — unknown names get no site
check(
  'E3',
  'An unknown host name gets no site',
  async () => {
    const t = await tlsProbe({ host: H.web, servername: 'unknown-edge-check.hireadda.in', rejectUnauthorized: false });
    if (!t.ok) return pass(`handshake refused (${t.error})`);
    if (t.san.includes('unknown-edge-check')) return fail('a certificate claims the unknown name');
    const { connectHost, port } = target(H.web, 'https');
    const r = await new Promise((resolve) => {
      const req = https.request(
        {
          host: connectHost,
          port,
          path: '/',
          servername: 'unknown-edge-check.hireadda.in',
          headers: { Host: 'unknown-edge-check.hireadda.in' },
          rejectUnauthorized: false,
          agent: false,
          timeout: 15000,
        },
        (res) => {
          res.resume();
          resolve({ ok: true, status: res.statusCode });
        },
      );
      req.on('error', (e) => resolve({ ok: false, error: e.code }));
      req.end();
    });
    return !r.ok || r.status === 404 ? pass(`certificate not valid for the name; ${describe(r)}`) : fail(describe(r));
  },
  { modes: ['origin'] },
);

// E4 — HTTP to HTTPS at the origin
for (const host of [H.mail, H.web, H.api]) {
  check(
    'E4',
    `HTTP redirects with 308: ${host}`,
    async () => {
      const r = await request({ host, scheme: 'http', path: `${PROBE}/a?b=1` });
      const loc = r.headers?.location || '';
      return r.ok && r.status === 308 && loc === `https://${host}${PROBE}/a?b=1`
        ? pass(loc)
        : fail(`${describe(r)} location=${loc}`);
    },
    { modes: ['origin'] },
  );
}
check('E4', 'HTTP redirects (public): hireadda.in', async () => {
  const r = await request({ host: H.web, scheme: 'http', path: '/' });
  return r.ok && [301, 308].includes(r.status) && (r.headers.location || '').startsWith('https://hireadda.in/')
    ? pass(`${r.status} ${r.headers.location}`)
    : fail(describe(r));
}, { modes: ['public'] });

// E5 — HSTS from the origin: 1 year, subdomains and preload (hireadda.in is on the
// preload list; the front door sends what Cloudflare's HSTS setting sends, since 8 Dec 2026)
for (const host of [H.mail, H.web, H.api, H.grafana]) {
  check(
    'E5',
    `HSTS 1 year with subdomains and preload: ${host}`,
    async () => {
      const r = await request({ host, path: host === H.api ? '/health' : '/' });
      const v = headerValues(r, 'strict-transport-security');
      return v.length === 1 && v[0] === 'max-age=31536000; includeSubDomains; preload' ? pass(v[0]) : fail(JSON.stringify(v));
    },
    { modes: ['origin'] },
  );
}

// E6 — security headers (single values, exact)
const SECURITY = [
  {
    host: H.api,
    path: '/health',
    want: {
      'x-frame-options': 'SAMEORIGIN',
      'x-content-type-options': 'nosniff',
      'x-xss-protection': '1; mode=block',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(self), geolocation=(self), interest-cohort=()',
    },
  },
  {
    host: H.web,
    path: '/',
    want: {
      'x-frame-options': 'SAMEORIGIN',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-xss-protection': '0',
    },
  },
  {
    host: H.mail,
    path: '/',
    want: { 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' },
  },
  { host: H.grafana, path: '/', want: { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' } },
  { host: H.logs, path: '/', want: { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' } },
];
for (const { host, path, want } of SECURITY) {
  check('E6', `Security headers: ${host}`, async () => {
    const r = await request({ host, path });
    if (!r.ok) return fail(r.error);
    const wrong = [];
    for (const [name, value] of Object.entries(want)) {
      const got = headerValues(r, name);
      if (got.length !== 1 || got[0].toLowerCase() !== value.toLowerCase()) wrong.push(`${name}=${JSON.stringify(got)}`);
    }
    return wrong.length ? fail(wrong.join('; ')) : pass(`${Object.keys(want).length} headers`);
  });
}

// E7 — no version in Server
for (const host of [H.mail, H.api]) {
  check(
    'E7',
    `No version in the Server header: ${host}`,
    async () => {
      const r = await request({ host, path: host === H.api ? '/health' : '/' });
      const s = r.headers?.server || '';
      return /\d/.test(s) ? fail(s) : pass(s || '(none)');
    },
    { modes: ['origin'] },
  );
}

// E8–E10 — what the apps receive (echo route, new front door only)
check(
  'E8-E10',
  'Upstream gets X-Real-IP = the real peer, X-Forwarded-For ends with it, X-Forwarded-Proto https; forged values ignored',
  async () => {
    const forged = { 'CF-Connecting-IP': '203.0.113.9', 'X-Real-IP': '203.0.113.10', 'X-Forwarded-For': '203.0.113.11' };
    const r = await request({ host: ECHO_HOST, path: '/echo', headers: forged });
    if (!r.ok || r.status !== 200) return fail(describe(r));
    let seen;
    try {
      seen = JSON.parse(r.body);
    } catch {
      return fail('echo body is not JSON');
    }
    const hdr = Object.fromEntries(Object.entries(seen.request?.headers || seen.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const realIp = hdr['x-real-ip'] || '';
    const xff = (hdr['x-forwarded-for'] || '').split(',').map((s) => s.trim());
    const proto = hdr['x-forwarded-proto'] || '';
    const problems = [];
    if (!realIp || realIp.startsWith('203.0.113.')) problems.push(`x-real-ip=${realIp}`);
    if (xff[xff.length - 1] !== realIp) problems.push(`xff last=${xff[xff.length - 1]} (want ${realIp})`);
    if (proto !== 'https') problems.push(`x-forwarded-proto=${proto}`);
    return problems.length ? fail(problems.join('; ')) : pass(`x-real-ip=${realIp}`);
  },
  { modes: ['origin'], phases: ['gateway'] },
);

// E11–E13 — rate limits (bursts; opt-in)
const burst = async ({ host, path, n }) => {
  const statuses = await Promise.all(Array.from({ length: n }, () => request({ host, path })));
  const codes = statuses.map((s) => (s.ok ? s.status : 0));
  return { codes, limited: codes.filter((c) => c === 503).length, tooMany: codes.filter((c) => c === 429).length };
};
if (INCLUDE_LIMITS) {
  check('E11', 'api: a burst of 45 gets some 503s (not 429)', async () => {
    const b = await burst({ host: H.api, path: '/health', n: 45 });
    return b.limited > 0 && b.tooMany === 0 ? pass(`503 x${b.limited}`) : fail(`503 x${b.limited}, 429 x${b.tooMany}`);
  });
  check('E12', 'login: a burst of 10 gets some 503s', async () => {
    const b = await burst({ host: H.api, path: '/api/v1/auth/login', n: 10 });
    return b.limited > 0 && b.tooMany === 0 ? pass(`503 x${b.limited}`) : fail(`503 x${b.limited}, 429 x${b.tooMany}`);
  });
  check('E13', '/otel/: a burst of 20 gets some 503s', async () => {
    const b = await burst({ host: H.web, path: '/otel/', n: 20 });
    return b.limited > 0 && b.tooMany === 0 ? pass(`503 x${b.limited}`) : fail(`503 x${b.limited}, 429 x${b.tooMany}`);
  });
}

// E14 — body size limits (origin only: Cloudflare waits for a body that never comes)
const LIMITS = [
  { host: H.api, path: `/api/v1${PROBE}`, bytes: 10 * 1024 * 1024, label: 'api 10 MB' },
  { host: H.api, path: `/api/v1/webhooks${PROBE}`, bytes: 10 * 1024 * 1024, label: 'api webhooks 10 MB (no firewall there)' },
  { host: H.api, path: '/api/v1/auth/login', bytes: 1024 * 1024, label: 'login 1 MB' },
  { host: H.web, path: PROBE, bytes: 20 * 1024 * 1024, label: 'website 20 MB' },
  { host: H.web, path: `/otel${PROBE}`, bytes: 64 * 1024, label: '/otel/ 64 KB' },
  { host: H.mail, path: PROBE, bytes: 25 * 1024 * 1024, label: 'mail 25 MB' },
  { host: H.grafana, path: PROBE, bytes: 1024 * 1024, label: 'grafana 1 MB (default)' },
  { host: H.logs, path: PROBE, bytes: 1024 * 1024, label: 'logs 1 MB (default)' },
];
for (const { host, path, bytes, label } of LIMITS) {
  check(
    'E14',
    `Body over the limit gets 413: ${label}`,
    async () => {
      const headers = { 'Content-Type': 'application/octet-stream' };
      // ingress-nginx refuses on the declared length alone. Envoy holds a body
      // for the firewall up to the site's limit, so it needs one byte over:
      // the limit is the same, the refusal comes after the upload.
      const r =
        PHASE === 'gateway'
          ? await request({ host, path, method: 'POST', bodySize: bytes + 1, headers, timeoutMs: 120000 })
          : await request({ host, path, method: 'POST', declaredLength: bytes + 1, headers, timeoutMs: 15000 });
      return r.ok && r.status === 413 ? pass() : fail(describe(r));
    },
    { modes: ['origin'] },
  );
}
check(
  'E14',
  'A body exactly at the limit still passes: /otel/ 64 KB',
  async () => {
    const r = await request({ host: H.web, path: `/otel${PROBE}`, method: 'POST', bodySize: 64 * 1024, headers: { 'Content-Type': 'application/octet-stream' }, timeoutMs: 30000 });
    return r.ok && r.status !== 413 ? pass(`${r.status}`) : fail(describe(r));
  },
  { modes: ['origin'], phases: ['gateway'] },
);
check(
  'E14',
  'A small body still passes: website',
  async () => {
    const r = await request({ host: H.web, path: PROBE, method: 'POST', body: 'a'.repeat(1024), headers: { 'Content-Type': 'text/plain' } });
    return r.ok && r.status !== 413 && r.status < 500 ? pass(`${r.status}`) : fail(describe(r));
  },
  { modes: ['origin'] },
);

// E15 — large response headers pass (echo route)
check(
  'E15',
  'A 12 KB response header passes through',
  async () => {
    const big = 'b'.repeat(12 * 1024);
    const r = await request({ host: ECHO_HOST, path: `/echo?echo_header=X-Edge-Big:${big}` });
    return r.ok && r.status === 200 && (r.headers['x-edge-big'] || '').length === big.length ? pass() : fail(describe(r));
  },
  { modes: ['origin'], phases: ['gateway'] },
);

// E17 — POSTs on one reused connection (keep-alive)
check(
  'E17',
  'Ten POSTs on one keep-alive connection all answer',
  async () => {
    const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    const codes = [];
    for (let i = 0; i < 10; i++) {
      const r = await request({ host: H.web, path: PROBE, method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }, agent });
      codes.push(r.ok ? r.status : 0);
    }
    agent.destroy();
    return codes.every((c) => c > 0 && c < 500) ? pass(codes.join(',')) : fail(codes.join(','));
  },
  { modes: ['origin'] },
);

// E18 — WebSockets
check('E18', 'Socket.IO WebSocket upgrade on the API', async () => {
  const r = await upgrade({ host: H.api, path: '/socket.io/?EIO=4&transport=websocket' });
  return r.ok && r.status === 101 ? pass('101') : fail(describe(r));
});

// E19, E20 — sticky cookies
for (const [host, path, name] of [
  [H.web, '/', 'FRONTEND_SERVERID'],
  [H.api, '/health', 'SERVERID'],
]) {
  check('E19-E20', `Sticky cookie ${name}: Max-Age=3600; Path=/; Secure; HttpOnly`, async () => {
    const r = await request({ host, path });
    const c = (r.headers?.['set-cookie'] || []).find((s) => s.startsWith(`${name}=`));
    if (!c) return fail('not set');
    const attrs = c.split(';').slice(1).map((s) => s.trim().toLowerCase());
    const want = ['max-age=3600', 'path=/', 'secure', 'httponly'];
    const missing = want.filter((w) => !attrs.includes(w));
    if (missing.length) return fail(`missing ${missing.join(', ')} in ${c.replace(/=[^;]+/, '=<v>')}`);
    const again = await request({ host, path, headers: { Cookie: c.split(';')[0] } });
    const reset = (again.headers?.['set-cookie'] || []).some((s) => s.startsWith(`${name}=`));
    return reset ? fail('cookie set again although the browser sent it') : pass('kept on the next request');
  });
}

// E21–E24 — the firewall
const waf = (title, opts, wantBlocked, extra = {}) =>
  check(
    'E21-E24',
    title,
    async () => {
      const r = await request(opts);
      if (!r.ok) return fail(r.error);
      const blocked = r.status === 403;
      return blocked === wantBlocked ? pass(`${r.status}`) : fail(`${r.status} (wanted ${wantBlocked ? '403' : 'not 403'})`);
    },
    extra,
  );
waf('API blocks an XSS test on a normal path', { host: H.api, path: `/api/v1${PROBE}?${XSS}` }, true);
waf(
  'API blocks an XSS test on login (D3)',
  { host: H.api, path: `/api/v1/auth/login?${XSS}` },
  true,
  { expectFailIn: ['baseline'] },
);
waf('API: webhooks are exempt', { host: H.api, path: `/api/v1/webhooks${PROBE}?${XSS}` }, false);
waf('API: partner push is exempt', { host: H.api, path: `/api/v1/partner${PROBE}?${XSS}` }, false);
waf('API: Socket.IO is exempt', { host: H.api, path: `/socket.io/?EIO=4&transport=polling&${XSS}` }, false);
waf('API: a company called "ARJ Associate" can be searched', { host: H.api, path: '/api/v1/public/jobs?q=arj%20associate&limit=1' }, false);
waf(
  "API: PostHog's cookie is never inspected",
  {
    host: H.api,
    path: '/health',
    headers: {
      Cookie:
        'ph_phc_Cxzw74BcJSCxuBpQsudwLpAgUuru56ydtYzCVayt5oEs_posthog=%7B%22%24sesid%22%3A%5B1%2C%22a%22%2C1%5D%2C%22%24direct%22%3A%7B%22%24ne%22%3A1%7D%7D',
    },
  },
  false,
);
waf('API inspects every header (Shellshock in a custom header)', { host: H.api, path: '/health', headers: { 'X-Edge-Probe': '() { :; }; /bin/cat /etc/passwd' } }, true);
waf('Website only logs (XSS test passes)', { host: H.web, path: `${PROBE}?${XSS}` }, false);
waf('Mail only logs (XSS test passes)', { host: H.mail, path: `${PROBE}?${XSS}` }, false);

// E25 — in-cluster-only paths
for (const path of ['/metrics', '/METRICS', '/api/v1/internal/alerts']) {
  check('E25', `api answers 404: ${path}`, async () => {
    const r = await request({ host: H.api, path });
    return r.ok && r.status === 404 ? pass() : fail(describe(r));
  });
}

// E26 — MTA-STS
check('E26', 'mta-sts serves the policy', async () => {
  const r = await request({ host: H.mtasts, path: '/.well-known/mta-sts.txt' });
  return r.ok && r.status === 200 && r.body.includes('STSv1') ? pass() : fail(describe(r));
});
check('E26', 'mta-sts: any other path 404, never a redirect', async () => {
  const r = await request({ host: H.mtasts, path: '/' });
  return r.ok && r.status === 404 ? pass() : fail(describe(r));
});

// E38 + availability of the other sites
check('E38', 'Argo CD answers over HTTPS', async () => {
  const r = await request({ host: H.argocd, path: '/' });
  return r.ok && r.status === 200 && /argo/i.test(r.body) ? pass() : fail(describe(r));
});
check('avail', 'Grafana sends visitors to /login', async () => {
  const r = await request({ host: H.grafana, path: '/' });
  return r.ok && r.status === 302 && (r.headers.location || '').includes('/login') ? pass() : fail(describe(r));
});
check('avail', 'logs asks for credentials', async () => {
  const r = await request({ host: H.logs, path: '/' });
  return r.ok && r.status === 401 ? pass() : fail(describe(r));
});
check('avail', 'Webmail answers', async () => {
  const r = await request({ host: H.mail, path: '/' });
  return r.ok && r.status === 200 ? pass() : fail(describe(r));
});
check('avail', 'Website home page answers', async () => {
  const r = await request({ host: H.web, path: '/' });
  return r.ok && r.status === 200 ? pass(`${r.ms} ms`) : fail(describe(r));
});
check('avail', 'API health answers', async () => {
  const r = await request({ host: H.api, path: '/health' });
  return r.ok && r.status === 200 ? pass(`${r.ms} ms`) : fail(describe(r));
});

// G1 — mail auto-setup (fixed by D5 on the new front door)
const autoconfigCheck = (title, opts) =>
  check(
    'G1',
    title,
    async () => {
      const r = await request(opts);
      const ct = r.headers?.['content-type'] || '';
      return r.ok && r.status === 200 && ct.includes('xml') && /<(clientConfig|Autodiscover)/.test(r.body)
        ? pass(ct)
        : fail(describe(r));
    },
    { expectFailIn: ['baseline'] },
  );
autoconfigCheck('Thunderbird auto-setup XML', { host: H.autoconfig, path: '/mail/config-v1.1.xml' });
autoconfigCheck('Thunderbird well-known auto-setup XML', { host: H.autoconfig, path: '/.well-known/autoconfig/mail/config-v1.1.xml' });
autoconfigCheck('Outlook autodiscover (GET)', { host: H.autodiscover, path: '/autodiscover/autodiscover.xml' });
autoconfigCheck('Outlook autodiscover (POST)', {
  host: H.autodiscover,
  path: '/autodiscover/autodiscover.xml',
  method: 'POST',
  body: '<?xml version="1.0"?><Autodiscover/>',
  headers: { 'Content-Type': 'text/xml' },
});

// G9 — the webmail kept out of search engines (9 Dec 2026, new on the front door: routes.yaml)
check(
  'G9',
  'Webmail robots.txt keeps every crawler out',
  async () => {
    const r = await request({ host: H.mail, path: '/robots.txt' });
    return r.ok && r.status === 200 && r.body.includes('User-agent: *\nDisallow: /') ? pass() : fail(describe(r));
  },
  { expectFailIn: ['baseline'] },
);
check(
  'G9',
  'Webmail answers say noindex',
  async () => {
    const r = await request({ host: H.mail, path: '/' });
    if (!r.ok) return fail(r.error);
    const got = headerValues(r, 'x-robots-tag');
    return got.length === 1 && got[0] === 'noindex, nofollow' ? pass(got[0]) : fail(JSON.stringify(got));
  },
  { expectFailIn: ['baseline'] },
);

// G10 — the sitemaps and robots.txt gzipped by the front door (10 Dec 2026: the
// website-sitemaps route and policy). Next.js compresses pages but not route
// handler answers, so these left the server whole (a 441 KB sitemap file took
// 59 s to reach Cloudflare). Origin mode only: Cloudflare gzips for visitors anyway.
for (const path of ['/sitemap-index.xml', '/sitemap-0.xml', '/sitemap-index-core.xml', '/robots.txt']) {
  check(
    'G10',
    `${path} comes gzipped when gzip is accepted`,
    async () => {
      const r = await request({ host: H.web, path, headers: { 'Accept-Encoding': 'gzip' } });
      const got = headerValues(r, 'content-encoding');
      return r.ok && r.status === 200 && got.length === 1 && got[0] === 'gzip'
        ? pass()
        : fail(`${describe(r)} ${JSON.stringify(got)}`);
    },
    { modes: ['origin'], expectFailIn: ['baseline'] },
  );
}
check(
  'G10',
  'A sitemap file comes plain when gzip is not accepted',
  async () => {
    const r = await request({ host: H.web, path: '/sitemap-index.xml' });
    const got = headerValues(r, 'content-encoding');
    return r.ok && r.status === 200 && got.length === 0 ? pass() : fail(`${describe(r)} ${JSON.stringify(got)}`);
  },
  { modes: ['origin'] },
);
check(
  'G10',
  'A page is still gzipped once, by the website (the front door leaves it alone)',
  async () => {
    const r = await request({ host: H.web, path: '/about', headers: { 'Accept-Encoding': 'gzip' } });
    const got = headerValues(r, 'content-encoding');
    return r.ok && r.status === 200 && got.length === 1 && got[0] === 'gzip'
      ? pass()
      : fail(`${describe(r)} ${JSON.stringify(got)}`);
  },
  { modes: ['origin'] },
);

// ── Run ────────────────────────────────────────────────────────────────────
const selected = checks.filter(
  (c) => c.modes.includes(MODE) && c.phases.includes(PHASE) && (!ONLY.length || ONLY.some((o) => c.id.includes(o))),
);
console.log(`edge parity: mode=${MODE}${MODE === 'origin' ? ` origin=${ORIGIN}:${HTTPS_PORT}/${HTTP_PORT}` : ''} phase=${PHASE} checks=${selected.length}\n`);
let failures = 0;
let expected = 0;
for (const c of selected) {
  let r;
  try {
    r = await c.fn();
  } catch (e) {
    r = fail(`threw ${e.message}`);
  }
  const known = !r.pass && c.expectFailIn.includes(PHASE);
  if (!r.pass && !known) failures += 1;
  if (known) expected += 1;
  const mark = r.pass ? 'PASS' : known ? 'GAP ' : 'FAIL';
  results.push({ id: c.id, title: c.title, result: mark.trim(), detail: r.detail });
  console.log(`${mark}  ${c.id.padEnd(8)} ${c.title}${r.detail ? `  — ${r.detail}` : ''}`);
}
console.log(`\n${selected.length - failures - expected} passed, ${failures} failed, ${expected} known gaps (${PHASE})`);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ mode: MODE, origin: ORIGIN, phase: PHASE, at: new Date().toISOString(), results }, null, 2));
process.exitCode = failures ? 1 : 0;
