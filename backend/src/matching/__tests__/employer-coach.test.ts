/**
 * The employer side of the match coach (20 Nov 2026): an applicant's
 * breakdown (checklist in the employer's words, verdict, the one change to
 * the job that lifts them), the job coach over a talent pool (bands, what
 * rules people out, changes scored over the pool, the market), close fits,
 * and a job's hiring priorities, which order lists and never the score.
 */
import type { CandidateFeatures, JobFeatures, Place } from '../features';
import {
  analyseJobPool,
  applicantBreakdown,
  breakdownPreview,
  closeFitChange,
  jobCoachPreview,
  meetsMustHaves,
} from '../employer-coach';
import {
  cleanHiringPriorities,
  hiringPriorityBoost,
  hiringPriorityValue,
} from '../hiring-priorities';
import { scoreMatch } from '../score';
import { skillKey } from '../vocabulary';

const place = (city: string, state: string, lat: number, lon: number): Place => ({
  city,
  state,
  lat,
  lon,
  label: city,
});
const BENGALURU = place('Bengaluru', 'Karnataka', 12.9716, 77.5946);
const DELHI = place('Delhi', 'Delhi', 28.6139, 77.209);
const PUNE = place('Pune', 'Maharashtra', 18.5204, 73.8567);

const skills = (...names: string[]) =>
  names.map((name) => ({ key: skillKey(name), name, strength: 0.9 }));
const asked = (...names: string[]) => names.map((name) => ({ key: skillKey(name), name }));

function candidate(over: Partial<CandidateFeatures> = {}): CandidateFeatures {
  return {
    userId: 'u1',
    profileId: 'p1',
    roles: [{ text: 'HR Executive', weight: 1, desired: true }],
    skills: skills('Recruitment', 'Onboarding', 'Payroll', 'MS Excel'),
    years: 3,
    level: 'MID',
    currentPlace: BENGALURU,
    preferredPlaces: [],
    anywhere: false,
    willingToRelocate: false,
    expectedAnnual: null,
    jobTypes: [],
    workModes: [],
    shift: null,
    areas: ['HR'],
    industries: [],
    educationRank: null,
    degree: null,
    notice: null,
    languages: [],
    drivingLicense: null,
    blockedCompanies: [],
    ...over,
  };
}

function job(over: Partial<JobFeatures> = {}): JobFeatures {
  return {
    id: 'j1',
    title: 'HR Executive',
    titleExtras: [],
    skills: asked('Recruitment', 'Payroll', 'HRMS'),
    niceSkills: [],
    places: [BENGALURU],
    remote: false,
    workMode: null,
    anyPlace: false,
    expMin: 2,
    expMax: 5,
    level: null,
    salaryMin: null,
    salaryMax: null,
    salaryShown: true,
    type: null,
    area: 'HR',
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
    companyId: 'co1',
    companyName: 'Acme',
    paidTier: 0,
    ...over,
  };
}

describe('applicantBreakdown', () => {
  it('checks every requirement in the employer’s words and shortlists a strong fit', () => {
    const b = applicantBreakdown(
      candidate({ skills: skills('Recruitment', 'Payroll', 'HRMS', 'Onboarding') }),
      job()
    );
    expect(b.score).toBeGreaterThanOrEqual(70);
    expect(b.verdict.kind).toBe('SHORTLIST');
    const recruitment = b.checklist.find((c) => c.group === 'skills' && c.label === 'Recruitment');
    expect(recruitment?.status).toBe('met');
    expect(recruitment?.detail).toBe('Lists it');
    const experience = b.checklist.find((c) => c.group === 'experience');
    expect(experience?.detail).toBe('Has 3 years');
    // Never the candidate's words
    expect(b.checklist.some((c) => /\byou\b/i.test(c.detail ?? ''))).toBe(false);
  });

  it('names what they miss, and the one change to the job that lifts them most', () => {
    const b = applicantBreakdown(candidate({ years: 1 }), job({ expMin: 3, expMax: 6 }));
    const experience = b.checklist.find((c) => c.group === 'experience');
    expect(experience?.status).not.toBe('met');
    expect(b.oneChange).not.toBeNull();
    expect(b.oneChange?.kind).toBe('experience');
    expect(b.oneChange?.title).toBe('Accept 1+ years');
    expect(b.oneChange!.projected).toBeGreaterThan(b.score);
  });

  it('says a different line of work is not a fit', () => {
    const b = applicantBreakdown(
      candidate({
        roles: [{ text: 'Java Developer', weight: 1, desired: true }],
        skills: skills('Java', 'Spring Boot', 'SQL'),
        areas: ['IT_SOFTWARE'],
      }),
      job()
    );
    expect(b.verdict.kind).toBe('NOT_A_FIT');
    // Far below any cap, so nothing "holds it down": the gaps say why
    expect(b.concerns.length).toBeGreaterThan(0);
  });

  it('gives a plan without it the match, top reasons and main gap only', () => {
    const b = applicantBreakdown(candidate({ years: 1 }), job({ expMin: 3, expMax: 6 }));
    const p = breakdownPreview(b);
    expect(p.score).toBe(b.score);
    expect(p.reasons.length).toBeLessThanOrEqual(3);
    expect(p.gap).toBe(b.concerns[0] ?? null);
    expect(p.checks.met + p.checks.partly + p.checks.missing).toBeLessThanOrEqual(
      b.checklist.length
    );
    expect(p).not.toHaveProperty('checklist');
  });
});

