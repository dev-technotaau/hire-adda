/**
 * The curated job pages a job is on (services/job-curated-pages.ts, 5 Dec
 * 2026): read from the job itself, only where the search's own rule is exact,
 * and only pages worth indexing.
 */
const findListings = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: { curatedListing: { findMany: (...args: unknown[]) => findListings(...args) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../landing-catalogue.service', () => ({
  landingWorthIndexing: (count: number | null, total: number | null) =>
    count === null || (count >= 1 && !(total !== null && total >= 50 && count >= total * 0.9)),
}));

import { CuratedType } from '@prisma/client';
import {
  curatedJobPath,
  curatedPagesOfJob,
  forgetCuratedPagesHeld,
  presetListsJob,
  type JobCuratedFacts,
} from '../job-curated-pages';

const salesJob: JobCuratedFacts = {
  title: 'Area Sales Manager - Home Loans',
  functionalArea: 'SALES',
  experienceLevel: 'MID',
  educationRequired: 'GRADUATE',
  specificDegrees: ['BCOM'],
  workMode: 'ON_SITE',
  type: 'FULL_TIME',
  jobTypeKnown: true,
  shiftType: 'DAY',
  isWalkIn: true,
  department: 'Sales & Business Development',
  postedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  companyIsVerified: true,
};

describe('whether a saved filter lists a job', () => {
  it('reads exact keys from the job', () => {
    expect(presetListsJob({ functionalArea: ['SALES', 'MARKETING'] }, salesJob)).toBe(true);
    expect(presetListsJob({ functionalArea: ['HR'] }, salesJob)).toBe(false);
    expect(presetListsJob({ specificDegrees: ['BCOM'] }, salesJob)).toBe(true);
    expect(presetListsJob({ isWalkIn: true }, salesJob)).toBe(true);
    expect(presetListsJob({ isVerified: true }, salesJob)).toBe(true);
    expect(presetListsJob({ workMode: 'REMOTE' }, salesJob)).toBe(false);
    expect(presetListsJob({ postedWithinDays: 7, sortBy: 'date' }, salesJob)).toBe(true);
    expect(presetListsJob({ postedWithinDays: 1 }, salesJob)).toBe(false);
  });

  it('matches title words as the search does, whole words and a plural', () => {
    expect(presetListsJob({ titles: ['sales manager'] }, salesJob)).toBe(true);
    expect(presetListsJob({ titles: ['sales managers'] }, salesJob)).toBe(false);
    expect(presetListsJob({ titles: ['home loan'] }, salesJob)).toBe(true);
    expect(presetListsJob({ titles: ['ales'] }, salesJob)).toBe(false);
    expect(
      presetListsJob({ titles: ['driver'], titlesNot: ['bus'] }, { title: 'Bus Driver' })
    ).toBe(false);
    expect(
      presetListsJob({ anyOf: [{ functionalArea: ['HR'] }, { titles: ['sales'] }] }, salesJob)
    ).toBe(true);
  });

  it('counts no job-type page for a job whose source states no type', () => {
    expect(presetListsJob({ jobType: 'FULL_TIME' }, salesJob)).toBe(true);
    expect(presetListsJob({ jobType: 'FULL_TIME' }, { ...salesJob, jobTypeKnown: false })).toBe(
      false
    );
  });

  it('reads a department by its start, as the search does', () => {
    expect(presetListsJob({ department: 'Sales' }, salesJob)).toBe(true);
    expect(presetListsJob({ department: 'sales' }, salesJob)).toBe(false);
  });

  it('claims nothing it can’t tell, and nothing for an empty or no-data page', () => {
    expect(presetListsJob({ salaryMin: 1_500_000 }, salesJob)).toBeNull();
    expect(presetListsJob({ functionalArea: ['SALES'], location: 'Pune' }, salesJob)).toBeNull();
    expect(presetListsJob({ functionalArea: ['HR'], salaryMin: 1 }, salesJob)).toBe(false);
    expect(presetListsJob({ sortBy: 'date' }, salesJob)).toBeNull();
    expect(presetListsJob({ noData: true }, salesJob)).toBe(false);
  });
});

describe('a curated page’s address', () => {
  it('is the one the frontend gives it', () => {
    expect(curatedJobPath(CuratedType.JOB_CATEGORY, 'it-jobs')).toBe('/jobs/category/it');
    expect(curatedJobPath(CuratedType.JOB_DEPARTMENT, 'dept-finance-jobs')).toBe(
      '/jobs/department/finance'
    );
    expect(curatedJobPath(CuratedType.JOB_QUALIFICATION, 'btech-jobs')).toBe(
      '/jobs/qualification/btech'
    );
    expect(curatedJobPath(CuratedType.JOB_COLLECTION, 'entry-level-jobs')).toBe(
      '/jobs/collection/entry-level-jobs'
    );
    expect(curatedJobPath(CuratedType.JOB_DEMAND, 'walk-in-jobs')).toBe('/jobs/walk-in-jobs');
  });
});

describe('the curated pages a job is on', () => {
  beforeEach(() => {
    forgetCuratedPagesHeld();
    findListings.mockResolvedValue([
      {
        slug: 'sales-jobs',
        type: CuratedType.JOB_CATEGORY,
        label: 'Sales Jobs',
        filterPreset: { functionalArea: ['SALES'] },
      },
      {
        slug: 'dept-sales-jobs',
        type: CuratedType.JOB_DEPARTMENT,
        label: 'Sales Department',
        filterPreset: { functionalArea: ['SALES'], canonical: '/jobs/category/sales' },
      },
      {
        slug: 'walk-in-jobs',
        type: CuratedType.JOB_DEMAND,
        label: 'Walk-in Jobs',
        filterPreset: { isWalkIn: true },
      },
      {
        slug: 'full-time',
        type: CuratedType.JOB_DEMAND,
        label: 'Full Time Jobs',
        filterPreset: { jobType: 'FULL_TIME' },
      },
      {
        slug: 'hr-jobs',
        type: CuratedType.JOB_CATEGORY,
        label: 'HR Jobs',
        filterPreset: { functionalArea: ['HR'] },
      },
      {
        slug: 'well-paid-jobs',
        type: CuratedType.JOB_COLLECTION,
        label: 'Well Paid Jobs',
        filterPreset: { salaryMin: 1_500_000 },
      },
    ]);
  });

  it('lists the pages it’s on once each, without one that lists nearly every job', async () => {
    const counts: Record<string, number> = {
      'sales-jobs': 40,
      'dept-sales-jobs': 40,
      'walk-in-jobs': 12,
      'full-time': 98,
    };
    const pages = await curatedPagesOfJob(salesJob, {
      count: async (slug) => counts[slug] ?? 0,
      everyJob: async () => 100,
    });
    expect(pages).toEqual([
      {
        slug: 'sales-jobs',
        type: CuratedType.JOB_CATEGORY,
        role: 'sales',
        path: '/jobs/category/sales',
        label: 'Sales Jobs',
        about: 'functionalArea',
      },
      {
        slug: 'walk-in-jobs',
        type: CuratedType.JOB_DEMAND,
        role: 'walk-in',
        path: '/jobs/walk-in-jobs',
        label: 'Walk-in Jobs',
        about: null,
      },
    ]);
  });

  it('lists none when the pages can’t be read', async () => {
    findListings.mockRejectedValue(new Error('down'));
    await expect(
      curatedPagesOfJob(salesJob, { count: async () => 1, everyJob: async () => 100 })
    ).resolves.toEqual([]);
  });
});
