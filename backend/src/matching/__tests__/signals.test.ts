/**
 * What a candidate has done moves a job in their list (20 Nov 2026): recent
 * searches and apply clicks lift jobs like them, refusals sink them, and a
 * card can say why it's there.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {} }));

import type { JobFeatures } from '../features';
import { NO_SIGNALS, contextReason, rankBoost, type CandidateSignals } from '../signals';
import { roleWords } from '../vocabulary';

function job(over: Partial<JobFeatures> = {}): JobFeatures {
  return {
    id: 'j1',
    title: 'Data Analyst',
    titleExtras: [],
    skills: [],
    niceSkills: [],
    places: [{ city: 'Pune', state: 'Maharashtra', lat: 18.52, lon: 73.85, label: 'Pune' }],
    remote: false,
    workMode: null,
    anyPlace: false,
    expMin: null,
    expMax: null,
    level: null,
    salaryMin: null,
    salaryMax: null,
    salaryShown: true,
    type: null,
    area: null,
    industry: null,
    educationRank: null,
    degrees: [],
    shift: null,
    noticePrefs: [],
    languages: [],
    drivingLicense: null,
    postedAt: null,
    origin: 'NATIVE',
    rankWeight: 1,
    companyId: 'c1',
    companyName: 'Acme',
    paidTier: 0,
    ...over,
  };
}

const signals = (over: Partial<CandidateSignals>): CandidateSignals => ({ ...NO_SIGNALS, ...over });

describe('context signals', () => {
  it('lifts jobs like their recent searches, and in places they searched', () => {
    const base = rankBoost(job(), NO_SIGNALS);
    const searched = signals({
      searched: [{ text: 'data analyst', words: roleWords('data analyst') }],
      searchedPlaces: new Set(['pune']),
    });
    expect(rankBoost(job(), searched)).toBeCloseTo(base + 4.5, 5);
    expect(rankBoost(job({ title: 'Civil Engineer', places: [] }), searched)).toBeCloseTo(
      rankBoost(job({ title: 'Civil Engineer', places: [] }), NO_SIGNALS),
      5
    );
  });

  it('sinks companies and roles they turned down', () => {
    const base = rankBoost(job(), NO_SIGNALS);
    const refused = signals({
      refusedCompanies: new Map([['c1', 2]]),
      refusedTitles: [roleWords('Data Analyst')],
    });
    expect(rankBoost(job(), refused)).toBeLessThan(base - 20);
  });

  it('says why a job is in the list', () => {
    expect(contextReason(job(), signals({ followedCompanies: new Set(['c1']) }))).toBe(
      'From a company you follow'
    );
    expect(
      contextReason(
        job(),
        signals({ searched: [{ text: 'data analyst', words: roleWords('data analyst') }] })
      )
    ).toBe('Like your search “data analyst”');
    expect(
      contextReason(job(), signals({ clickedTitles: [roleWords('Senior Data Analyst')] }))
    ).toBe('Like jobs you looked into');
    expect(contextReason(job(), NO_SIGNALS)).toBeNull();
  });
});
