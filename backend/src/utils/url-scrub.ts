import { env } from '../config/env';

/**
 * Page addresses sent with a help desk form, cleaned before they are kept.
 *
 * The form reports where it sat so an agent can open the same page, but a
 * URL can carry secrets: reset tokens, one-time codes, signed links. Those
 * query parameters (and any fragment that looks like `key=value`) are
 * removed. Only our own hosts are kept for the page and the previous page;
 * an address the browser didn't really produce could otherwise put an
 * attacker's link in front of staff.
 */

const SENSITIVE_PARAM =
  /^(t|tk|token|code|otp|key|apikey|api_key|secret|signature|sig|password|pass|pwd|state|session|sessionid|sid|auth|access_token|refresh_token|id_token|jwt|email|phone|mobile)$/i;

const MAX_URL_LENGTH = 1000;

function ownHosts(): Set<string> {
  const hosts = new Set(['hireadda.in', 'www.hireadda.in', 'localhost', '127.0.0.1']);
  try {
    hosts.add(new URL(env.FRONTEND_URL).hostname.toLowerCase());
  } catch {
    /* default only */
  }
  return hosts;
}

function parse(raw: string | null | undefined): URL | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw.trim().slice(0, 4000));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url;
  } catch {
    return null;
  }
}

function clean(url: URL): string {
  url.username = '';
  url.password = '';
  for (const name of Array.from(url.searchParams.keys())) {
    if (SENSITIVE_PARAM.test(name)) url.searchParams.delete(name);
  }
  if (url.hash.includes('=')) url.hash = '';
  return url.toString().slice(0, MAX_URL_LENGTH);
}

/** A page on our own site, cleaned, or null. */
export function scrubOwnUrl(raw: string | null | undefined): string | null {
  const url = parse(raw);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const own = ownHosts();
  if (!own.has(host) && !host.endsWith('.hireadda.in')) return null;
  return clean(url);
}

/** Any http(s) address (the referrer), cleaned, or null. Shown as text, never as a link. */
export function scrubAnyUrl(raw: string | null | undefined): string | null {
  const url = parse(raw);
  return url ? clean(url) : null;
}
