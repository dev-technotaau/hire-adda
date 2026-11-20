/**
 * The match engine's scoring (19 Nov 2026): absolute scores, unknown parts
 * left out, caps for what rules a job out, and reasons on both sides.
 */
import {
  annualPay,
  candidateFeatures,
  type CandidateFeatures,
  type JobFeatures,
  type Place,
} from '../features';
import { matchLabel, placeCloseness, scoreMatch, titleSimilarity } from '../score';
import { roleWords, skillCredit, skillKey, functionalAreaCode } from '../vocabulary';

const place = (city: string, state: string, lat: number, lon: number): Place => ({
  city,
  state,
  lat,
  lon,
  label: city,
});
const BENGALURU = place('Bengaluru', 'Karnataka', 12.9716, 77.5946);
const PUNE = place('Pune', 'Maharashtra', 18.5204, 73.8567);
const DELHI = place('Delhi', 'Delhi', 28.6139, 77.209);
const GURUGRAM = place('Gurugram', 'Haryana', 28.4595, 77.0266);

function candidate(over: Partial<CandidateFeatures> = {}): CandidateFeatures {
  return {
    userId: 'u1',
    profileId: 'p1',
    roles: [
      { text: 'HR Executive', weight: 1, desired: true },
      { text: 'Talent Acquisition Specialist', weight: 1, desired: true },
    ],
    skills: ['Recruitment', 'Onboarding', 'Payroll', 'MS Excel'].map((name) => ({
      key: skillKey(name),
      name,
      strength: 0.9,
    })),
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
    origin: 'EXTERNAL',
    rankWeight: 0.6,
    companyId: 'c1',
    companyName: 'Acme',
    paidTier: 0,
    ...over,
  };
}

describe('vocabulary', () => {
  it('folds the ways one role is named into one word', () => {
    expect(roleWords('Talent Acquisition Specialist').core).toEqual(['recruitment']);
    expect(roleWords('Sr. Recruiter').core).toEqual(['recruitment']);
    expect(roleWords('Senior Software Engineer').core).toEqual(['software']);
    expect(roleWords('Senior Software Engineer').seniority).toContain('senior');
    expect(roleWords('Customer Care Executive').core).toEqual(['customersupport']);
    expect(roleWords('Business Developer').families).toContain('sales');
    expect(roleWords('Business Developer').families).not.toContain('software');
  });

  it('reads skills by their usual name, without versions', () => {
    expect(skillKey('ReactJS')).toBe(skillKey('React'));
    expect(skillKey('Python 3')).toBe('python');
    expect(skillKey('  ')).toBe('');
  });

  it('gives related skills part credit, and a skill named inside another most of it', () => {
    expect(skillCredit(skillKey('SQL'), skillKey('MySQL'))).toBeCloseTo(0.6, 5);
    expect(skillCredit(skillKey('Excel'), skillKey('Advanced Excel'))).toBeCloseTo(0.9, 5);
    expect(skillCredit(skillKey('Java'), skillKey('JavaScript'))).toBe(0);
  });

  it('reads functional areas from codes and labels', () => {
    expect(functionalAreaCode('FINANCE')).toBe('FINANCE');
    expect(functionalAreaCode('Finance & Accounts')).toBe('FINANCE');
    expect(functionalAreaCode('IT & Software')).toBe('IT_SOFTWARE');
    expect(functionalAreaCode('')).toBeNull();
  });
});

describe('features', () => {
  it('reads pay a year, whatever way it was entered', () => {
    expect(annualPay(600000)).toBe(600000);
    expect(annualPay(25000, 'MONTHLY')).toBe(300000);
    expect(annualPay(6.5)).toBe(650000);
    expect(annualPay(25000)).toBe(300000);
    expect(annualPay(null)).toBeNull();
  });

  it("reads a profile's places, roles and skills", () => {
    const c = candidateFeatures({
      id: 'p',
      userId: 'u',
      headline: null,
      currentRole: 'Recruiter',
      currentDepartment: null,
      currentIndustry: null,
      functionalArea: 'HR',
      preferredRoleCategories: ['HR Executive'],
      experience: null,
      skills: ['ReactJS', 'React'],
      skillsWithProficiency: [{ skill: 'React', proficiency: 'EXPERT' }],
      itSkills: null,
      experienceYears: 2,
      totalExperienceMonths: null,
      experienceLevel: null,
      workStatus: null,
      currentLocation: 'Bangalore',
      city: null,
      state: null,
      latitude: null,
      longitude: null,
      preferredLocations: ['Pune', 'Anywhere'],
      willingToRelocate: true,
      expectedSalaryMin: 500000 as never,
      expectedSalaryMax: null,
      salaryCurrency: 'INR',
      preferredJobType: [],
      preferredWorkMode: [],
      preferredShift: null,
      preferredIndustries: [],
      highestEducationLevel: 'BACHELORS',
      highestDegree: null,
      noticePeriod: null,
      languages: [],
      languageProficiency: null,
      hasDrivingLicense: false,
      drivingLicenseType: null,
      blockedCompanies: [],
      updatedAt: new Date(),
    } as never);
    expect(c.currentPlace?.city).toBe('Bengaluru');
    expect(c.preferredPlaces.map((p) => p.city)).toEqual(['Pune']);
    expect(c.anywhere).toBe(true);
    expect(c.roles[0]).toMatchObject({ text: 'HR Executive', desired: true });
    expect(c.skills).toHaveLength(1);
    expect(c.skills[0].strength).toBe(1);
    expect(c.expectedAnnual).toBe(500000);
    expect(c.areas).toContain('HR');
  });
});

