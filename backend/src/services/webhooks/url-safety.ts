import dns from 'dns';
import https from 'https';
import net from 'net';

/**
 * Where a webhook may be sent, and the request that sends it (11 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A webhook URL is typed by a customer, and our server calls it, so it must
 * never reach our own network or anything private:
 *   - HTTPS on port 443 only (the cluster's network policy lets nothing else
 *     out either, so another port would only ever time out);
 *   - no user name or password in the URL, no internal host names;
 *   - every address the host resolves to must be public (no loopback,
 *     private, link-local, carrier-grade NAT, multicast or reserved range),
 *     checked when the URL is saved and again before every attempt;
 *   - the connection goes to the address that was checked (a host can't
 *     answer the check with a public address and the request with a private
 *     one), and redirects are never followed.
 * What the receiver answers is read only for its status code and dropped.
 */

const MAX_URL_LENGTH = 2048;
const DNS_TIMEOUT_MS = 5_000;
/** At most this much of a receiver's answer is read (then the connection closes) */
const MAX_RESPONSE_BYTES = 64 * 1024;

const BLOCKED = new net.BlockList();
for (const [range, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED.addSubnet(range, bits, 'ipv4');
}
for (const [range, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED.addSubnet(range, bits, 'ipv6');
}

/** Host names that only mean something inside a network */
const INTERNAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.corp',
  '.private',
  '.svc',
  '.cluster.local',
  '.home.arpa',
];

/** An IPv4-mapped IPv6 address ("::ffff:10.0.0.1") as its IPv4 address; else null. */
function mappedIpv4(address: string): string | null {
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  return m ? m[1] : null;
}

/** Whether an address may be called: public, not ours, not reserved. */
export function isPublicAddress(address: string): boolean {
  const v4 = net.isIPv4(address) ? address : mappedIpv4(address);
  if (v4) return !BLOCKED.check(v4, 'ipv4');
  if (net.isIPv6(address)) return !BLOCKED.check(address, 'ipv6');
  return false;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** What a URL looks like, before any lookup: the rules a form can check at once. */
export function checkUrlShape(raw: string): UrlCheck {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'Enter a URL.' };
  const value = raw.trim();
  if (value.length > MAX_URL_LENGTH) {
    return { ok: false, reason: `The URL is longer than ${MAX_URL_LENGTH} characters.` };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: 'That isn’t a valid URL.' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'The URL must start with https://.' };
  if (url.username || url.password) {
    return {
      ok: false,
      reason:
        'Leave the user name and password out of the URL: check our signature instead (see the developer docs).',
    };
  }
  if (url.port && url.port !== '443') {
    return {
      ok: false,
      reason:
        'Webhooks go to port 443 only (the standard HTTPS port). Remove the port from the URL.',
    };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'The URL has no host.' };
  if (url.hash) url.hash = '';
  const bare = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bare)) {
    if (!isPublicAddress(bare)) {
      return { ok: false, reason: 'That address is private or reserved: use a public host.' };
    }
    return { ok: true, url };
  }
  if (host === 'localhost' || INTERNAL_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: 'That host name is internal: use a public host.' };
  }
  if (!host.includes('.')) {
    return { ok: false, reason: 'Use the full host name (for example hooks.example.com).' };
  }
  return { ok: true, url };
}

export type AddressCheck =
  | { ok: true; address: string; family: 4 | 6 }
  | { ok: false; reason: string };

