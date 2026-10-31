import dns from 'dns/promises';
import net from 'net';
import { TtlCache } from './ttl-cache';

/**
 * Keeps the engine's requests on the public internet.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Super-admins type source URLs (feeds, JSON APIs, files to fetch), and the
 * ingest worker runs inside the cluster, so a URL naming an internal service,
 * the node or a cloud metadata address must never be fetched through it. Every
 * request and every redirect hop is checked: http(s) only, no credentials in
 * the URL, no internal host names, and every address the name resolves to
 * must be public.
 */

const INTERNAL_NAME =
  /(^|\.)(localhost|local|internal|localdomain|svc|cluster\.local|home\.arpa)$/i;
const VERDICT_TTL_MS = 5 * 60_000;
const VERDICTS_MAX = 2_000;
const verdicts = new TtlCache<string | null>(VERDICT_TTL_MS, VERDICTS_MAX);

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.startsWith('::ffff:') ? address.slice(7) : address;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    );
  }
  return true;
}

/**
 * Why `url` may not be fetched, or null when it may. Name lookups are cached
 * for five minutes.
 */
export async function unsafeUrlReason(url: string | URL): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return 'not a valid URL';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return `${parsed.protocol} URLs are not fetched`;
  }
  if (parsed.username || parsed.password) return 'credentials in the URL are not allowed';
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host || INTERNAL_NAME.test(host) || !host.includes('.')) {
    return `${host || 'an empty host'} is an internal host name`;
  }
  if (net.isIP(host)) return isPrivateAddress(host) ? `${host} is not a public address` : null;

  const cached = verdicts.get(host);
  if (cached !== undefined) return cached;
  let error: string | null = null;
  try {
    const addresses = await dns.lookup(host, { all: true, verbatim: true });
    if (addresses.length === 0) error = `${host} does not resolve`;
    const bad = addresses.find((a) => isPrivateAddress(a.address));
    if (bad) error = `${host} resolves to a non-public address`;
  } catch {
    // A name that doesn't resolve fails at fetch time with ENOTFOUND, which the
    // client reports as a network error; nothing private is reachable through it.
    error = null;
  }
  verdicts.set(host, error);
  return error;
}
