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
 * must be public. The crawler's proxy checks the same again on its side, on
 * the very addresses it connects to (infra/crawler-proxy).
 */

const INTERNAL_NAME =
  /(^|\.)(localhost|local|internal|localdomain|svc|cluster\.local|home\.arpa)$/i;
const VERDICT_TTL_MS = 5 * 60_000;
const VERDICTS_MAX = 2_000;

export interface HostVerdict {
  /** Why the host may never be asked: one of its addresses isn't public */
  unsafe?: string;
  /** The name doesn't resolve: the lookup's error code (ENOTFOUND, EAI_AGAIN…) */
  unresolved?: string;
}

const verdicts = new TtlCache<HostVerdict>(VERDICT_TTL_MS, VERDICTS_MAX);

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

const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '');

/** Why an address may not be fetched by the look of it, before any lookup; or null. */
export function urlShapeReason(url: string | URL): string | null {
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
  const host = hostOf(parsed);
  if (!host || INTERNAL_NAME.test(host) || !host.includes('.')) {
    return `${host || 'an empty host'} is an internal host name`;
  }
  if (net.isIP(host)) return isPrivateAddress(host) ? `${host} is not a public address` : null;
  return null;
}

/** What looking a host up says about asking it. Lookups are cached for five minutes. */
export async function hostVerdict(url: string | URL): Promise<HostVerdict> {
  const host = hostOf(typeof url === 'string' ? new URL(url) : url);
  if (net.isIP(host)) return {};
  const cached = verdicts.get(host);
  if (cached) return cached;
  const verdict: HostVerdict = {};
  try {
    const addresses = await dns.lookup(host, { all: true, verbatim: true });
    if (addresses.length === 0) verdict.unsafe = `${host} does not resolve`;
    if (addresses.some((a) => isPrivateAddress(a.address))) {
      verdict.unsafe = `${host} resolves to a non-public address`;
    }
  } catch (err) {
    verdict.unresolved = (err as NodeJS.ErrnoException).code ?? 'ENOTFOUND';
  }
  verdicts.set(host, verdict);
  return verdict;
}

/**
 * Why `url` may not be fetched, or null when it may. A name that doesn't
 * resolve is no reason: it fails at fetch time as a network error, and nothing
 * private is reachable through it.
 */
export async function unsafeUrlReason(url: string | URL): Promise<string | null> {
  const shape = urlShapeReason(url);
  if (shape) return shape;
  return (await hostVerdict(url)).unsafe ?? null;
}
