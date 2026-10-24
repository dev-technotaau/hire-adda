/**
 * Headers for the frontend server's own calls to the public API (task 0.9).
 *
 * Server renders — listing and landing pages, RSS/Atom/JSON feeds, sitemaps —
 * are shown to everyone, so they fetch without cookies, like a guest. But
 * they aren't a guest: the backend lets them past the 30-result guest cap
 * (and take pages of up to 100) when they prove they are this server
 * (`x-bff-secret`) and say they are a render (`x-bff-caller: server`). The
 * BFF proxy never forwards `x-bff-caller` from a browser, so only this server
 * can send both. They still get guest-level data: no signed-in detail.
 *
 * `BFF_SECRET` has no NEXT_PUBLIC_ prefix, so it never reaches a browser
 * bundle; there this returns no headers.
 */
export function serverRenderHeaders(): Record<string, string> {
  const secret = process.env.BFF_SECRET;
  return secret ? { 'x-bff-secret': secret, 'x-bff-caller': 'server' } : {};
}
