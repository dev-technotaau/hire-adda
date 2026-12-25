import { ROUTES } from '@/constants/routes';
import { PLAN_CODE_CATEGORY } from '@/constants/billing';
import { safeRedirectPath, withRedirect } from '@/lib/safe-redirect';

type PublicRole = 'CANDIDATE' | 'EMPLOYER';

/** Whose a plan category is: Candidate Premium a candidate's, every other plan an employer's. */
function roleOfCategory(category: string | undefined): PublicRole | null {
  if (!category) return null;
  const c = category.toUpperCase();
  if (c.startsWith('CANDIDATE')) return 'CANDIDATE';
  if (c.startsWith('EMPLOYER') || c.startsWith('VENDOR')) return 'EMPLOYER';
  return null;
}

/**
 * Whose a plan code is: the seeded plans by their category; a custom
 * Enterprise offer (ENT_…) and any employer-side code by its prefix.
 */
export function planRole(code: string): PublicRole | null {
  const seeded = roleOfCategory(PLAN_CODE_CATEGORY[code.toUpperCase()]);
  if (seeded) return seeded;
  if (/^CAND_/i.test(code)) return 'CANDIDATE';
  if (/^(EMP|CVDB|ASSIST|VENDOR|ENT)_/i.test(code)) return 'EMPLOYER';
  return null;
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The role a billing page belongs to, from the plan its URL names (else null). */
function roleOfBillingPath(pathname: string): PublicRole | null {
  // A plan's checkout or upgrade: /billing/checkout/CVDB_LITE (an order's
  // page, /billing/checkout/order/…, names none)
  const plan = pathname.match(/^\/billing\/(?:checkout|upgrade)\/([^/]+)\/?$/);
  if (plan) return planRole(decoded(plan[1]));
  // A plan line or a held plan: /billing/plans/candidate_premium[/CAND_PREMIUM]
  const plans = pathname.match(/^\/billing\/plans\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (plans) return (plans[2] ? planRole(decoded(plans[2])) : null) ?? roleOfCategory(plans[1]);
  return null;
}

/**
 * The sign-in page for a page someone signed out tried to open (22 Nov 2026):
 * the staff portal for the admin consoles; the role's own sign-in page when
 * the page belongs to one role (its section, the plan its URL names, or the
 * only role it admits); else the chooser. Before, every page outside
 * /employer and /candidate went to the chooser, so a plan's "Buy" on the
 * pricing pages asked "candidate or employer?" when the plan already said.
 */
export function loginPathFor(pathname: string, onlyRole?: string): string {
  if (pathname.startsWith('/admin') || pathname.startsWith('/super-admin')) {
    return ROUTES.PORTAL.LOGIN;
  }
  if (pathname === '/employer' || pathname.startsWith('/employer/')) {
    return ROUTES.AUTH.LOGIN_EMPLOYER;
  }
  if (pathname === '/candidate' || pathname.startsWith('/candidate/')) {
    return ROUTES.AUTH.LOGIN_CANDIDATE;
  }
  const role = roleOfBillingPath(pathname) ?? onlyRole;
  if (role === 'EMPLOYER') return ROUTES.AUTH.LOGIN_EMPLOYER;
  if (role === 'CANDIDATE') return ROUTES.AUTH.LOGIN_CANDIDATE;
  return ROUTES.AUTH.LOGIN;
}

/**
 * Whose page a sign-in was for (`?redirect=`), when the account signed in
 * with can't open it: signing in to apply to a job with an employer account
 * led to the employer dashboard with no word why (22 Dec 2026). Null when the
 * account can open the page, or it isn't one kind of account's.
 */
export function pageOfOtherAccount(
  redirect: string | null | undefined,
  role: string,
): 'candidate' | 'employer' | null {
  const path = safeRedirectPath(redirect)?.split(/[?#]/)[0];
  if (!path) return null;
  if (path === '/candidate' || path.startsWith('/candidate/')) {
    return role === 'CANDIDATE' ? null : 'candidate';
  }
  if (path === '/employer' || path.startsWith('/employer/')) {
    return role === 'EMPLOYER' ? null : 'employer';
  }
  return null;
}

// ── Back to the sign-in someone came from (5 Dec 2026) ────────────────

/**
 * The sign-in page for a role a link names (`?role=`) or an account has: a
 * candidate's or an employer's own sign-in, the staff portal, else the
 * chooser. The forgotten-password, verify-email and reset-password pages are
 * reached from one role's sign-in (or by a link that names the role), and
 * their way back to sign in returns there. Before, it always went to the
 * chooser, which asked "candidate or employer?" again.
 */
export function loginPathForRole(role: string | null | undefined): string {
  switch (role?.trim().toLowerCase()) {
    case 'candidate':
      return ROUTES.AUTH.LOGIN_CANDIDATE;
    case 'employer':
    case 'vendor':
      return ROUTES.AUTH.LOGIN_EMPLOYER;
    case 'staff':
    case 'admin':
    case 'super_admin':
      return ROUTES.PORTAL.LOGIN;
    default:
      return ROUTES.AUTH.LOGIN;
  }
}

/**
 * An auth page's address, naming the sign-in it was reached from and the page
 * to open once signed in (`?role=candidate&redirect=/candidate/jobs`). Neither
 * is personal: an email or a number never goes in an address (auth-email-handoff).
 */
export function authPageHref(
  path: string,
  role: string | null | undefined,
  redirect?: string | null,
): string {
  const query = new URLSearchParams();
  const named = role?.trim().toLowerCase();
  if (named) query.set('role', named);
  const page = safeRedirectPath(redirect);
  if (page) query.set('redirect', page);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** The way back to sign in from an auth page: the sign-in it named, then the page it was opening */
export function loginHrefFrom(params: { get(name: string): string | null }): string {
  return withRedirect(loginPathForRole(params.get('role')), params.get('redirect'));
}