/** The address to connect to: every address the host has must be public. */
export async function resolvePublicAddress(hostname: string): Promise<AddressCheck> {
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(bare)) {
    return isPublicAddress(bare)
      ? { ok: true, address: bare, family: net.isIPv6(bare) ? 6 : 4 }
      : { ok: false, reason: 'The address is private or reserved.' };
  }
  let addresses: dns.LookupAddress[];
  try {
    addresses = await Promise.race([
      dns.promises.lookup(bare, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(
          () => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })),
          DNS_TIMEOUT_MS
        )
      ),
    ]);
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'ERROR';
    return {
      ok: false,
      reason:
        code === 'ENOTFOUND' || code === 'ENODATA'
          ? 'The host name doesn’t exist (no DNS record).'
          : `The host name couldn’t be looked up (${code}).`,
    };
  }
  if (addresses.length === 0) return { ok: false, reason: 'The host name has no address.' };
  if (addresses.some((a) => !isPublicAddress(a.address))) {
    return { ok: false, reason: 'The host name points to a private or reserved address.' };
  }
  const pick = addresses.find((a) => a.family === 4) ?? addresses[0];
  return { ok: true, address: pick.address, family: pick.family === 6 ? 6 : 4 };
}

/** A URL a customer typed: its shape, then its addresses (forms, before saving). */
export async function checkWebhookUrl(raw: string): Promise<UrlCheck> {
  const shape = checkUrlShape(raw);
  if (!shape.ok) return shape;
  const resolved = await resolvePublicAddress(shape.url.hostname);
  if (!resolved.ok) return { ok: false, reason: resolved.reason };
  return shape;
}

export interface PostResult {
  /** The receiver's HTTP status; undefined when none came */
  statusCode?: number;
  ok: boolean;
  /** A short reason when it failed; never the receiver's reply */
  error?: string;
  durationMs: number;
}

function connectError(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const code = e.code ?? '';
  if (code === 'ETIMEDOUT' || e.message === 'timeout') return 'timeout';
  if (code.startsWith('ERR_TLS') || /CERT|SSL|TLS/i.test(code)) {
    return `TLS problem (${code || 'certificate'})`;
  }
  if (code) return `Couldn’t connect (${code})`;
  return 'Couldn’t connect';
}

/**
 * POST `body` to `url`, connecting to `address` (already checked), with TLS
 * checked against the URL's host. Never follows a redirect; reads at most
 * 64 KB of the answer and keeps none of it.
 */
export function postPinned(args: {
  url: URL;
  address: string;
  family: 4 | 6;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}): Promise<PostResult> {
  const started = Date.now();
  const host = args.url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: Omit<PostResult, 'durationMs'>) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, durationMs: Date.now() - started });
    };
    const req = https.request(
      {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${args.url.pathname || '/'}${args.url.search}`,
        method: 'POST',
        agent: false,
        // TLS names the host (SNI), unless the URL is an address
        ...(net.isIP(host) ? {} : { servername: host }),
        headers: {
          ...args.headers,
          'Content-Length': String(Buffer.byteLength(args.body)),
        },
        // Connect to the address that was checked, whatever DNS says now
        lookup: ((
          _hostname: string,
          options: { all?: boolean },
          callback: (...a: unknown[]) => void
        ) => {
          if (options?.all) callback(null, [{ address: args.address, family: args.family }]);
          else callback(null, args.address, args.family);
        }) as unknown as typeof dns.lookup,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        let read = 0;
        res.on('data', (chunk: Buffer) => {
          read += chunk.length;
          if (read > MAX_RESPONSE_BYTES) res.destroy();
        });
        res.on('error', () => undefined);
        res.resume();
        if (status >= 200 && status < 300) {
          finish({ statusCode: status, ok: true });
        } else if (status >= 300 && status < 400) {
          finish({
            statusCode: status,
            ok: false,
            error: `Redirect not followed (HTTP ${status}): send the final URL`,
          });
        } else {
          finish({ statusCode: status, ok: false, error: `HTTP ${status}` });
        }
      }
    );
    req.setTimeout(args.timeoutMs, () => {
      req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }));
    });
    req.on('error', (err) => {
      const reason = connectError(err);
      finish({
        ok: false,
        error:
          reason === 'timeout' ? `No answer within ${Math.round(args.timeoutMs / 1000)} s` : reason,
      });
    });
    req.end(args.body);
  });
}
