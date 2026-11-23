/**
 * The sign-in page for a page someone signed out tried to open
 * (lib/login-path.ts, 22 Nov 2026): a plan's "Buy" on the pricing pages
 * opened the candidate-or-employer chooser though the plan already said whose
 * it is.
 */
import { loginPathFor, planRole } from '../login-path';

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
