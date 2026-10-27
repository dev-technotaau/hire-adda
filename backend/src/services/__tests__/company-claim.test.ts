/**
 * Company claims: who can claim what (claimabilityOf), what the claim form
 * accepts (submitClaimBodySchema), the claimant's email-domain signal, claim
 * references, and that every email escapes what a person typed.
 *
 * Heavy modules are mocked so importing the service touches no database,
 * storage, queue or env validation.
 */
jest.mock('../../config/env', () => ({
  env: { FRONTEND_URL: 'https://hireadda.in', OTP_LENGTH: '6' },
  getOtpExpiryMinutes: () => 10,
  getOtpLength: () => 6,
  getOtpMaxResendAttempts: () => 5,
  getOtpResendCooldown: () => 60,
}));
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../storage.service', () => ({
  uploadFileToR2: jest.fn(),
  deleteFileFromR2: jest.fn(),
}));
jest.mock('../company-claim-notify', () => ({
  frontendUrl: (p: string) => `https://hireadda.in${p}`,
  notifyReviewers: jest.fn(),
  sendClaimEmail: jest.fn(),
  tellReviewers: jest.fn(),
}));
jest.mock('../../ingest/notices/optout-requests', () => ({
  employerDomainOf: (email: string) => {
    const domain = (email.split('@')[1] ?? '').toLowerCase();
    return /^(gmail|yahoo|outlook)\./.test(domain) ? null : domain || null;
  },
}));
jest.mock('../../utils/breach-detection', () => ({
  checkPasswordBreach: jest.fn(),
  validatePasswordStrength: jest.fn(),
}));
jest.mock('../../utils/otp-rate-limit', () => ({
  checkOtpAttempts: jest.fn(),
  resetOtpAttempts: jest.fn(),
}));

import {
  CompanyClaimStatus,
  CompanyClaimSubject,
  CompanyIntegrityStatus,
  Role,
} from '@prisma/client';
import {
  claimabilityOf,
  emailMatchesCompany,
  newReference,
  type ClaimTarget,
} from '../company-claim.service';
import { submitClaimBodySchema } from '../../schemas/company-claim.schema';
import { claimRejectedEmail, claimReceivedEmail } from '../../templates/email/company-claim';

const company = (over: Partial<ClaimTarget> = {}): ClaimTarget => ({
  id: 'c1',
  companyName: 'Acme',
  slug: 'acme',
  logo: null,
  website: 'https://acme.in',
  primaryDomain: 'acme.in',
  industry: null,
  city: null,
  state: null,
  userId: null,
  claimStatus: CompanyClaimStatus.UNCLAIMED,
  isVerified: false,
  mergedIntoId: null,
  publicSearchable: true,
  integrityStatus: CompanyIntegrityStatus.CLEAR,
  integrityPrevPublic: null,
  gstNumber: null,
  cinNumber: null,
  user: null,
  ...over,
});

const owner = (over: Partial<NonNullable<ClaimTarget['user']>> = {}) => ({
  id: 'u1',
  role: Role.EMPLOYER,
  email: 'old@acme.in',
  firstName: 'Old',
  lastName: 'Owner',
  isActive: true,
  isSuspended: false,
  ...over,
});

describe('claimabilityOf', () => {
  it('lets an unclaimed profile be claimed as one', () => {
    expect(claimabilityOf(company())).toEqual({
      claimable: true,
      subject: CompanyClaimSubject.UNCLAIMED_PROFILE,
    });
  });

  it('lets a registered, unverified company be claimed (its account is taken over)', () => {
    const verdict = claimabilityOf(
      company({ userId: 'u1', claimStatus: CompanyClaimStatus.OWNED, user: owner() })
    );
    expect(verdict).toEqual({ claimable: true, subject: CompanyClaimSubject.REGISTERED_ACCOUNT });
  });

  it('never lets a verified company be claimed', () => {
    const verdict = claimabilityOf(
      company({
        userId: 'u1',
        claimStatus: CompanyClaimStatus.OWNED,
        isVerified: true,
        user: owner(),
      })
    );
    expect(verdict).toMatchObject({ claimable: false, code: 'CLAIM_COMPANY_VERIFIED' });
  });

  it('refuses a merged, hidden, missing or suspended-owner company', () => {
    expect(claimabilityOf(company({ mergedIntoId: 'c2' }))).toMatchObject({
      claimable: false,
      code: 'CLAIM_COMPANY_MOVED',
    });
    expect(claimabilityOf(company({ publicSearchable: false }))).toMatchObject({
      claimable: false,
      code: 'CLAIM_NOT_AVAILABLE',
    });
    expect(claimabilityOf(null)).toMatchObject({
      claimable: false,
      code: 'CLAIM_COMPANY_NOT_FOUND',
    });
    expect(
      claimabilityOf(
        company({
          userId: 'u1',
          claimStatus: CompanyClaimStatus.OWNED,
          user: owner({ isSuspended: true }),
        })
      )
    ).toMatchObject({ claimable: false, code: 'CLAIM_NOT_AVAILABLE' });
    expect(
      claimabilityOf(
        company({
          userId: 'u1',
          claimStatus: CompanyClaimStatus.OWNED,
          user: owner({ role: Role.ADMIN }),
        })
      )
    ).toMatchObject({ claimable: false });
  });
});

