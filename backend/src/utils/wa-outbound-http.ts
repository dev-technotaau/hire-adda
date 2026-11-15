import dns from 'dns';
import https from 'https';
import net from 'net';

/**
 * Calls to addresses an operator types: an automation's webhook, a bot step's
 * API call. The server makes the request, so it must never reach a private or
 * internal address:
 *   - HTTPS on port 443 only, no user name or password in the URL, no internal
 *     host names;
 *   - every address the host resolves to must be public (no loopback, private,
 *     link-local, carrier-grade NAT, multicast or reserved range);
 *   - the connection goes to the address that was checked (a host cannot answer
 *     the check with a public address and the request with a private one), and
 *     redirects are never followed;
 *   - the answer is read up to 64 KB, within a time limit.
 * (The same rules as the outbound webhooks' services/webhooks/url-safety.ts,
 * which reads no answer; these calls read one.)
 */

const MAX_URL_LENGTH = 2048;
const DNS_TIMEOUT_MS = 5_000;
export const OUTBOUND_MAX_RESPONSE_BYTES = 64 * 1024;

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

export type OutboundUrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** What a URL looks like, before any lookup: the rules a form can check at once. */
export function checkOutboundUrl(raw: string): OutboundUrlCheck {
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
    return { ok: false, reason: 'Leave the user name and password out of the URL (use a header).' };
  }
  if (url.port && url.port !== '443') {
    return { ok: false, reason: 'Only the standard HTTPS port (443): remove the port.' };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'The URL has no host.' };
  if (url.hash) url.hash = '';
  const bare = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bare)) {
    return isPublicAddress(bare)
      ? { ok: true, url }
      : { ok: false, reason: 'That address is private or reserved: use a public host.' };
  }
  if (host === 'localhost' || INTERNAL_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: 'That host name is internal: use a public host.' };
  }
  if (!host.includes('.')) {
    return { ok: false, reason: 'Use the full host name (for example api.example.com).' };
  }
  return { ok: true, url };
}

type AddressCheck = { ok: true; address: string; family: 4 | 6 } | { ok: false; reason: string };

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

export interface OutboundResult {
  ok: boolean;
  /** The HTTP status; undefined when none came */
  status?: number;
  /** The answer as text (up to 64 KB) */
  text?: string;
  /** The answer parsed as JSON, when it was JSON */
  json?: unknown;
  /** A short reason when it failed */
  error?: string;
  durationMs: number;
}

export type OutboundMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Make one request to an operator's URL under the rules above. Never throws:
 * a refusal or a failure comes back as `ok: false` with the reason.
 */
export async function outboundRequest(args: {
  url: string;
  method?: OutboundMethod;
  headers?: Record<string, string>;
  /** Sent as JSON (an object) or as it is (a string) */
  body?: unknown;
  timeoutMs?: number;
}): Promise<OutboundResult> {
  const started = Date.now();
  const shape = checkOutboundUrl(args.url);
  if (!shape.ok) return { ok: false, error: shape.reason, durationMs: 0 };
  const resolved = await resolvePublicAddress(shape.url.hostname);
  if (!resolved.ok) return { ok: false, error: resolved.reason, durationMs: Date.now() - started };
  const method = args.method ?? 'POST';
  const hasBody = method !== 'GET' && method !== 'DELETE' && args.body !== undefined;
  const payload = !hasBody
    ? ''
    : typeof args.body === 'string'
      ? args.body
      : JSON.stringify(args.body);
  const headers: Record<string, string> = {
    'User-Agent': 'WhatsApp-Automation/1.0',
    Accept: 'application/json, text/plain;q=0.9, */*;q=0.5',
    ...(hasBody && typeof args.body !== 'string' ? { 'Content-Type': 'application/json' } : {}),
    ...(args.headers ?? {}),
  };
  if (hasBody) headers['Content-Length'] = String(Buffer.byteLength(payload));
  const timeoutMs = Math.min(Math.max(args.timeoutMs ?? 10_000, 1_000), 30_000);
  const host = shape.url.hostname.replace(/^\[|\]$/g, '');

  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: Omit<OutboundResult, 'durationMs'>) => {
      if (settled) return;
      settled = true;
      resolve({ ...r, durationMs: Date.now() - started });
    };
    const req = https.request(
      {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${shape.url.pathname || '/'}${shape.url.search}`,
        method,
        agent: false,
        ...(net.isIP(host) ? {} : { servername: host }),
        headers,
        // Connect to the address that was checked, whatever DNS says now
        lookup: ((
          _hostname: string,
          options: { all?: boolean },
          callback: (...a: unknown[]) => void
        ) => {
          if (options?.all) {
            callback(null, [{ address: resolved.address, family: resolved.family }]);
          } else callback(null, resolved.address, resolved.family);
        }) as unknown as typeof dns.lookup,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const chunks: Buffer[] = [];
        let read = 0;
        res.on('data', (chunk: Buffer) => {
          read += chunk.length;
          if (read > OUTBOUND_MAX_RESPONSE_BYTES) {
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', () => undefined);
        res.on('close', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown;
          try {
            json = text ? JSON.parse(text) : undefined;
          } catch {
            json = undefined;
          }
          if (status >= 300 && status < 400) {
            finish({ ok: false, status, error: `Redirect not followed (HTTP ${status})` });
          } else {
            finish({
              ok: status >= 200 && status < 300,
              status,
              text,
              json,
              ...(status >= 200 && status < 300 ? {} : { error: `HTTP ${status}` }),
            });
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }));
    });
    req.on('error', (err) => {
      const e = err as { code?: string; message?: string };
      const code = e.code ?? '';
      finish({
        ok: false,
        error:
          code === 'ETIMEDOUT' || e.message === 'timeout'
            ? `No answer within ${Math.round(timeoutMs / 1000)} s`
            : code
              ? `Couldn’t connect (${code})`
              : 'Couldn’t connect',
      });
    });
    req.end(payload || undefined);
  });
}
