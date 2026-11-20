/**
 * Candidate Premium's match coach and priorities (20 Nov 2026): the
 * checklist, what holds a score down, the steps with the score each reaches,
 * the verdict, the note, "one step away", "jobs I qualify for", and the
 * order a candidate's priorities give. Hidden pay is never named.
 */
import type { CandidateFeatures, JobFeatures, Place } from '../features';
import { bestOneStep, coachMatch, coachPreview, qualifies } from '../coach';
import { cleanPriorities, priorityBoost } from '../priorities';
import { explainMatch, scoreMatch } from '../score';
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

const skills = (...names: string[]) =>
  names.map((name) => ({ key: skillKey(name), name, strength: 0.9 }));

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
    skills: ['Recruitment', 'Payroll', 'HRMS'].map((name) => ({ key: skillKey(name), name })),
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

describe('explainMatch', () => {
  it('gives the same result as scoreMatch', () => {
    const c = candidate();
    const j = job({ places: [DELHI] });
    expect(explainMatch(c, j).result).toEqual(scoreMatch(c, j));
  });

  it('names the caps that hold the score down', () => {
    const ex = explainMatch(candidate({ currentPlace: DELHI }), job());
    expect(ex.limits.some((l) => l.key === 'location' && l.cap === 50)).toBe(true);
    expect(ex.result.score).toBeLessThanOrEqual(50);
  });
});

describe('coachMatch', () => {
  it('checks each requirement and offers the missing skill with the score it reaches', () => {
    const coach = coachMatch(candidate(), job(), { name: 'Asha Rao' });
    expect(coach.verdict.kind).toBe('APPLY');
    // HRMS is close to the Payroll and Onboarding they list: partly met, named
    const hrms = coach.checklist.find((x) => x.group === 'skills' && x.label === 'HRMS');
    expect(hrms?.status).toBe('partly');
    expect(hrms?.detail).toMatch(/^Close: you list (Payroll|Onboarding)$/);
    const excel = coachMatch(
      candidate(),
      job({ skills: [{ key: skillKey('Tally'), name: 'Tally' }] })
    );
    expect(excel.checklist.find((x) => x.label === 'Tally')?.status).toBe('missing');
    expect(coach.checklist.find((x) => x.label === 'Recruitment')?.status).toBe('met');
    const step = coach.steps.find((s) => s.id === `skill:${skillKey('HRMS')}`);
    expect(step?.kind).toBe('profile');
    expect((step?.projected ?? 0) > coach.score).toBe(true);
    expect(coach.note).toContain('2 of the 3 skills');
    expect(coach.note).toContain('Asha Rao');
  });

  it('explains a blocker and the steps that lift it', () => {
    const coach = coachMatch(candidate({ currentPlace: DELHI }), job());
    expect(coach.blockers[0]?.text).toContain('50% or less');
    const ids = coach.steps.map((s) => s.id);
    expect(ids).toContain('place');
    expect(ids).toContain('relocate');
    // A profile step lifts it past Good: not yet a fit, with the way there
    expect(coach.verdict.kind).toBe('STRETCH');
    expect(coach.bestCase).not.toBeNull();
    expect(coachPreview(coach).steps).toBeGreaterThan(0);
  });

  it('never names pay the employer hides', () => {
    const coach = coachMatch(
      candidate({ expectedAnnual: 800_000 }),
      job({ salaryShown: false, salaryMin: 200_000, salaryMax: 300_000 })
    );
    expect(coach.checklist.find((x) => x.group === 'pay')?.label).toBe('Pay not shown');
    expect(JSON.stringify(coach)).not.toContain('₹');
    expect(coach.steps.some((s) => s.id === 'salary' || s.id === 'gap:pay')).toBe(false);
  });

  it('treats missing experience as a gap with somewhere to look, never a profile edit', () => {
    const coach = coachMatch(candidate(), job({ expMin: 6, expMax: 10 }));
    const gap = coach.steps.find((s) => s.id === 'gap:experience');
    expect(gap?.kind).toBe('gap');
    expect(gap?.projected).toBeNull();
    expect(gap?.action?.href).toContain('experienceLevel=MID');
  });
});

describe('one step away and jobs I qualify for', () => {
  it('finds the one profile step that lifts a job to 60%', () => {
    const c = candidate({ currentPlace: DELHI });
    const step = bestOneStep(c, job());
    expect(step?.kind).toBe('profile');
    expect(step?.projected ?? 0).toBeGreaterThanOrEqual(60);
    expect(bestOneStep(candidate(), job())).toBeNull();
  });

  it('qualifies a strong fit, not one short on experience', () => {
    expect(qualifies(explainMatch(candidate(), job()))).toBe(true);
    expect(qualifies(explainMatch(candidate(), job({ expMin: 6, expMax: 10 })))).toBe(false);
  });
});

describe('priorities', () => {
  it('keeps known priorities once each, three at most', () => {
    expect(cleanPriorities(['remote', 'pay', 'remote', 'bogus', 'fresh', 'skills'])).toEqual([
      'remote',
      'pay',
      'fresh',
    ]);
    expect(cleanPriorities('remote')).toEqual([]);
  });

  it('leans the order toward what matters most, never the score', () => {
    const c = candidate({ workModes: ['REMOTE'] });
    const remote = job({ id: 'r', remote: true, workMode: 'REMOTE' });
    const onSite = job({ id: 'o', workMode: 'ON_SITE' });
    const lean = (j: JobFeatures) => priorityBoost(['remote'], j, scoreMatch(c, j), c);
    expect(lean(remote)).toBeGreaterThan(lean(onSite));
    expect(priorityBoost([], remote, scoreMatch(c, remote), c)).toBe(0);
  });
});
