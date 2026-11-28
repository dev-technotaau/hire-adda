/**
 * The career-stage job filters and a candidate's own terms
 * (docs/candidate-career-stage/STAGE-FEATURES.md F1, E1, H2, H3).
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../search.service', () => ({ searchService: {} }));
jest.mock('../../matching/engine', () => ({ loadCandidate: jest.fn() }));

import {
  atLevelClauses,
  levelFit,
  noticeBucket,
  noticeWithinClause,
  openToClauses,
} from '../stage-job-filters';
import { bandFor, eligibilityOf } from '../stage-insights.service';
import { branchesIn, degreesIn } from '../../ingest/pipeline/requirements';

describe('levelFit (E1)', () => {
  it('reads a job far above, below or at a level, a year either way being no mismatch', () => {
    expect(levelFit({ experienceMin: 8, experienceMax: 12 }, 4)).toBe('ABOVE');
    expect(levelFit({ experienceMin: 5, experienceMax: 8 }, 4)).toBe('FITS');
    expect(levelFit({ experienceMin: 0, experienceMax: 2 }, 6)).toBe('BELOW');
    expect(levelFit({ experienceMin: 0, experienceMax: 3 }, 4)).toBe('FITS');
    expect(levelFit({ experienceMin: 2, experienceMax: null }, 0)).toBe('ABOVE');
  });

  it('says nothing for a job whose experience is unknown', () => {
    expect(
      levelFit({ experienceMin: 0, experienceMax: null, experienceKnown: false }, 5)
    ).toBeNull();
  });

  it('builds the matching search clauses', () => {
    const c = atLevelClauses(4);
    expect(c.filter[0]).toEqual({ range: { experienceMin: { lte: 5 } } });
    expect(JSON.stringify(c.filter[1])).toContain('"gte":3');
    expect(c.mustNot).toEqual([{ term: { experienceKnown: false } }]);
  });
});

describe('notice periods (H2)', () => {
  it('reads a candidate’s notice in the jobs’ terms', () => {
    expect(noticeBucket({ noticePeriod: 'THIRTY_DAYS' })).toBe('ONE_MONTH');
    expect(noticeBucket({ noticePeriod: 'MORE_THAN_NINETY_DAYS' })).toBe('THREE_MONTHS');
    expect(noticeBucket({ noticePeriod: null })).toBeNull();
  });

  it('counts the days left of a notice being served', () => {
    const now = new Date('2026-11-27T10:00:00Z');
    expect(
      noticeBucket({
        noticePeriod: 'NINETY_DAYS',
        servingNoticePeriod: true,
        lastWorkingDay: '2026-12-10',
        now,
      })
    ).toBe('FIFTEEN_DAYS');
    expect(noticeBucket({ servingNoticePeriod: true, lastWorkingDay: '2026-11-20', now })).toBe(
      'IMMEDIATE'
    );
  });

  it('accepts jobs that take this notice, a longer one, or negotiable', () => {
    expect(noticeWithinClause('ONE_MONTH')).toEqual({
      terms: {
        noticePeriodPreference: ['ONE_MONTH', 'TWO_MONTHS', 'THREE_MONTHS', 'NEGOTIABLE'],
      },
    });
  });
});

describe('open to me (H3)', () => {
  it('needs the job to state at least one of the candidate’s terms', () => {
    expect(openToClauses({})).toEqual([]);
    const c = openToClauses({ batch: 2026, degrees: ['BTECH_BE', 'ANY_GRADUATE'] });
    expect(c).toHaveLength(3);
    expect(JSON.stringify(c[2])).toContain('"exists":{"field":"eligibleBatches"}');
  });

  it('reads a candidate’s degree and field as jobs write them', () => {
    expect(degreesIn('B.Tech')).toEqual(['BTECH_BE']);
    expect(degreesIn('BE')).toEqual(['BTECH_BE']);
    expect(degreesIn('Bachelor of Commerce')).toEqual(['BCOM']);
    expect(degreesIn('MBA')).toEqual(['MBA_PGDM']);
    expect(degreesIn('12th')).toEqual([]);
    expect(branchesIn('CSE')).toEqual(['Computer Science']);
    expect(branchesIn('Computer Science and Engineering')).toEqual(['Computer Science']);
    expect(branchesIn('Electronics & Communication')).toEqual(['Electronics & Communication']);
  });

  it('adds any graduate for a degree, never for a diploma alone', () => {
    const graduate = eligibilityOf(
      { education: [{ degree: 'B.Tech', field: 'Information Technology' }] },
      2026
    );
    expect(graduate).toEqual({
      batch: 2026,
      degrees: ['BTECH_BE', 'ANY_GRADUATE'],
      branches: ['Information Technology'],
    });
    const diploma = eligibilityOf(
      { education: [{ degree: 'Diploma in Mechanical Engineering', field: 'Mechanical' }] },
      2025
    );
    expect(diploma.degrees).toEqual(['DIPLOMA_ENGINEERING']);
    const pg = eligibilityOf({ education: [{ degree: 'MBA', specialization: 'Finance' }] }, 2024);
    expect(pg.degrees).toEqual(['MBA_PGDM', 'ANY_GRADUATE', 'ANY_POSTGRADUATE']);
    expect(pg.branches).toEqual(['Finance']);
  });
});

describe('bands for the experienced skills card (E3)', () => {
  it('groups years', () => {
    expect(bandFor(1.5).label).toBe('JUNIOR');
    expect(bandFor(4).label).toBe('MID');
    expect(bandFor(7).label).toBe('SENIOR');
    expect(bandFor(14)).toEqual({ label: 'LEAD', min: 10, max: null });
  });
});

describe('stage alerts (H1–H3 Premium)', () => {
  // Loaded here: the module reads the entitlement service only when asked
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { usesStageAlertFilters, stageAlertKindOf } = require('../stage-alerts.service');

  it('knows an alert that uses the stage alerts’ filters, however it was saved', () => {
    expect(usesStageAlertFilters({ stageAlert: 'WALK_IN' })).toBe(true);
    expect(usesStageAlertFilters({ noticeMine: 'true', keyword: 'Analyst' })).toBe(true);
    expect(usesStageAlertFilters({ openToMe: true })).toBe(true);
    expect(usesStageAlertFilters({ walkInUpcoming: 'true' })).toBe(true);
    expect(usesStageAlertFilters({ fresherFriendly: 'true', isWalkIn: 'true' })).toBe(false);
    expect(usesStageAlertFilters({ noticeMine: 'false' })).toBe(false);
  });

  it('reads the kind of a stage alert', () => {
    expect(stageAlertKindOf({ stageAlert: 'NOTICE' })).toBe('NOTICE');
    expect(stageAlertKindOf({ stageAlert: 'SOMETHING' })).toBeNull();
    expect(stageAlertKindOf(null)).toBeNull();
  });
});