describe('emailMatchesCompany', () => {
  it("is true on the company's own domain, never on free mail", () => {
    expect(emailMatchesCompany('hr@acme.in', ['acme.in'])).toBe(true);
    expect(emailMatchesCompany('hr@ACME.IN', ['acme.in'])).toBe(true);
    expect(emailMatchesCompany('someone@gmail.com', ['gmail.com'])).toBe(false);
    expect(emailMatchesCompany('hr@other.in', ['acme.in', null])).toBe(false);
  });
});

describe('newReference', () => {
  it('is CLM- and 8 characters without look-alikes', () => {
    for (let i = 0; i < 50; i++) {
      expect(newReference()).toMatch(/^CLM-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    }
  });
});

describe('submitClaimBodySchema', () => {
  const valid = {
    companyId: '6a1f5b2e-9c3d-4e8f-a1b2-c3d4e5f6a7b8',
    firstName: 'Asha',
    lastName: 'Rao',
    email: 'Asha@Acme.in',
    mobileNumber: '+919876543210',
    designation: 'Director',
    relationship: 'DIRECTOR_PARTNER',
    linkedinUrl: '',
    legalName: 'Acme Technologies Private Limited',
    hasGst: 'true',
    gstNumber: '27AAACA1234A1Z5',
    noGstReason: '',
    panNumber: 'aaaca1234a',
    cinNumber: '',
    llpinNumber: '',
    website: '',
    addressLine1: '12 MG Road',
    addressLine2: '',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    message: '',
    declaration: 'true',
    acceptTerms: 'true',
  };

  it('accepts a multipart claim and normalises it', () => {
    const parsed = submitClaimBodySchema.parse(valid);
    expect(parsed.email).toBe('asha@acme.in');
    expect(parsed.hasGst).toBe(true);
    expect(parsed.panNumber).toBe('AAACA1234A');
    expect(parsed.cinNumber).toBeUndefined();
    expect(parsed.declaration).toBe(true);
  });

  it("refuses a PAN that isn't the one inside the GSTIN", () => {
    const r = submitClaimBodySchema.safeParse({ ...valid, panNumber: 'BBBBB1234B' });
    expect(r.success).toBe(false);
    expect(r.success ? [] : r.error.issues.map((i) => i.path.join('.'))).toContain('panNumber');
  });

  it('needs a reason when there is no GST registration, and drops the GSTIN', () => {
    const missing = submitClaimBodySchema.safeParse({ ...valid, hasGst: 'false', gstNumber: '' });
    expect(missing.success).toBe(false);
    const ok = submitClaimBodySchema.parse({
      ...valid,
      hasGst: 'false',
      noGstReason: 'Turnover below the GST threshold',
    });
    expect(ok.gstNumber).toBeUndefined();
  });

  it('refuses markup, an unknown state and an unchecked declaration', () => {
    expect(submitClaimBodySchema.safeParse({ ...valid, designation: '<b>CEO</b>' }).success).toBe(
      false
    );
    expect(submitClaimBodySchema.safeParse({ ...valid, state: 'Atlantis' }).success).toBe(false);
    expect(submitClaimBodySchema.safeParse({ ...valid, declaration: 'false' }).success).toBe(false);
  });
});

describe('claim emails', () => {
  it('escape what a person typed', () => {
    const received = claimReceivedEmail({
      name: '<script>x</script>',
      companyName: 'Acme & Sons "Ltd"',
      reference: 'CLM-ABCDEFGH',
    });
    expect(received.html).not.toContain('<script>x</script>');
    expect(received.html).toContain('Acme &#38; Sons &#34;Ltd&#34;');
    const rejected = claimRejectedEmail({
      name: 'Asha',
      companyName: 'Acme',
      reference: 'CLM-ABCDEFGH',
      reason: 'GSTIN <img src=x onerror=alert(1)> does not match',
    });
    // The layout's own logo is an <img>: look for the injected one
    expect(rejected.html).not.toContain('<img src=x');
    expect(rejected.html).toContain('&#60;img src=x onerror=alert(1)&#62;');
  });
});
