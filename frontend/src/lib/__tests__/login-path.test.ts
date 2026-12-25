/**
 * The sign-in page for a page someone signed out tried to open
 * (lib/login-path.ts, 22 Nov 2026): a plan's "Buy" on the pricing pages
 * opened the candidate-or-employer chooser though the plan already said whose
 * it is.
 */
import {
  authPageHref,
  loginHrefFrom,
  loginPathFor,
  loginPathForRole,
  pageOfOtherAccount,
  planRole,
} from '../login-path';

describe('a sign-in for the other kind of account’s page (22 Dec 2026)', () => {
  it('says whose page it was when this account can’t open it', () => {
    expect(pageOfOtherAccount('/candidate/jobs/j1?action=apply', 'EMPLOYER')).toBe('candidate');
    expect(pageOfOtherAccount('/candidate', 'SUPER_ADMIN')).toBe('candidate');
    expect(pageOfOtherAccount('/employer/jobs/new', 'CANDIDATE')).toBe('employer');
  });

  it('says nothing when it can, or the page is anyone’s', () => {
    expect(pageOfOtherAccount('/candidate/jobs/j1?action=apply', 'CANDIDATE')).toBeNull();
    expect(pageOfOtherAccount('/employer', 'EMPLOYER')).toBeNull();
    expect(pageOfOtherAccount('/billing/invoices', 'CANDIDATE')).toBeNull();
    // The public pages about employers aren't the employer section
    expect(pageOfOtherAccount('/employers/feeds', 'CANDIDATE')).toBeNull();
    expect(pageOfOtherAccount(null, 'CANDIDATE')).toBeNull();
    expect(pageOfOtherAccount('//evil.example/candidate', 'EMPLOYER')).toBeNull();
  });
});

describe('the sign-in page for a signed-out visit', () => {
  it("sends a plan's checkout or upgrade to its role's sign-in page", () => {
    expect(loginPathFor('/billing/checkout/CAND_PREMIUM')).toBe('/auth/login/candidate');
    expect(loginPathFor('/billing/checkout/EMP_STANDARD')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/checkout/CVDB_PRO')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/checkout/ASSIST_HIRING')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/checkout/VENDOR_CONNECT')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/upgrade/EMP_PREMIUM')).toBe('/auth/login/employer');
    // A custom Enterprise offer
    expect(loginPathFor('/billing/checkout/ENT_AB12CD34')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/checkout/cand_premium')).toBe('/auth/login/candidate');
  });

  it("reads a plan page's category or plan", () => {
    expect(loginPathFor('/billing/plans/candidate_premium')).toBe('/auth/login/candidate');
    expect(loginPathFor('/billing/plans/employer_cv_database')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/plans/employer_job_post/EMP_STANDARD')).toBe(
      '/auth/login/employer',
    );
  });

  it('keeps each section its own sign-in page, and staff the portal', () => {
    expect(loginPathFor('/employer')).toBe('/auth/login/employer');
    expect(loginPathFor('/employer/jobs/new')).toBe('/auth/login/employer');
    expect(loginPathFor('/candidate/recommendations')).toBe('/auth/login/candidate');
    expect(loginPathFor('/admin')).toBe('/portal/login');
    expect(loginPathFor('/super-admin/users')).toBe('/portal/login');
  });

  it('uses the one role a page admits, else asks', () => {
    expect(loginPathFor('/billing/invoices', 'EMPLOYER')).toBe('/auth/login/employer');
    expect(loginPathFor('/billing/credits', 'CANDIDATE')).toBe('/auth/login/candidate');
    expect(loginPathFor('/billing/orders')).toBe('/auth/login');
    // An order's page names no plan
    expect(loginPathFor('/billing/checkout/order/ord-1')).toBe('/auth/login');
    expect(loginPathFor('/notifications')).toBe('/auth/login');
    // The public /employers/* pages aren't the employer section
    expect(loginPathFor('/employers/feeds')).toBe('/auth/login');
  });

  it('names no role for a code it does not know', () => {
    expect(planRole('SOMETHING')).toBeNull();
    expect(loginPathFor('/billing/checkout/SOMETHING')).toBe('/auth/login');
  });
});

describe('back to the sign-in someone came from (5 Dec 2026)', () => {
  it('opens the role’s own sign-in, the portal for staff, else the chooser', () => {
    expect(loginPathForRole('candidate')).toBe('/auth/login/candidate');
    expect(loginPathForRole('EMPLOYER')).toBe('/auth/login/employer');
    expect(loginPathForRole('vendor')).toBe('/auth/login/employer');
    expect(loginPathForRole('staff')).toBe('/portal/login');
    expect(loginPathForRole('SUPER_ADMIN')).toBe('/portal/login');
    expect(loginPathForRole(null)).toBe('/auth/login');
    expect(loginPathForRole('nobody')).toBe('/auth/login');
  });

  it('names the sign-in and the page to open next in an auth page’s address', () => {
    expect(authPageHref('/auth/forgot-password', 'candidate')).toBe(
      '/auth/forgot-password?role=candidate',
    );
    expect(authPageHref('/auth/verify-email', 'employer', '/employer/jobs/new')).toBe(
      '/auth/verify-email?role=employer&redirect=%2Femployer%2Fjobs%2Fnew',
    );
    expect(authPageHref('/auth/forgot-password', null)).toBe('/auth/forgot-password');
    // Only a page on this site is kept
    expect(authPageHref('/auth/forgot-password', 'candidate', 'https://evil.example')).toBe(
      '/auth/forgot-password?role=candidate',
    );
  });

  it('goes back from an auth page to that sign-in, then on to the page', () => {
    const from = (query: string) => loginHrefFrom(new URLSearchParams(query));
    expect(from('role=candidate')).toBe('/auth/login/candidate');
    expect(from('role=employer&redirect=/employer/jobs/new')).toBe(
      '/auth/login/employer?redirect=%2Femployer%2Fjobs%2Fnew',
    );
    expect(from('token=abc&role=staff')).toBe('/portal/login');
    expect(from('')).toBe('/auth/login');
    expect(from('redirect=//evil.example')).toBe('/auth/login');
  });
});
