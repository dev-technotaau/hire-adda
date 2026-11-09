/**
 * Where the WhatsApp channel invite shows (owner decision, 9 Nov 2026): the
 * candidate sign-in and registration pages and the public candidate pricing
 * page, and nowhere else.
 *
 * The invite is two controls: the bottom-left drawer on tablet and desktop
 * (WhatsAppChannelCta, mounted in the root layout) and, on phones, the
 * floating button's channel menu and teaser (WhatsAppMobileFab). On every
 * other page the floating button stays, as a plain "chat with us" link at
 * every width.
 *
 * The pricing page has it only in its public chrome: signed in, a candidate or
 * employer sees the same page inside the dashboard chrome (PublicLayout's
 * InAppChrome), and the dashboard's own plans page (/billing/plans) isn't on
 * the list. The sign-in pages draw their own header and footer
 * (CandidateAuthShell) rather than PublicLayout's, so they need no chrome check.
 */

/** Drawn by CandidateAuthShell, with its own header and footer. */
const AUTH_PAGES: readonly string[] = ['/auth/login/candidate', '/auth/register/candidate'];

/** Shown only while PublicLayout's public chrome is on screen. */
const PUBLIC_CHROME_PAGES: readonly string[] = ['/pricing/candidate'];

/** The path alone, without a trailing slash (`/` stays `/`). */
function pathOf(pathname: string | null | undefined): string {
  const path = (pathname ?? '/').split(/[?#]/)[0] || '/';
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/**
 * Whether the WhatsApp channel invite belongs on this page. `onPublicChrome`:
 * PublicLayout's marketing header and footer are on screen (the UI store's
 * `publicChromeCount`), not its dashboard chrome.
 */
export function showsWhatsAppChannel(
  pathname: string | null | undefined,
  onPublicChrome: boolean,
): boolean {
  const path = pathOf(pathname);
  if (AUTH_PAGES.includes(path)) return true;
  return onPublicChrome && PUBLIC_CHROME_PAGES.includes(path);
}
