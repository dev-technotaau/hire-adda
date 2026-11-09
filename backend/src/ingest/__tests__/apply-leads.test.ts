/**
 * Who applies to external jobs through us (ingest/apply-leads.ts, 9 Nov
 * 2026): a guest's details arrive from the apply form, a candidate's come from
 * their account, anyone else signed in isn't kept, and recording never stops
 * the redirect.
 */
const prisma = {
  user: { findUnique: jest.fn() },
  externalApplyLead: { upsert: jest.fn() },
};

jest.mock('../../config/prisma', () => ({ prisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../privacy', () => ({ hashIp: () => 'ip-hash' }));

import { parseApplyLeadHeader, recordApplyLead } from '../apply-leads';

const header = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

beforeEach(() => {
  jest.clearAllMocks();
  prisma.externalApplyLead.upsert.mockResolvedValue({});
});

describe('the guest form, from the header', () => {
  it('is read and tidied: the email lower-cased, an empty location dropped', () => {
    expect(
      parseApplyLeadHeader(header({ name: '  Asha Rao ', email: 'Asha@Example.COM', location: '' }))
    ).toEqual({ name: 'Asha Rao', email: 'asha@example.com', location: null });
  });

  it('keeps a location given, in any script', () => {
    expect(
      parseApplyLeadHeader(header({ name: 'आशा', email: 'a@b.in', location: 'पुणे' }))
    ).toEqual({ name: 'आशा', email: 'a@b.in', location: 'पुणे' });
  });

  it('is refused when missing, malformed, invalid or too long', () => {
    expect(parseApplyLeadHeader(undefined)).toBeNull();
    expect(parseApplyLeadHeader('not base64 json')).toBeNull();
    expect(parseApplyLeadHeader(header({ name: 'A', email: 'a@b.in' }))).toBeNull();
    expect(parseApplyLeadHeader(header({ name: 'Asha', email: 'nope' }))).toBeNull();
    expect(parseApplyLeadHeader('x'.repeat(2_001))).toBeNull();
  });
});

describe('recording who went through', () => {
  const base = { jobPostId: 'job-1', surface: 'detail', ip: '203.0.113.9' };

  it("keeps a candidate's details from their account and profile, unasked", async () => {
    prisma.user.findUnique.mockResolvedValue({
      role: 'CANDIDATE',
      firstName: 'Ravi',
      lastName: 'Kumar',
      email: 'Ravi@Example.com',
      candidateProfile: { currentLocation: null, city: 'Pune', state: 'Maharashtra' },
    });
    await recordApplyLead({ ...base, userId: 'cand-1', guest: null });
    expect(prisma.externalApplyLead.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { jobPostId_email: { jobPostId: 'job-1', email: 'ravi@example.com' } },
        create: expect.objectContaining({
          kind: 'CANDIDATE',
          userId: 'cand-1',
          name: 'Ravi Kumar',
          location: 'Pune, Maharashtra',
          surface: 'detail',
          ipHash: 'ip-hash',
        }),
      })
    );
  });

  it("keeps a guest's details from the form", async () => {
    await recordApplyLead({
      ...base,
      userId: null,
      guest: { name: 'Asha Rao', email: 'asha@example.com', location: null },
    });
    expect(prisma.externalApplyLead.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ kind: 'GUEST', userId: null, name: 'Asha Rao' }),
        update: expect.objectContaining({ clicks: { increment: 1 } }),
      })
    );
  });

  it('keeps no one for an employer or staff, nor a guest who gave nothing', async () => {
    prisma.user.findUnique.mockResolvedValue({
      role: 'EMPLOYER',
      firstName: 'E',
      lastName: null,
      email: 'e@x.com',
      candidateProfile: null,
    });
    await recordApplyLead({ ...base, userId: 'emp-1', guest: null });
    await recordApplyLead({ ...base, userId: null, guest: null });
    expect(prisma.externalApplyLead.upsert).not.toHaveBeenCalled();
  });

  it('never throws, so the redirect always happens', async () => {
    prisma.externalApplyLead.upsert.mockRejectedValue(new Error('db down'));
    await expect(
      recordApplyLead({
        ...base,
        userId: null,
        guest: { name: 'Asha Rao', email: 'asha@example.com', location: null },
      })
    ).resolves.toBeUndefined();
  });
});
