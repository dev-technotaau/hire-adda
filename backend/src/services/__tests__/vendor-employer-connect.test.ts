/**
 * Vendor Connect's employer marketplace and employer connects (vendor.service,
 * 22 Nov 2026). Every registered employer still in the marketplace is listed;
 * its contact person, email and phone unlock for one employer connect
 * (VENDOR_LEAD), written in one transaction with the connection, free once
 * connected and never charged twice. Job-board reveals connect with the
 * posting's employer.
 */
// The rich text sanitiser's DOMPurify loads jsdom, whose @exodus/bytes is an ES
// module CI's Jest can't require ("Test suite failed to run", 23 Nov 2026).
// With no tags allowed (stripTags) it removes them, as DOMPurify does.
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: {
    sanitize: (dirty: string, cfg?: { ALLOWED_TAGS?: string[] }) =>
      cfg?.ALLOWED_TAGS?.length === 0 ? dirty.replace(/<[^>]*>/g, '') : dirty,
  },
  clearWindow: () => undefined,
}));
import { Prisma } from '@prisma/client';

const tx = { vendorEmployerConnect: { create: jest.fn() } };
const prisma = {
  companyProfile: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  vendorEmployerConnect: { findUnique: jest.fn(), findMany: jest.fn() },
  vendorProfile: { findUnique: jest.fn() },
  jobPost: { findUnique: jest.fn(), groupBy: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  savedVendorJob: { findMany: jest.fn() },
  user: { findUnique: jest.fn() },
  $transaction: jest.fn(),
};
const consumeResourceInTx = jest.fn();
const afterConsumed = jest.fn();
const getActiveEntitlementsForUser = jest.fn();
const auditLog = jest.fn();
const notify = jest.fn();

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { FRONTEND_URL: 'https://example.test' } }));
jest.mock('../entitlement.service', () => ({
  consumeResourceInTx: (...a: unknown[]) => consumeResourceInTx(...a),
  afterConsumed: (...a: unknown[]) => afterConsumed(...a),
  getActiveEntitlementsForUser: (...a: unknown[]) => getActiveEntitlementsForUser(...a),
  getUsersWithFeatureAll: jest.fn(async () => []),
}));
jest.mock('../audit.service', () => ({
  AuditService: { log: (...a: unknown[]) => auditLog(...a) },
}));
jest.mock('../notification.service', () => ({
  notificationService: { send: (...a: unknown[]) => notify(...a) },
}));
jest.mock('../../ingest/geo/india-places', () => ({ resolveIndiaPlace: jest.fn(() => null) }));
jest.mock('../../ingest/geo/india-districts', () => ({
  districtOf: jest.fn(() => null),
  placeLevelOf: jest.fn(() => ({ level: 'city' })),
  placeNamesWithin: jest.fn(() => []),
}));

import {
  connectEmployer,
  listEmployerDirectory,
  listJobBoard,
  revealJobContact,
} from '../vendor.service';

const VENDOR = 'vendor-owner';
const ACTOR = 'vendor-teammate';
const EMPLOYER_COMPANY = {
  id: 'company-1',
  userId: 'employer-owner',
  companyName: 'Example Industries',
  contactEmail: 'hr@example.org',
  contactPhone: '+919000000001',
  contactPersonName: 'A. Person',
  contactPersonDesignation: 'HR Lead',
};

/** Let the employer's heads-up (sent without waiting) run */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.companyProfile.findFirst.mockResolvedValue(EMPLOYER_COMPANY);
  prisma.vendorEmployerConnect.findUnique.mockResolvedValue(null);
  prisma.vendorProfile.findUnique.mockImplementation(async (q: { select: object }) =>
    'businessName' in q.select
      ? {
          businessName: 'Example Staffing',
          slug: 'example-staffing',
          isPublic: true,
          hiddenByAdminAt: null,
          user: { companyProfile: { isVerified: true } },
        }
      : { id: 'vp-1' }
  );
  // The vendor company is verified (assertCompanyVerified reads it by userId)
  prisma.companyProfile.findMany.mockResolvedValue([]);
  prisma.user.findUnique.mockResolvedValue({ id: 'employer-owner', email: 'owner@example.org' });
  getActiveEntitlementsForUser.mockResolvedValue({
    features: { 'feature.vendor_leads': true },
    resources: { VENDOR_LEAD: { totalRemaining: 29 } },
  });
  tx.vendorEmployerConnect.create.mockResolvedValue({ id: 'conn-1' });
  consumeResourceInTx.mockResolvedValue({ consumed: true, entitlementId: 'ent-1', remaining: 29 });
  prisma.$transaction.mockImplementation(async (arg: unknown) =>
    Array.isArray(arg) ? Promise.all(arg) : (arg as (t: typeof tx) => unknown)(tx)
  );
  notify.mockResolvedValue(undefined);
});

