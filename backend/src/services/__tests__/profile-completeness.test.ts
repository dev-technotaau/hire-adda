/**
 * The profile's completion score, version 2 (27 Nov 2026;
 * services/profile-completeness.ts): the essentials for each career stage
 * make 100% and the extras never hold it back; next steps put the stage
 * first; the old fields (percentage, completed, missing) stay.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import {
  computeProfileCompleteness,
  type CompletenessProfile,
  type CompletenessUser,
} from '../profile-completeness';

const NOW = new Date('2026-11-27T00:00:00Z');

/** A profile with nothing in it */
const empty = (): CompletenessProfile =>
  ({
    experienceLevel: null,
    experienceYears: 0,
    totalExperienceMonths: null,
    workStatus: null,
    hasCareerBreak: false,
    currentRole: null,
    currentCompany: null,
    currentLocation: null,
    city: null,
    phone: null,
    headline: null,
    bio: null,
    profileImage: null,
    skills: [],
    itSkills: null,
    skillsWithProficiency: null,
    education: null,
    experience: null,
    projects: null,
    certifications: null,
    awards: null,
    courses: null,
    testScores: null,
    volunteerExperience: null,
    publications: null,
    patents: null,
    professionalMemberships: null,
    references: null,
    languageProficiency: null,
    languages: [],
    interests: [],
    hobbies: [],
    resume: null,
    generatedResumeUrl: null,
    preferredJobType: [],
    preferredWorkMode: [],
    preferredRoleCategories: [],
    preferredIndustries: [],
    preferredLocations: [],
    expectedSalaryMin: null,
    expectedSalaryMax: null,
    noticePeriod: null,
    linkedinProfile: null,
    githubProfile: null,
    portfolioUrl: null,
    stackOverflowProfile: null,
    twitterProfile: null,
    personalBlogUrl: null,
    dribbbleProfile: null,
    behanceProfile: null,
    mediumProfile: null,
    youtubeChannel: null,
    passportNumber: null,
    hasDrivingLicense: false,
    visaStatus: null,
    workPermitStatus: null,
  }) as unknown as CompletenessProfile;

const user: CompletenessUser = { firstName: 'Asha', lastName: 'Verma', mobileNumber: '9800000000' };

/** Everything a fresher's profile needs, and no extras */
const fresher = (): CompletenessProfile =>
  ({
    ...empty(),
    experienceLevel: 'FRESHER',
    workStatus: 'STUDENT',
    currentLocation: 'Pune',
    headline: 'B.Com student, Tally and GST',
    bio: 'Final-year B.Com student looking for an accounts role.',
    skills: ['Tally', 'GST', 'Excel'],
    education: [{ institution: 'Pune University', degree: 'B.Com', endDate: '2027-05' }],
    certifications: [{ name: 'Tally Prime' }],
    generatedResumeUrl: 'https://files.example/resume.pdf',
    preferredJobType: ['FULL_TIME'],
  }) as unknown as CompletenessProfile;

/** Everything an employed, experienced profile needs, and no extras */
const experienced = (): CompletenessProfile =>
  ({
    ...empty(),
    experienceLevel: 'MID',
    experienceYears: 4,
    workStatus: 'EMPLOYED',
    currentRole: 'Analyst',
    currentCompany: 'Now Co',
    currentLocation: 'Pune',
    headline: 'Data analyst, 4 years in retail',
    bio: 'I build the dashboards store managers use every week.',
    skills: ['SQL', 'Python', 'Power BI'],
    education: [{ institution: 'Pune University', degree: 'B.Sc.' }],
    experience: [{ company: 'Now Co', role: 'Analyst', startDate: '2021-04', isCurrent: true }],
    resume: 'https://files.example/cv.pdf',
    expectedSalaryMin: 900000,
    noticePeriod: 'THIRTY_DAYS',
    preferredWorkMode: ['HYBRID'],
  }) as unknown as CompletenessProfile;

const score = (p: CompletenessProfile, u: CompletenessUser = user) =>
  computeProfileCompleteness(p, u, NOW);

describe('profile score v2: 100% is reachable', () => {
  it('a fresher reaches 100% with the essentials alone, no extras', () => {
    const r = score(fresher());
    expect(r.version).toBe(2);
    expect(r.percentage).toBe(100);
    expect(r.missing).toEqual([]);
    expect(r.stage).toMatchObject({ stage: 'FRESHER', detail: 'STUDENT', set: true });
    // Never asked: jobs, notice period, a passport or references
    expect(r.essentials.map((e) => e.key)).not.toEqual(
      expect.arrayContaining(['workHistory', 'notice', 'documents', 'references'])
    );
    expect(r.extras.done).toBeLessThan(r.extras.total);
  });

  it('an experienced candidate reaches 100% with the essentials alone', () => {
    const r = score(experienced());
    expect(r.percentage).toBe(100);
    expect(r.stage.stage).toBe('EXPERIENCED');
  });

  it('weights each stage’s essentials to exactly 100', () => {
    for (const p of [fresher(), experienced(), { ...experienced(), workStatus: 'UNEMPLOYED' }]) {
      const r = score(p as CompletenessProfile);
      expect(r.essentials.reduce((a, e) => a + (e.weight ?? 0), 0)).toBe(100);
    }
  });

  it('counts the same twelve extras for every stage', () => {
    expect(score(fresher()).extras.total).toBe(12);
    expect(score(experienced()).extras.total).toBe(12);
  });
});