describe('meetsMustHaves and closeFitChange', () => {
  it('reads every must-have skill', () => {
    expect(
      meetsMustHaves(candidate({ skills: skills('Recruitment', 'Payroll', 'HRMS') }), job())
    ).toBe(true);
    expect(meetsMustHaves(candidate(), job())).toBe(false);
    expect(meetsMustHaves(candidate(), job({ skills: [] }))).toBe(false);
  });

  it('finds the change that lifts a close fit to 60% or more', () => {
    // Fits the work, far from the job's place and not moving: held down by location
    const c = candidate({
      currentPlace: DELHI,
      skills: skills('Recruitment', 'Payroll', 'HRMS', 'Onboarding'),
    });
    const j = job({ places: [PUNE] });
    const score = scoreMatch(c, j, { perspective: 'employer' }).score;
    const change = closeFitChange(c, j);
    if (score >= 35 && score < 55) {
      expect(change).not.toBeNull();
      expect(change!.projected).toBeGreaterThanOrEqual(60);
    } else {
      expect(change).toBeNull();
    }
  });
});

describe('analyseJobPool', () => {
  const pool: CandidateFeatures[] = [];
  // Ten who fit the work but have too few years
  for (let i = 0; i < 10; i++) {
    pool.push(
      candidate({
        userId: `short${i}`,
        profileId: `ps${i}`,
        years: 1,
        skills: skills('Recruitment', 'Payroll', 'HRMS'),
      })
    );
  }
  // Four strong fits
  for (let i = 0; i < 4; i++) {
    pool.push(
      candidate({
        userId: `fit${i}`,
        profileId: `pf${i}`,
        years: 4,
        skills: skills('Recruitment', 'Payroll', 'HRMS'),
      })
    );
  }
  const j = job({ expMin: 4, expMax: 7 });
  const { report, closeFits } = analyseJobPool(j, pool, { capped: false });

  it('counts the pool in bands', () => {
    expect(report.pool).toBe(14);
    expect(report.bands.strong).toBeGreaterThanOrEqual(4);
  });

  it('names experience as what rules most people out', () => {
    expect(report.limits[0]?.key).toBe('experience');
    expect(report.limits[0].text).toMatch(/fewer years/);
    expect(report.headline).toMatch(/^What limits this job most/);
  });

  it('scores a wider experience range over the whole pool', () => {
    // The ten held at 55% by the experience cap become strong fits with it
    const wider = report.changes.find((c) => c.kind === 'experience');
    expect(wider).toBeDefined();
    expect(wider!.strongGain).toBeGreaterThanOrEqual(10);
    expect(wider!.title).toBe('Accept 2+ years');
  });

  it('lists close fits with their change, never above the target from below it', () => {
    for (const fit of closeFits) {
      expect(fit.score).toBeGreaterThanOrEqual(35);
      expect(fit.score).toBeLessThan(55);
      expect(fit.projected).toBeGreaterThanOrEqual(60);
    }
    expect(report.closeFits).toBe(closeFits.length);
  });

  it('gives a plan without it the headline and how many changes help', () => {
    const p = jobCoachPreview(report);
    expect(p.headline).toBe(report.headline);
    expect(p.changes).toBe(report.changes.length);
    expect(p).not.toHaveProperty('limits');
  });

  it('notes many must-haves and hidden pay', () => {
    const many = analyseJobPool(
      job({
        skills: asked('A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8', 'I9'),
        salaryMax: 600000,
        salaryShown: false,
      }),
      []
    );
    expect(many.report.notes.some((n) => /9 must-have skills/.test(n))).toBe(true);
    expect(many.report.notes.some((n) => /hidden/.test(n))).toBe(true);
    expect(many.report.headline).toMatch(/Few people/);
  });
});

describe('hiring priorities', () => {
  it('keeps known keys, each once, at most three', () => {
    expect(
      cleanHiringPriorities(['joinSoon', 'nope', 'joinSoon', 'nearby', 'verified', 'mustHaves'])
    ).toEqual(['joinSoon', 'nearby', 'verified']);
    expect(cleanHiringPriorities('joinSoon')).toEqual([]);
  });

  it('reads joining soon from the notice period', () => {
    const j = job();
    const m = scoreMatch(candidate(), j, { perspective: 'employer' });
    expect(hiringPriorityValue('joinSoon', candidate({ notice: 'IMMEDIATE' }), j, m)).toBe(1);
    expect(hiringPriorityValue('joinSoon', candidate({ notice: 'NINETY_DAYS' }), j, m)).toBe(-0.6);
    expect(hiringPriorityValue('joinSoon', candidate(), j, m)).toBe(0);
  });

  it('orders, never scores: the boost leans toward those who do well on them', () => {
    const j = job();
    const soon = candidate({ notice: 'IMMEDIATE' });
    const late = candidate({ notice: 'NINETY_DAYS' });
    const mSoon = scoreMatch(soon, j, { perspective: 'employer' });
    const mLate = scoreMatch(late, j, { perspective: 'employer' });
    expect(hiringPriorityBoost(['joinSoon'], soon, j, mSoon)).toBeGreaterThan(
      hiringPriorityBoost(['joinSoon'], late, j, mLate)
    );
    // The score itself is the same for both (the job sets no notice preference)
    expect(mSoon.score).toBe(mLate.score);
  });

  it('weighs the first priority most', () => {
    const j = job();
    const c = candidate({ notice: 'IMMEDIATE' });
    const m = scoreMatch(c, j, { perspective: 'employer' });
    const first = hiringPriorityBoost(['joinSoon', 'verified'], c, j, m, { verified: false });
    const second = hiringPriorityBoost(['verified', 'joinSoon'], c, j, m, { verified: false });
    expect(first).toBeGreaterThan(second);
  });
});