/** companyVerificationOf reads CompanyProfile.findUnique — routed through findFirst's mock owner */
function vendorCompanyVerified(verified: boolean | null) {
  (prisma.companyProfile as unknown as { findUnique: jest.Mock }).findUnique = jest.fn(async () =>
    verified === null ? null : { isVerified: verified }
  );
}

describe('connecting with an employer', () => {
  beforeEach(() => vendorCompanyVerified(true));

  it('only reaches an employer in the marketplace (not itself, not opted out or held)', async () => {
    prisma.companyProfile.findFirst.mockResolvedValue(null);
    await expect(
      connectEmployer({
        userId: VENDOR,
        actorId: ACTOR,
        companyId: 'company-1',
        source: 'MARKETPLACE',
      })
    ).rejects.toThrow('isn’t in the employer marketplace');
    const where = prisma.companyProfile.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: 'company-1',
      openToVendors: true,
      integrityStatus: 'CLEAR',
      mergedIntoId: null,
      userId: { not: null, notIn: [VENDOR] },
      user: { is: { role: 'EMPLOYER', isActive: true, isSuspended: false } },
    });
    expect(tx.vendorEmployerConnect.create).not.toHaveBeenCalled();
  });

  it('unlocks for one employer connect, in one transaction with the connection', async () => {
    const res = await connectEmployer({
      userId: VENDOR,
      actorId: ACTOR,
      companyId: 'company-1',
      source: 'MARKETPLACE',
    });
    expect(res).toMatchObject({
      companyId: 'company-1',
      contactEmail: 'hr@example.org',
      contactPhone: '+919000000001',
      cached: false,
      remaining: 29,
    });
    expect(tx.vendorEmployerConnect.create.mock.calls[0][0].data).toEqual({
      vendorUserId: VENDOR,
      companyId: 'company-1',
      actorId: ACTOR,
      source: 'MARKETPLACE',
    });
    expect(consumeResourceInTx.mock.calls[0][0]).toBe(tx);
    expect(consumeResourceInTx.mock.calls[0][1]).toMatchObject({
      userId: ACTOR,
      unit: 'VENDOR_LEAD',
      amount: 1,
      refType: 'EMPLOYER_CONNECT',
      refId: 'company-1',
    });
    expect(afterConsumed).toHaveBeenCalledWith({ userId: ACTOR, unit: 'VENDOR_LEAD', amount: 1 });
    expect(auditLog.mock.calls[0][0]).toMatchObject({
      action: 'VENDOR_EMPLOYER_CONNECTED',
      entityId: 'company-1',
    });
    await flush();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      userId: 'employer-owner',
      category: 'vendor_contact_revealed',
    });
    // The employer's own contact details are never in the heads-up
    expect(JSON.stringify(notify.mock.calls[0][0])).not.toContain('hr@example.org');
  });

  it('is free once connected (anyone on the team)', async () => {
    prisma.vendorEmployerConnect.findUnique.mockResolvedValue({ id: 'conn-1' });
    const res = await connectEmployer({
      userId: VENDOR,
      actorId: ACTOR,
      companyId: 'company-1',
      source: 'MARKETPLACE',
    });
    expect(res).toMatchObject({ cached: true, contactEmail: 'hr@example.org' });
    expect(tx.vendorEmployerConnect.create).not.toHaveBeenCalled();
    expect(consumeResourceInTx).not.toHaveBeenCalled();
  });

  it('charges nothing when the employer has no email or phone to unlock', async () => {
    prisma.companyProfile.findFirst.mockResolvedValue({
      ...EMPLOYER_COMPANY,
      contactEmail: null,
      contactPhone: '  ',
    });
    await expect(
      connectEmployer({
        userId: VENDOR,
        actorId: ACTOR,
        companyId: 'company-1',
        source: 'MARKETPLACE',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMPLOYER_NO_CONTACT' });
    expect(consumeResourceInTx).not.toHaveBeenCalled();
  });

  it('needs a vendor profile (the employer is told who connected)', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    await expect(
      connectEmployer({
        userId: VENDOR,
        actorId: ACTOR,
        companyId: 'company-1',
        source: 'MARKETPLACE',
      })
    ).rejects.toMatchObject({ code: 'NO_VENDOR_PROFILE' });
    expect(tx.vendorEmployerConnect.create).not.toHaveBeenCalled();
  });

  it('needs a verified company', async () => {
    vendorCompanyVerified(false);
    await expect(
      connectEmployer({
        userId: VENDOR,
        actorId: ACTOR,
        companyId: 'company-1',
        source: 'MARKETPLACE',
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'COMPANY_NOT_VERIFIED' });
    expect(tx.vendorEmployerConnect.create).not.toHaveBeenCalled();
  });

  it('out of connects: 402 and no connection (the transaction rolls back)', async () => {
    consumeResourceInTx.mockRejectedValue(
      Object.assign(new Error('Insufficient vendor_lead quota'), {
        statusCode: 402,
        code: 'PAYMENT_REQUIRED',
      })
    );
    await expect(
      connectEmployer({
        userId: VENDOR,
        actorId: ACTOR,
        companyId: 'company-1',
        source: 'MARKETPLACE',
      })
    ).rejects.toMatchObject({ statusCode: 402, message: expect.stringContaining('renew') });
    expect(afterConsumed).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('a teammate connecting at the same moment: the second is free', async () => {
    tx.vendorEmployerConnect.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      })
    );
    const res = await connectEmployer({
      userId: VENDOR,
      actorId: ACTOR,
      companyId: 'company-1',
      source: 'MARKETPLACE',
    });
    expect(res.cached).toBe(true);
    expect(consumeResourceInTx).not.toHaveBeenCalled();
    expect(afterConsumed).not.toHaveBeenCalled();
  });

  it('retries once when two connects drew on the same credits at once', async () => {
    consumeResourceInTx
      .mockRejectedValueOnce(
        Object.assign(new Error('race'), { code: 'QUOTA_RACE', statusCode: 409 })
      )
      .mockResolvedValueOnce({ consumed: true, entitlementId: 'ent-1', remaining: 28 });
    const res = await connectEmployer({
      userId: VENDOR,
      actorId: ACTOR,
      companyId: 'company-1',
      source: 'MARKETPLACE',
    });
    expect(res).toMatchObject({ cached: false, remaining: 28 });
    expect(consumeResourceInTx).toHaveBeenCalledTimes(2);
  });

  it('Hire Adda staff connect without a profile, a verified company or a charge', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    vendorCompanyVerified(null);
    const res = await connectEmployer({
      userId: VENDOR,
      actorId: ACTOR,
      companyId: 'company-1',
      source: 'MARKETPLACE',
      asStaff: true,
    });
    expect(res.cached).toBe(false);
    expect(tx.vendorEmployerConnect.create).toHaveBeenCalledTimes(1);
    expect(consumeResourceInTx).not.toHaveBeenCalled();
  });
});

