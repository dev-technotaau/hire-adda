/**
 * A new employer's own company (16 Nov 2026), the same for sign-up and for
 * staff creating an employer: the identity check's answers, and the company
 * it makes (held for review when the check says so).
 */
jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: {
    companyProfile: { create: jest.fn() },
    plan: { findUnique: jest.fn(async () => null) },
    companyRegistrationMatch: { updateMany: jest.fn() },
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
const evaluateIdentity = jest.fn();
jest.mock('../company-identity.service', () => ({
  evaluateIdentity: (...args: unknown[]) => evaluateIdentity(...args),
  acknowledged: (v: { confirmKeys: string[] }, sent?: string[] | null) =>
    v.confirmKeys.every((k) => (sent ?? []).includes(k)),
  identityConflictError: (v: { decision: string }, opts: { choose?: boolean } = {}) =>
    Object.assign(new Error('company identity conflict'), {
      decision: opts.choose ? 'CHOOSE' : v.decision,
    }),
}));
jest.mock('../company-integrity.service', () => ({
  holdReasonFor: () => 'Shares its name with a verified company',
  openCasesFromVerdict: jest.fn(async () => undefined),
}));
jest.mock('../../ingest/companies/registration-match', () => ({
  flagRegistrationMatch: jest.fn(async () => undefined),
}));

import prisma from '../../config/prisma';
import type { IdentityVerdict } from '../company-identity.service';
import { checkNewCompany, createNewEmployerCompany } from '../new-employer-company';

const verdict = (
  decision: IdentityVerdict['decision'],
  extra: Partial<IdentityVerdict> = {}
): IdentityVerdict =>
  ({
    decision,
    field: 'companyName',
    message: null,
    matches: [],
    blocks: [],
    confirmKeys: [],
    holdOnProceed: decision === 'CONFIRM',
    ...extra,
  }) as unknown as IdentityVerdict;
const aMatch = [{}] as unknown as IdentityVerdict['matches'];
const create = prisma.companyProfile.create as jest.Mock;

describe('checkNewCompany', () => {
  beforeEach(() => evaluateIdentity.mockReset());

  it("checks the name and the email's domain", async () => {
    evaluateIdentity.mockResolvedValue(verdict('ALLOW'));
    await checkNewCompany({ companyName: 'Acme', email: 'hr@acme.in' });
    expect(evaluateIdentity).toHaveBeenCalledWith(
      { companyName: 'Acme', email: 'hr@acme.in' },
      { checkEmailDomain: true }
    );
  });

  it("refuses a verified company's name or domain, confirmed or not", async () => {
    evaluateIdentity.mockResolvedValue(verdict('BLOCK', { matches: aMatch }));
    await expect(
      checkNewCompany({
        companyName: 'Acme',
        email: 'hr@acme.in',
        companyIntent: 'NEW',
        identityAcknowledged: ['x'],
      })
    ).rejects.toMatchObject({ decision: 'BLOCK' });
  });

  it('asks to confirm a look-alike until every key is acknowledged', async () => {
    evaluateIdentity.mockResolvedValue(
      verdict('CONFIRM', { matches: aMatch, confirmKeys: ['co-1'] })
    );
    await expect(checkNewCompany({ companyName: 'Acme', email: 'a@b.in' })).rejects.toMatchObject({
      decision: 'CONFIRM',
    });
    await expect(
      checkNewCompany({
        companyName: 'Acme',
        email: 'a@b.in',
        companyIntent: 'NEW',
        identityAcknowledged: ['co-1'],
      })
    ).resolves.toMatchObject({ decision: 'CONFIRM' });
  });

  it('asks to choose when it resembles others, and goes on once it is a separate business', async () => {
    evaluateIdentity.mockResolvedValue(verdict('FLAG', { matches: aMatch }));
    await expect(checkNewCompany({ companyName: 'Acme', email: 'a@b.in' })).rejects.toMatchObject({
      decision: 'CHOOSE',
    });
    await expect(
      checkNewCompany({ companyName: 'Acme', email: 'a@b.in', companyIntent: 'NEW' })
    ).resolves.toMatchObject({ decision: 'FLAG' });
  });
});

describe('createNewEmployerCompany', () => {
  beforeEach(() => create.mockReset());

  it('makes a clear company with the name alone', async () => {
    create.mockResolvedValue({ id: 'co-2', companyName: 'Beta' });
    const company = await createNewEmployerCompany({
      userId: 'u-2',
      companyName: 'Beta',
      identity: verdict('ALLOW'),
      source: 'ADMIN',
    });
    expect(company).toEqual({ id: 'co-2', companyName: 'Beta' });
    expect(create.mock.calls[0][0].data).toEqual({ userId: 'u-2', companyName: 'Beta' });
  });

  it('holds a confirmed look-alike for review, out of search', async () => {
    create.mockResolvedValue({ id: 'co-1', companyName: 'Acme' });
    await createNewEmployerCompany({
      userId: 'u-1',
      companyName: 'Acme',
      identity: verdict('CONFIRM'),
      source: 'ADMIN',
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      userId: 'u-1',
      companyName: 'Acme',
      integrityStatus: 'UNDER_REVIEW',
      publicSearchable: false,
      integrityPrevPublic: true,
    });
  });

  it("answers null when the company can't be made", async () => {
    create.mockRejectedValue(new Error('database unavailable'));
    await expect(
      createNewEmployerCompany({
        userId: 'u-3',
        companyName: 'Gamma',
        identity: null,
        source: 'REGISTRATION',
      })
    ).resolves.toBeNull();
  });
});
