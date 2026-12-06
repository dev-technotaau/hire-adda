import { Role, type Prisma } from '@prisma/client';

/**
 * Signing in with a mobile number (5 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Candidates and employers can name their account by their mobile number
 * instead of their email: to sign in (then the same password and two-factor
 * steps), to reset a forgotten password and to recover two-factor sign-in.
 * A number names an account only when:
 *  - it's verified (`isMobileVerified`): a number typed at sign-up names
 *    nobody until its owner confirms it with a code;
 *  - the account is a candidate's or an employer's. Staff sign in at the
 *    portal, by email, and their password can't be reset by text.
 * Any other number is treated as no account at all, so no answer ever says
 * which numbers are on Hire Adda, or whose they are.
 *
 * One exception, at sign-in only (6 Dec 2026): a candidate's or an employer's
 * number that isn't verified yet still names the account, to be verified
 * there (`mayVerifyAtSignIn`). The password is checked as for any sign-in (a
 * wrong one counts towards the lock and gets the same refusal as no account);
 * only with the right one does a code go to the number, and the sign-in goes
 * on once the code is right. A forgotten password and two-factor recovery
 * still need a verified number.
 */

/** Who may name their account by mobile number */
export const MOBILE_SIGN_IN_ROLES: ReadonlySet<Role> = new Set<Role>([
  Role.CANDIDATE,
  Role.EMPLOYER,
]);

/** How a request names the account: one of the two */
export interface SignInIdentifier {
  email?: string | null;
  mobileNumber?: string | null;
}

/** Named by mobile number (no email given) */
export const namesByMobile = (id: SignInIdentifier): boolean =>
  !id.email?.trim() && Boolean(id.mobileNumber);

/** Where to find the account: by its email (lower-cased), else by its mobile number */
export function signInLookup(id: SignInIdentifier): Prisma.UserWhereUniqueInput | null {
  const email = id.email?.trim().toLowerCase();
  if (email) return { email };
  if (id.mobileNumber) return { mobileNumber: id.mobileNumber };
  return null;
}

/** Whether the account found is one this identifier may name (see above) */
export function mayNameAccount(
  id: SignInIdentifier,
  user: { isMobileVerified: boolean; role: Role }
): boolean {
  if (!namesByMobile(id)) return true;
  return user.isMobileVerified && MOBILE_SIGN_IN_ROLES.has(user.role);
}

/**
 * Whether a sign-in may name this account by a number it hasn't verified yet,
 * to verify it there with a code (the exception above). Sign-in only.
 */
export function mayVerifyAtSignIn(
  id: SignInIdentifier,
  user: { isMobileVerified: boolean; role: Role }
): boolean {
  return namesByMobile(id) && !user.isMobileVerified && MOBILE_SIGN_IN_ROLES.has(user.role);
}

/**
 * Every refused sign-in by mobile number gets this one answer, whatever the
 * reason: no account, a staff account or the wrong password (and, outside
 * sign-in, a number that isn't verified).
 */
export const MOBILE_SIGN_IN_REFUSED =
  'Invalid mobile number or password. If this number isn’t on your account, sign in with your email.';

/** The same, for an email */
export const EMAIL_SIGN_IN_REFUSED = 'Invalid email or password';

/** The refusal for how this request named the account */
export const signInRefused = (id: SignInIdentifier): string =>
  namesByMobile(id) ? MOBILE_SIGN_IN_REFUSED : EMAIL_SIGN_IN_REFUSED;

/** Whose sign-in a link from an email names (`?role=`) */
export type SignInRoleParam = 'candidate' | 'employer' | 'staff';

/**
 * The sign-in a link names (5 Dec 2026): the page it opens (confirm the email,
 * set a new password) sends its way back to sign in to that role's own sign-in,
 * the staff portal for staff, instead of asking "candidate or employer?"
 * (the website's lib/login-path, loginHrefFrom).
 */
export function signInRoleParam(role: Role | string): SignInRoleParam {
  if (role === Role.CANDIDATE) return 'candidate';
  if (role === Role.EMPLOYER) return 'employer';
  return 'staff';
}
