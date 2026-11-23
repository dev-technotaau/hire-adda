/**
 * Vendor profiles need a verified company (vendor.service, 22 Nov 2026). A
 * vendor profile is a public business listing: creating one, or switching it
 * on, is refused for a company Hire Adda hasn't verified; a profile that
 * exists can still be edited. Only verified companies' profiles are listed,
 * shown by slug or sent requests. Staff (skipCompanyCheck) are exempt.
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
const prisma = {
  vendorProfile: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  companyProfile: { findUnique: jest.fn() },
  entitlement: { findMany: jest.fn() },
  vendorLead: { findFirst: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../entitlement.service', () => ({
  consumeResource: jest.fn(),
  getActiveEntitlementsForUser: jest.fn(async () => ({
    features: { 'feature.vendor_leads': true },
  })),
  getUsersWithFeatureAll: jest.fn(async () => []),
}));
jest.mock('../audit.service', () => ({ AuditService: { log: jest.fn() } }));
jest.mock('../../ingest/geo/india-places', () => ({ resolveIndiaPlace: jest.fn(() => null) }));
jest.mock('../../ingest/geo/india-districts', () => ({
  districtOf: jest.fn(() => null),
  placeLevelOf: jest.fn(() => ({ level: 'city' })),
  placeNamesWithin: jest.fn(() => []),
}));

import {
  createOrUpdateProfile,
  getPublicVendorBySlug,
  listPublicVendors,
  sendLeadToVendor,
  setPublicFlag,
} from '../vendor.service';

const OWNER = 'owner-1';
const INPUT = {
  businessName: 'Example Staffing',
  contactEmail: 'hello@example.com',
  contactPhone: '+919000000000',
  services: ['Permanent staffing'],
  locations: ['Pune'],
};
/** The filter every listed lookup must carry */
const VERIFIED_COMPANY = { user: { companyProfile: { is: { isVerified: true } } } };

function companyIs(verified: boolean | null) {
  prisma.companyProfile.findUnique.mockResolvedValue(
    verified === null ? null : { isVerified: verified }
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.vendorProfile.create.mockImplementation(async ({ data }: { data: object }) => ({
    id: 'vp-1',
    ...data,
  }));
  prisma.vendorProfile.update.mockImplementation(async ({ data }: { data: object }) => ({
    id: 'vp-1',
    ...data,
  }));
  prisma.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
});

describe('creating a vendor profile', () => {
  it('is refused for a company that is not verified', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    companyIs(false);
    await expect(createOrUpdateProfile(OWNER, INPUT)).rejects.toMatchObject({
      statusCode: 403,
      code: 'COMPANY_NOT_VERIFIED',
    });
    expect(prisma.vendorProfile.create).not.toHaveBeenCalled();
  });

  it('is refused without a company, asking for one to be set up and verified', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    companyIs(null);
    await expect(createOrUpdateProfile(OWNER, INPUT)).rejects.toThrow(
      'Set up and verify your company'
    );
    expect(prisma.vendorProfile.create).not.toHaveBeenCalled();
  });

  it('goes ahead for a verified company', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    companyIs(true);
    await createOrUpdateProfile(OWNER, INPUT);
    expect(prisma.vendorProfile.create).toHaveBeenCalledTimes(1);
  });

  it('goes ahead for staff, who skip the rule', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue(null);
    companyIs(null);
    await createOrUpdateProfile(OWNER, INPUT, { skipCompanyCheck: true });
    expect(prisma.vendorProfile.create).toHaveBeenCalledTimes(1);
  });

  it('still lets a company edit the profile it has, verified or not', async () => {
    prisma.vendorProfile.findUnique.mockResolvedValue({ id: 'vp-1', userId: OWNER });
    companyIs(false);
    await createOrUpdateProfile(OWNER, { ...INPUT, businessName: 'Renamed Staffing' });
    expect(prisma.vendorProfile.update).toHaveBeenCalledTimes(1);
    expect(prisma.vendorProfile.create).not.toHaveBeenCalled();
  });
});

describe('switching a vendor profile on', () => {
  beforeEach(() => {
    prisma.vendorProfile.findUnique.mockResolvedValue({
      id: 'vp-1',
      userId: OWNER,
      hiddenByAdminAt: null,
    });
  });

  it('is refused for a company that is not verified', async () => {
    companyIs(false);
    await expect(setPublicFlag(OWNER, true)).rejects.toMatchObject({
      code: 'COMPANY_NOT_VERIFIED',
    });
    expect(prisma.vendorProfile.update).not.toHaveBeenCalled();
  });

  it('is allowed for a verified company', async () => {
    companyIs(true);
    await setPublicFlag(OWNER, true);
    expect(prisma.vendorProfile.update).toHaveBeenCalledTimes(1);
  });

  it('switching it off is always allowed', async () => {
    companyIs(false);
    await setPublicFlag(OWNER, false);
    expect(prisma.vendorProfile.update).toHaveBeenCalledTimes(1);
  });
});

describe('who is listed', () => {
  beforeEach(() => {
    // Every vendor holds the plan, so the company check decides
    prisma.entitlement.findMany.mockResolvedValue([{ userId: 'vendor-user' }]);
  });

  it('the directory lists only verified companies', async () => {
    prisma.vendorProfile.findMany.mockResolvedValue([]);
    prisma.vendorProfile.count.mockResolvedValue(0);
    await listPublicVendors();
    expect(prisma.vendorProfile.findMany.mock.calls[0][0].where).toMatchObject({
      isPublic: true,
      hiddenByAdminAt: null,
      ...VERIFIED_COMPANY,
    });
  });

  it('a profile page is found only when listed (company verified)', async () => {
    prisma.vendorProfile.findFirst.mockResolvedValue(null);
    await expect(getPublicVendorBySlug('example-staffing')).rejects.toThrow('Vendor not found');
    expect(prisma.vendorProfile.findFirst.mock.calls[0][0].where).toMatchObject({
      slug: 'example-staffing',
      ...VERIFIED_COMPANY,
    });
  });

  it('a request can be sent only to a listed vendor (company verified)', async () => {
    prisma.vendorProfile.findFirst.mockResolvedValue(null);
    await expect(
      sendLeadToVendor({
        vendorSlug: 'example-staffing',
        employerUserId: 'employer-1',
        requirementText: 'We need ten customer support executives in Pune.',
        contactEmail: 'hr@example.org',
      })
    ).rejects.toThrow('Vendor not found');
    expect(prisma.vendorProfile.findFirst.mock.calls[0][0].where).toMatchObject({
      slug: 'example-staffing',
      ...VERIFIED_COMPANY,
    });
    expect(prisma.vendorLead.create).not.toHaveBeenCalled();
  });
});