describe('titleSimilarity', () => {
  it('scores the same role high despite extra words, a sibling role in the middle, and other work at 0', () => {
    expect(
      titleSimilarity(roleWords('HR Executive'), roleWords('HR Executive - Payroll'))
    ).toBeGreaterThan(0.8);
    const sibling = titleSimilarity(roleWords('HR Executive'), roleWords('Recruiter'));
    expect(sibling).toBeGreaterThanOrEqual(0.55);
    expect(sibling).toBeLessThan(0.8);
    expect(titleSimilarity(roleWords('HR Executive'), roleWords('Java Developer'))).toBe(0);
  });
});

describe('places', () => {
  it('reads a city and its neighbours as close, other states as far', () => {
    expect(placeCloseness(BENGALURU, BENGALURU)).toBe(1);
    expect(placeCloseness(DELHI, GURUGRAM)).toBeGreaterThanOrEqual(0.9);
    expect(placeCloseness(BENGALURU, PUNE)).toBe(0);
  });
});

describe('scoreMatch', () => {
  it('scores a close fit high, with why', () => {
    const m = scoreMatch(candidate(), job());
    expect(m.score).toBeGreaterThanOrEqual(85);
    expect(m.label).toBe('Excellent');
    expect(m.reasons.join(' ')).toMatch(/target role/);
    expect(m.matchedSkills).toEqual(['Recruitment', 'Payroll']);
    expect(m.missingSkills).toEqual(['HRMS']);
  });

  it('caps another line of work low', () => {
    const m = scoreMatch(
      candidate(),
      job({
        title: 'Java Developer',
        skills: ['Java', 'Spring Boot'].map((name) => ({ key: skillKey(name), name })),
        area: 'IT_SOFTWARE',
      })
    );
    expect(m.score).toBeLessThanOrEqual(35);
    expect(m.label).toBe('Low');
  });

  it("doesn't count what a job leaves unsaid against it", () => {
    const unknownPay = scoreMatch(candidate({ expectedAnnual: 500000 }), job());
    const fairPay = scoreMatch(
      candidate({ expectedAnnual: 500000 }),
      job({ salaryMin: 400000, salaryMax: 600000 })
    );
    expect(Math.abs(fairPay.score - unknownPay.score)).toBeLessThanOrEqual(3);
    expect(unknownPay.dimensions.find((d) => d.key === 'salary')?.score).toBeNull();
  });

  it('caps a job in a city they will not work in', () => {
    const away = scoreMatch(candidate(), job({ places: [PUNE] }));
    expect(away.score).toBeLessThanOrEqual(50);
    expect(away.gaps.join(' ')).toMatch(/Pune/);
    const relocating = scoreMatch(candidate({ willingToRelocate: true }), job({ places: [PUNE] }));
    expect(relocating.score).toBeGreaterThan(away.score);
  });

  it('counts a remote job as in their place', () => {
    const m = scoreMatch(candidate(), job({ places: [PUNE], remote: true, workMode: 'REMOTE' }));
    expect(m.dimensions.find((d) => d.key === 'location')?.score).toBe(1);
  });

  it('caps far too little experience, and an internship for someone after a job', () => {
    expect(
      scoreMatch(candidate({ years: 1 }), job({ expMin: 8, expMax: 12 })).score
    ).toBeLessThanOrEqual(40);
    expect(
      scoreMatch(candidate({ jobTypes: ['FULL_TIME'] }), job({ type: 'INTERNSHIP' })).score
    ).toBeLessThanOrEqual(50);
  });

  it('words the reasons for the employer', () => {
    const m = scoreMatch(candidate(), job(), { perspective: 'employer' });
    expect(m.reasons.join(' ')).toMatch(/Has 2 of 3 skills/);
  });
});

describe('matchLabel', () => {
  it('names the score', () => {
    expect(matchLabel(90)).toBe('Excellent');
    expect(matchLabel(72)).toBe('Strong');
    expect(matchLabel(60)).toBe('Good');
    expect(matchLabel(45)).toBe('Fair');
    expect(matchLabel(20)).toBe('Low');
  });
});
