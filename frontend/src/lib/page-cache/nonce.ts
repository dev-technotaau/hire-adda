/**
 * The per-visitor parts of a stored page.
 *
 * A stored page is rendered with PLACEHOLDER_NONCE where the CSP nonce goes.
 * Real nonces are `Buffer.from(crypto.randomUUID()).toString('base64')`: always
 * 48 ASCII characters, like the placeholder. So every visitor's copy is the
 * stored bytes with a fresh nonce written over the placeholder's known
 * positions, in the HTML attributes and the RSC payload alike (about 40 places
 * on the home page), and the page stays byte-for-byte the same length.
 *
 * Sentry adds `sentry-trace` and `baggage` meta tags (the server's trace for
 * that one render). A stored page must not hand one visitor's trace to the
 * next, so their values are emptied, in the meta tags and in the RSC payload:
 * the browser SDK then starts its own trace with its own sampling.
 */

/** 36 characters in, 48 base64 characters out, the same as a real nonce. */
export const PLACEHOLDER_NONCE = Buffer.from('ha-page-cache-0000-nonce-placeholder').toString(
  'base64',
);

export const NONCE_LENGTH = PLACEHOLDER_NONCE.length;

/** A fresh nonce, made the same way as proxy.ts makes them. */
export function freshNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString('base64');
}

const SENTRY_META = /<meta name="(sentry-trace|baggage)" content="([^"]*)"/g;

/** Empties Sentry's per-render trace values everywhere they appear. */
export function withoutTraceContext(html: string): string {
  const values = new Set<string>();
  for (const m of html.matchAll(SENTRY_META)) if (m[2]) values.add(m[2]);
  let out = html;
  for (const v of values) out = out.split(v).join('');
  return out;
}

export interface PreparedBody {
  body: Buffer;
  /** Byte offsets of every placeholder. */
  offsets: number[];
}

/** The stored form of a rendered page, or null when it holds no placeholder. */
export function prepareBody(html: string): PreparedBody | null {
  const body = Buffer.from(withoutTraceContext(html), 'utf8');
  const needle = Buffer.from(PLACEHOLDER_NONCE, 'ascii');
  const offsets: number[] = [];
  for (let at = body.indexOf(needle); at !== -1; at = body.indexOf(needle, at + needle.length)) {
    offsets.push(at);
  }
  return offsets.length ? { body, offsets } : null;
}

/** One visitor's copy: the stored bytes with `nonce` at every placeholder. */
export function withNonce(prepared: PreparedBody, nonce: string): Uint8Array<ArrayBuffer> {
  if (nonce.length !== NONCE_LENGTH || !/^[A-Za-z0-9+/=]+$/.test(nonce)) {
    throw new Error('page cache: unexpected nonce shape');
  }
  const out = new Uint8Array(prepared.body.length);
  out.set(prepared.body);
  const bytes = new TextEncoder().encode(nonce);
  for (const at of prepared.offsets) out.set(bytes, at);
  return out;
}