describe('profile score v2: what each stage asks', () => {
  it('asks a fresher for a passing year, a resume and one piece of proof', () => {
    const p = {
      ...fresher(),
      education: [{ institution: 'Pune University', degree: 'B.Com' }],
      certifications: null,
      generatedResumeUrl: null,
    } as unknown as CompletenessProfile;
    const missing = score(p)
      .essentials.filter((e) => !e.done)
      .map((e) => e.key);
    expect(missing).toEqual(['education', 'resume', 'proof']);
  });

  it('counts a fresher’s internship, project or certification as proof', () => {
    const base = { ...fresher(), certifications: null } as unknown as CompletenessProfile;
    const proof = (p: Partial<CompletenessProfile>) =>
      score({ ...base, ...p } as CompletenessProfile).essentials.find((e) => e.key === 'proof')
        ?.done;
    expect(proof({})).toBe(false);
    expect(proof({ projects: [{ name: 'GST calculator' }] } as never)).toBe(true);
    expect(proof({ experience: [{ company: 'CA firm', role: 'Audit Intern' }] } as never)).toBe(
      true
    );
  });

  it('asks the notice period only of someone employed', () => {
    const keys = (p: CompletenessProfile) => score(p).essentials.map((e) => e.key);
    expect(keys(experienced())).toContain('notice');
    expect(
      keys({ ...experienced(), workStatus: 'UNEMPLOYED' } as unknown as CompletenessProfile)
    ).not.toContain('notice');
  });

  it('wants the current role and company only while employed', () => {
    const p = {
      ...experienced(),
      workStatus: 'UNEMPLOYED',
      currentRole: null,
      currentCompany: null,
    } as unknown as CompletenessProfile;
    expect(score(p).essentials.find((e) => e.key === 'status')?.done).toBe(true);
    const employed = { ...p, workStatus: 'EMPLOYED' } as unknown as CompletenessProfile;
    expect(score(employed).essentials.find((e) => e.key === 'status')?.done).toBe(false);
  });

  it('needs at least three skills, counted once across every list', () => {
    const p = {
      ...experienced(),
      skills: ['SQL'],
      itSkills: [{ technology: 'sql' }, { technology: 'Python' }],
    } as unknown as CompletenessProfile;
    expect(score(p).essentials.find((e) => e.key === 'skills')).toMatchObject({
      done: false,
      action: 'Add 1 more skill',
    });
  });

  it('takes a phone from the account when the profile has none', () => {
    const p = { ...fresher(), phone: null } as unknown as CompletenessProfile;
    expect(score(p).essentials.find((e) => e.key === 'namePhone')?.done).toBe(true);
    expect(
      score(p, { ...user, mobileNumber: null }).essentials.find((e) => e.key === 'namePhone')?.done
    ).toBe(false);
  });
});

describe('profile score v2: next steps', () => {
  it('asks a profile without a stage to choose one, first', () => {
    const r = score({ ...fresher(), experienceLevel: null } as unknown as CompletenessProfile);
    expect(r.stage.set).toBe(false);
    expect(r.nextSteps[0]).toMatchObject({ key: 'stage', kind: 'stage', focus: 'career-stage' });
  });

  it('puts a contradiction before anything else', () => {
    const r = score({ ...fresher(), workStatus: 'EMPLOYED' } as unknown as CompletenessProfile);
    expect(r.nextSteps[0]).toMatchObject({ key: 'conflict:FRESHER_EMPLOYED', kind: 'stage' });
  });

  it('suggests extras once the essentials are done, at most three steps', () => {
    const r = score(fresher());
    expect(r.nextSteps.length).toBeLessThanOrEqual(3);
    expect(r.nextSteps.every((s) => s.kind === 'extra')).toBe(true);
  });

  it('asks an experienced candidate with years but no jobs for the jobs, first', () => {
    const p = { ...experienced(), experience: [] } as unknown as CompletenessProfile;
    expect(score(p).nextSteps[0]).toMatchObject({
      key: 'workHistory',
      kind: 'essential',
      action: 'Add the jobs your experience comes from, with their dates',
    });
  });
});

describe('profile score v2: the old fields', () => {
  it('keeps percentage, completed and missing, by label', () => {
    const r = score({ ...fresher(), headline: null } as unknown as CompletenessProfile);
    expect(r.percentage).toBe(90);
    expect(r.missing).toEqual(['Headline']);
    expect(r.completed).toContain('A resume');
  });
});
