/**
 * Candidate Premium's stage alerts (STAGE-FEATURES.md H1–H3): an alert with
 * their filters runs only for a holder of the plan, and only with what makes
 * it one (their notice period, degree or place), never as "every job".
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../entitlement.service', () => ({ getUsersWithFeature: jest.fn() }));
jest.mock('../stage-insights.service', () => ({
  stageSearchContext: jest.fn(),
  stageSearchFilters: jest.fn(),
}));

import { getUsersWithFeature } from '../entitlement.service';
import { stageSearchFilters } from '../stage-insights.service';
import { alertSearchFilters, assertAlertFiltersAllowed } from '../stage-alerts.service';

const holds = (yes: boolean) =>
  (getUsersWithFeature as jest.Mock).mockResolvedValue(new Set(yes ? ['u1'] : []));
const resolves = (out: Record<string, unknown>) =>
  (stageSearchFilters as jest.Mock).mockResolvedValue(out);

describe('alertSearchFilters', () => {
  beforeEach(() => jest.clearAllMocks());

  it('holds a stage alert back without the plan', async () => {
    holds(false);
    resolves({ noticeWithin: 'ONE_MONTH' });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { stageAlert: 'NOTICE', noticeMine: 'true' },
      })
    ).toBeNull();
  });

  it('runs a stage alert with the profile’s values for a holder', async () => {
    holds(true);
    resolves({ noticeWithin: 'ONE_MONTH', keyword: 'Data Analyst' });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { stageAlert: 'NOTICE', noticeMine: 'true' },
      })
    ).toEqual({
      stageAlert: 'NOTICE',
      noticeMine: 'true',
      noticeWithin: 'ONE_MONTH',
      keyword: 'Data Analyst',
    });
  });

  it('never runs one without what makes it one', async () => {
    holds(true);
    resolves({ keyword: 'Data Analyst' });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { stageAlert: 'NOTICE', noticeMine: 'true' },
      })
    ).toBeNull();
    resolves({ openTo: { degrees: [] } });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { stageAlert: 'ELIGIBLE', openToMe: 'true' },
      })
    ).toBeNull();
    resolves({ walkInUpcoming: true });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { stageAlert: 'WALK_IN', nearMine: 'true' },
      })
    ).toBeNull();
  });

  it('leaves an ordinary alert as it was, its free filters read', async () => {
    resolves({ fresherFriendly: true });
    expect(
      await alertSearchFilters({
        userId: 'u1',
        filters: { keyword: 'Java', fresherFriendly: 'true' },
      })
    ).toEqual({ keyword: 'Java', fresherFriendly: true });
    expect(getUsersWithFeature).not.toHaveBeenCalled();
  });
});

describe('saving an alert with the stage alerts’ filters', () => {
  it('needs the plan', async () => {
    holds(false);
    await expect(assertAlertFiltersAllowed('u1', { noticeMine: 'true' })).rejects.toMatchObject({
      statusCode: 403,
    });
    holds(true);
    await expect(assertAlertFiltersAllowed('u1', { noticeMine: 'true' })).resolves.toBeUndefined();
    await expect(assertAlertFiltersAllowed('u1', { keyword: 'Java' })).resolves.toBeUndefined();
  });
});