describe('the job board reveal', () => {
  beforeEach(() => vendorCompanyVerified(true));

  it('connects with the posting’s employer', async () => {
    prisma.jobPost.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Customer Support Executive',
      isConfidential: false,
      origin: 'NATIVE',
      companyId: 'company-1',
      company: { userId: 'employer-owner' },
    });
    const res = await revealJobContact({ userId: VENDOR, actorId: ACTOR, jobPostId: 'job-1' });
    expect(res).toMatchObject({ companyId: 'company-1', cached: false });
    expect(tx.vendorEmployerConnect.create.mock.calls[0][0].data).toMatchObject({
      companyId: 'company-1',
      source: 'JOB_BOARD',
    });
  });

  it('refuses confidential postings and the vendor’s own', async () => {
    prisma.jobPost.findUnique.mockResolvedValueOnce({
      id: 'job-2',
      title: 'Hidden role',
      isConfidential: true,
      origin: 'NATIVE',
      companyId: 'company-1',
      company: { userId: 'employer-owner' },
    });
    await expect(
      revealJobContact({ userId: VENDOR, actorId: ACTOR, jobPostId: 'job-2' })
    ).rejects.toThrow('confidential');
    prisma.jobPost.findUnique.mockResolvedValueOnce({
      id: 'job-3',
      title: 'Own role',
      isConfidential: false,
      origin: 'NATIVE',
      companyId: 'own-company',
      company: { userId: VENDOR },
    });
    await expect(
      revealJobContact({ userId: VENDOR, actorId: ACTOR, jobPostId: 'job-3' })
    ).rejects.toThrow('your own posting');
    expect(tx.vendorEmployerConnect.create).not.toHaveBeenCalled();
  });
});

