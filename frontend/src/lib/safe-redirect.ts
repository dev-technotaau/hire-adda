/**
 * Where to go after signing in or registering (`?redirect=`), only if it is
 * a page on this site. A path must start with a single "/": "//evil.com" and
 * "/\evil.com" both leave the site, and so does anything the URL parser
 * turns into another origin (a tab or newline inside "/\t/evil.com", say).
 * Anything else is null, and the caller falls back to the dashboard.
 */
const BASE = 'https://hireadda.invalid';

export function safeRedirectPath(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return null;
  }
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** A sign-in or sign-up page that then opens `page`, if that's a page on this site */
export function withRedirect(signIn: string, page: string | null | undefined): string {
  const path = safeRedirectPath(page);
  return path ? `${signIn}?redirect=${encodeURIComponent(path)}` : signIn;
}
