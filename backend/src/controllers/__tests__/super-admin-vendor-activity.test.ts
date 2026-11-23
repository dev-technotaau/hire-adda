/**
 * The super-admin vendor activity handlers (22 Nov 2026) read their filters
 * from the query string: a value outside the known ones is a 400, never a
 * silently wider list.
 */
import type { NextFunction, Request, Response } from 'express';

const listVendorRequests = jest.fn();
const listVendorConnects = jest.fn();
const getEmployerVendorActivity = jest.fn();

jest.mock('../../services/super-admin-vendor-activity.service', () => ({
  CONNECT_SOURCES: ['MARKETPLACE', 'JOB_BOARD', 'BACKFILL'],
  listVendorRequests: (...a: unknown[]) => listVendorRequests(...a),
  listVendorConnects: (...a: unknown[]) => listVendorConnects(...a),
  getEmployerVendorActivity: (...a: unknown[]) => getEmployerVendorActivity(...a),
}));
jest.mock('../../services/super-admin-team-vendor.service', () => ({}));
jest.mock('../../middleware/require-permission', () => ({ hasPermission: jest.fn() }));

import {
  activityConnects,
  activityRequests,
  employerActivity,
} from '../super-admin-vendors.controller';

function call(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  query: Record<string, string> = {},
  params: Record<string, string> = {}
) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  return handler({ query, params } as unknown as Request, res as unknown as Response, next).then(
    () => ({ res, next })
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  listVendorRequests.mockResolvedValue({ items: [] });
  listVendorConnects.mockResolvedValue({ items: [] });
  getEmployerVendorActivity.mockResolvedValue({ company: null });
});

describe('activityRequests', () => {
  it('passes the filters on, trimmed, with day bounds as dates', async () => {
    const { res, next } = await call(activityRequests, {
      q: '  java  ',
      status: 'ACCEPTED',
      followUp: 'WAITING',
      vendorProfileId: 'vp-1',
      companyId: 'co-1',
      from: '2026-11-01T00:00:00+05:30',
      sortBy: 'sent',
      sortOrder: 'desc',
      page: '2',
      limit: '50',
    });
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    const args = listVendorRequests.mock.calls[0][0];
    expect(args).toMatchObject({
      q: 'java',
      status: 'ACCEPTED',
      followUp: 'WAITING',
      vendorProfileId: 'vp-1',
      companyId: 'co-1',
      sort: { sortBy: 'sent', sortOrder: 'desc' },
      page: 2,
      limit: 50,
    });
    expect(args.from).toEqual(new Date('2026-10-31T18:30:00.000Z'));
    expect(args.to).toBeUndefined();
  });

  it('refuses a status, follow-up or date it does not know', async () => {
    const wrong: Array<Record<string, string>> = [
      { status: 'LOST' },
      { followUp: 'MAYBE' },
      { from: 'yesterday' },
    ];
    for (const query of wrong) {
      const { next } = await call(activityRequests, query);
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    }
    expect(listVendorRequests).not.toHaveBeenCalled();
  });
});

describe('activityConnects', () => {
  it('passes a known source on and refuses any other', async () => {
    await call(activityConnects, { source: 'JOB_BOARD' });
    expect(listVendorConnects.mock.calls[0][0]).toMatchObject({ source: 'JOB_BOARD' });

    const { next } = await call(activityConnects, { source: 'EMAIL' });
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(listVendorConnects).toHaveBeenCalledTimes(1);
  });
});

describe('employerActivity', () => {
  it("reads the employer's activity by user id", async () => {
    const { res } = await call(employerActivity, {}, { userId: 'owner-1' });
    expect(getEmployerVendorActivity).toHaveBeenCalledWith('owner-1');
    expect(res.json).toHaveBeenCalledWith({ status: 'success', data: { company: null } });
  });
});