describe('the job board list', () => {
  const job = (id: string, company: Record<string, unknown>) => ({
    id,
    slug: id,
    title: 'Customer Support Executive',
    company: { slug: 'x', companyName: 'X', ...company },
  });

  it('says whether each employer has an email or phone to unlock, never what it is', async () => {
    prisma.jobPost.findMany.mockResolvedValue([
      job('job-1', { ...EMPLOYER_COMPANY }),
      job('job-2', {
        id: 'company-2',
        contactEmail: '  ',
        contactPhone: null,
        contactPersonName: 'Only A Name',
        contactPersonDesignation: null,
      }),
      job('job-3', {
        id: 'company-3',
        contactEmail: null,
        contactPhone: '+919000000003',
        contactPersonName: null,
        contactPersonDesignation: null,
      }),
    ]);
    prisma.jobPost.count.mockResolvedValue(3);
    prisma.vendorEmployerConnect.findMany.mockResolvedValue([]);
    prisma.savedVendorJob.findMany.mockResolvedValue([]);

    const { items } = await listJobBoard({ userId: VENDOR });
    expect(items.map((i) => i.hasContact)).toEqual([true, false, true]);
    for (const item of items) {
      expect(item.contact).toBeNull();
      expect(item.company).not.toHaveProperty('contactEmail');
      expect(item.company).not.toHaveProperty('contactPhone');
    }
  });

  it('shows the contact on every posting of an employer already connected', async () => {
    prisma.jobPost.findMany.mockResolvedValue([job('job-1', { ...EMPLOYER_COMPANY })]);
    prisma.jobPost.count.mockResolvedValue(1);
    prisma.vendorEmployerConnect.findMany.mockResolvedValue([
      { companyId: 'company-1', createdAt: new Date('2026-11-20T00:00:00Z') },
    ]);
    prisma.savedVendorJob.findMany.mockResolvedValue([]);

    const { items } = await listJobBoard({ userId: VENDOR });
    expect(items[0]).toMatchObject({
      contactRevealed: true,
      hasContact: true,
      contact: {
        contactEmail: 'hr@example.org',
        contactPhone: '+919000000001',
        contactPersonName: 'A. Person',
        contactPersonDesignation: 'HR Lead',
      },
    });
  });
});

describe('the employer marketplace', () => {
  it('lists every marketplace employer; contact only for those connected', async () => {
    prisma.companyProfile.findMany.mockResolvedValue([
      {
        ...EMPLOYER_COMPANY,
        slug: 'example-industries',
        publicSearchable: true,
        tagline: null,
        description: '<p>We make things.</p>',
      },
      {
        ...EMPLOYER_COMPANY,
        id: 'company-2',
        companyName: 'Second Co',
        slug: null,
        publicSearchable: true,
        tagline: 'Logistics across India',
        description: null,
        contactEmail: null,
        contactPhone: null,
      },
    ]);
    prisma.companyProfile.count.mockResolvedValue(2);
    prisma.vendorEmployerConnect.findMany.mockResolvedValue([
      { companyId: 'company-1', createdAt: new Date('2026-11-20T10:00:00Z') },
    ]);
    prisma.jobPost.groupBy.mockResolvedValue([{ companyId: 'company-1', _count: { _all: 3 } }]);

    const res = await listEmployerDirectory({ userId: VENDOR, engagement: 'all' });
    const [first, second] = res.items;
    expect(first).toMatchObject({
      id: 'company-1',
      connected: true,
      openJobs: 3,
      hasContact: true,
      publicPage: true,
      about: 'We make things.',
      contact: { contactEmail: 'hr@example.org' },
    });
    expect(second).toMatchObject({
      id: 'company-2',
      connected: false,
      openJobs: 0,
      hasContact: false,
      publicPage: false,
      about: 'Logistics across India',
      contact: null,
    });
    // Never the contact fields of an employer not connected
    expect(JSON.stringify(second)).not.toContain('A. Person');
    expect(res.pagination).toMatchObject({ total: 2, page: 1 });
  });

  it('“connected” lists only the employers this vendor company unlocked', async () => {
    prisma.companyProfile.findMany.mockResolvedValue([]);
    prisma.companyProfile.count.mockResolvedValue(0);
    prisma.vendorEmployerConnect.findMany.mockResolvedValue([]);
    await listEmployerDirectory({ userId: VENDOR, engagement: 'connected', hiringOnly: true });
    const where = prisma.companyProfile.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ vendorConnects: { some: { vendorUserId: VENDOR } } });
    expect(where.AND).toContainEqual(
      expect.objectContaining({ jobs: { some: expect.objectContaining({ status: 'OPEN' }) } })
    );
  });
});
