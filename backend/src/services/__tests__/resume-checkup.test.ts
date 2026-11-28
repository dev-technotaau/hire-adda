/**
 * The resume checkup (25 Nov 2026): every check reads the resume as it
 * prints, freshers are asked for projects rather than jobs, a design's own
 * choices count, and the score and strength move the same way for everyone
 * (services/resume-checkup.ts).
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { resumeDataFromProfile, type ResumeProfile } from '../resume-document';
import { defaultDesign, normalizeDesign, type ResumeDesignSettings } from '../resume-design';
import { entryKey } from '../resume-view';
import {
  nameList,
  notReadyMessage,
  resumeCheckup,
  strengthOf,
  type ResumeCheck,
} from '../resume-checkup';

type Profile = ResumeProfile & { experienceLevel?: string | null };

const checkupOf = (p: Profile, design?: ResumeDesignSettings | null) =>
  resumeCheckup(
    { profile: p, data: resumeDataFromProfile(p, { preferences: true, personal: true }) },
    design
  );

const check = (checks: ResumeCheck[], id: string) => checks.find((c) => c.id === id);
const ids = (checks: ResumeCheck[]) => checks.map((c) => c.id);

/** Everything a strong resume has */
const full: Profile = {
  user: { firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com' },
  experienceLevel: 'MID',
  phone: '+919800000000',
  headline: 'Data analyst, 4 years in retail analytics',
  bio: 'Data analyst with four years in retail analytics. I build the dashboards and forecasts that buyers and store managers use every week, and I like turning messy sales data into plain decisions.',
  currentLocation: 'Pune, Maharashtra',
  linkedinProfile: 'linkedin.com/in/asha',
  githubProfile: 'github.com/asha',
  skills: ['SQL', 'Python', 'Power BI', 'Excel', 'Forecasting', 'Tableau'],
  languageProficiency: [{ language: 'English', proficiency: 'FLUENT' }],
  certifications: [{ name: 'PL-300', issuer: 'Microsoft' }],
  awards: [{ title: 'Analyst of the year' }],
  projects: [{ name: 'Store forecast' }],
  experience: [
    {
      company: 'Now Co',
      role: 'Analyst',
      startDate: '2021-04',
      isCurrent: true,
      description: 'Cut stock-outs by 18% with weekly forecasts.',
    },
    {
      company: 'Old Co',
      role: 'Associate',
      startDate: '2019-07',
      endDate: '2021-03',
      description: 'Built the sales dashboards.',
    },
  ],
  education: [{ institution: 'Pune University', degree: 'B.Sc. Statistics', endDate: '2019' }],
};

/** What the PDF can't be made without, and nothing more */
const bare: Profile = {
  user: { firstName: 'Ravi', lastName: null, email: 'ravi@example.com' },
  experienceLevel: 'MID',
  phone: '9800000001',
  skills: ['Excel'],
  education: [{ institution: 'Delhi University', degree: 'B.Com', endDate: '2018' }],
};

describe('resume checkup: what it reads', () => {
  it('passes a complete resume on every check', () => {
    const c = checkupOf(full);
    expect(c.checks.filter((x) => !x.done).map((x) => x.id)).toEqual([]);
    expect(c.canGenerate).toBe(true);
    expect(c.score).toBe(100);
    expect(c.strength).toBe('excellent');
    expect(c.next).toBeNull();
    expect([c.errors, c.warnings, c.suggestions]).toEqual([[], [], []]);
  });

  it('names what the PDF needs, and refuses it until then', () => {
    const c = checkupOf({ user: { firstName: 'Ravi', email: 'ravi@example.com' }, skills: [] });
    expect(c.canGenerate).toBe(false);
    expect(c.strength).toBe('not-ready');
    expect(c.next).toBeNull();
    expect(c.errors.map((e) => e.field)).toEqual(['phone', 'education', 'skills']);
    expect(notReadyMessage(c)).toBe(
      'Your resume needs a phone number, your education and your skills. Add them to your profile first.'
    );
    expect(notReadyMessage(checkupOf(full))).toBe('');
  });

  it('counts skills with a level and IT skills as skills (the old check refused these)', () => {
    const levelled = checkupOf({
      ...bare,
      skills: [],
      skillsWithProficiency: [{ skill: 'Tally', proficiency: 'EXPERT' }],
    });
    expect(check(levelled.checks, 'skills')?.done).toBe(true);
    expect(levelled.canGenerate).toBe(true);
    const tools = checkupOf({ ...bare, skills: [], itSkills: [{ technology: 'SAP FICO' }] });
    expect(tools.canGenerate).toBe(true);
  });

  it('takes the account mobile, a city and state, and the current role as the resume does', () => {
    const c = checkupOf({
      ...bare,
      phone: null,
      mobileNumber: '+919811111111',
      city: 'Jaipur',
      state: 'Rajasthan',
      currentRole: 'Accountant',
      currentCompany: 'Shah & Co',
    });
    expect(check(c.checks, 'phone')?.done).toBe(true);
    expect(check(c.checks, 'location')?.done).toBe(true);
    expect(check(c.checks, 'headline')?.done).toBe(true);
  });

  it('asks to finish an education entry too empty to print', () => {
    const c = checkupOf({ ...bare, education: [{ educationLevel: 'TENTH' }] });
    const education = check(c.checks, 'education')!;
    expect(education.done).toBe(false);
    expect(education.action).toBe('Finish your education: add the degree or the institution');
    expect(c.canGenerate).toBe(false);
  });

  it('asks for more in a short summary, and says how long it is', () => {
    const c = checkupOf({ ...full, bio: 'Analyst who likes data.' });
    const summary = check(c.checks, 'summary')!;
    expect(summary.done).toBe(false);
    expect(summary.action).toBe('Add a little more to your summary');
    expect(summary.detail).toBe('It’s 4 words now; 30 to 80 reads best.');
    expect(check(checkupOf({ ...full, bio: null }).checks, 'summary')?.action).toBe(
      'Write a short summary'
    );
  });

  it('suggests a few more skills below five, with the count', () => {
    const c = checkupOf({ ...full, skills: ['SQL', 'Excel', 'Python'] });
    expect(check(c.checks, 'moreSkills')).toMatchObject({
      done: false,
      detail: 'You have 3 so far.',
    });
  });
});

describe('resume checkup: jobs', () => {
  it('names jobs without dates or a description; an open end date prints as Present', () => {
    const c = checkupOf({
      ...full,
      experience: [
        { company: 'Now Co', role: 'Analyst', startDate: '2021-04', isCurrent: true },
        { company: 'Mid Co', role: 'Associate', startDate: '2019-07', description: 'Reports.' },
        { company: 'Old Co', role: 'Intern', description: 'Data entry.' },
      ],
    });
    expect(check(c.checks, 'roleDetails')).toMatchObject({
      done: false,
      action: 'Describe what you did at Now Co',
    });
    const dates = check(c.checks, 'roleDates')!;
    expect(dates.done).toBe(false);
    expect(dates.action).toBe('Add dates to 2 jobs');
    expect(dates.detail).toBe('Associate at Mid Co and Intern at Old Co');
    expect(dates.why).toContain('“Present”');
    expect(dates.why).toContain('I currently work here');
  });

  it('waits on a first job before asking for its dates and details', () => {
    const c = checkupOf({ ...full, experience: [] });
    expect(check(c.checks, 'roleDates')).toMatchObject({ done: false, after: 'experience' });
    // The old lists only name what can be done now
    expect(c.warnings.map((w) => w.field)).toEqual(['experience']);
    expect(c.suggestions.map((s) => s.field)).toEqual([]);
  });

  it('looks for a number in a result, not a year', () => {
    const withYear = {
      ...full,
      experience: [
        {
          company: 'Now Co',
          role: 'Analyst',
          startDate: '2021-04',
          isCurrent: true,
          description: 'Joined the team in 2021 and ran the reports.',
        },
      ],
    };
    expect(check(checkupOf(withYear).checks, 'results')?.done).toBe(false);
    expect(check(checkupOf(full).checks, 'results')?.done).toBe(true);
  });

  it('asks someone with no career stage to choose one (27 Nov 2026)', () => {
    // No stage and no jobs: read as a fresher, and asked to say so
    const unset = checkupOf({ ...bare, experienceLevel: null });
    expect(check(unset.checks, 'careerStage')).toMatchObject({
      level: 'recommended',
      done: false,
      focus: 'career-stage',
    });
    expect(check(unset.checks, 'experience')).toBeUndefined();
    // No stage, a job: read as experienced, and told how to say otherwise
    const withJob = checkupOf({
      ...bare,
      experienceLevel: null,
      experience: [{ company: 'Old Co', role: 'Clerk', startDate: '2020-01' }],
    });
    expect(check(withJob.checks, 'experience')?.why).toContain('career stage');
    expect(check(checkupOf(bare).checks, 'careerStage')).toBeUndefined();
    expect(check(checkupOf(bare).checks, 'experience')?.why).not.toContain('career stage');
  });

  it('warns before a resume without jobs for someone experienced, never blocks it', () => {
    const c = checkupOf(bare);
    expect(check(c.checks, 'experience')?.confirm).toContain('no work experience');
    expect(c.canGenerate).toBe(true);
    expect(check(checkupOf(full).checks, 'experience')?.confirm).toBeUndefined();
  });
});

describe('resume checkup: freshers', () => {
  const fresher: Profile = {
    ...full,
    experienceLevel: 'FRESHER',
    experience: [],
    education: [{ institution: 'IIT Delhi', degree: 'B.Tech' }],
  };

  it('asks for projects and passing years, never jobs', () => {
    const c = checkupOf(fresher);
    expect(c.fresher).toBe(true);
    for (const id of ['experience', 'roleDates', 'roleDetails', 'results']) {
      expect(check(c.checks, id)).toBeUndefined();
    }
    expect(check(c.checks, 'projects')?.level).toBe('recommended');
    expect(check(c.checks, 'educationYear')).toMatchObject({
      level: 'recommended',
      done: false,
      action: 'Add the passing year for B.Tech',
    });
    expect(check(checkupOf(full).checks, 'projects')?.level).toBe('optional');
    expect(check(checkupOf(full).checks, 'educationYear')?.level).toBe('optional');
  });

  it('puts projects first among what is recommended', () => {
    const c = checkupOf({ ...fresher, projects: [] });
    expect(ids(c.checks.filter((x) => x.level === 'recommended'))).toEqual([
      'projects',
      'summary',
      'headline',
      'educationYear',
      'location',
      'moreSkills',
    ]);
  });
});

describe('resume checkup: links', () => {
  const portfolio = (p: Profile) => check(checkupOf(p).checks, 'portfolio')!;
  const noLinks = { ...bare, githubProfile: null, portfolioUrl: null };

  it('asks for code, a portfolio or a website by the kind of work', () => {
    expect(portfolio({ ...noLinks, headline: 'Java developer' }).action).toBe(
      'Add your GitHub or portfolio'
    );
    expect(portfolio({ ...noLinks, headline: 'Graphic designer' }).action).toBe(
      'Add a link to your portfolio'
    );
    expect(portfolio({ ...noLinks, headline: 'Accountant' }).action).toBe(
      'Add a portfolio or website'
    );
  });

  it('counts any link that shows work', () => {
    expect(portfolio({ ...noLinks, behanceProfile: 'behance.net/ravi' }).done).toBe(true);
    expect(portfolio({ ...noLinks, twitterProfile: 'x.com/ravi' }).done).toBe(false);
  });
});

describe('resume checkup: a design', () => {
  const design = (over: Record<string, unknown>) =>
    normalizeDesign({ ...defaultDesign(), ...over } as unknown);

  it('counts a design’s own summary and headline', () => {
    const p = { ...full, bio: null, headline: null };
    const c = checkupOf(
      p,
      design({ summary: 'A summary written for this resume.', headline: 'Senior analyst' })
    );
    expect(check(c.checks, 'summary')?.done).toBe(true);
    expect(check(c.checks, 'headline')?.done).toBe(true);
  });

  it('leaves out what the design leaves off, never what the PDF needs', () => {
    const base = defaultDesign();
    const c = checkupOf(
      { ...bare, education: [], skills: [] },
      design({
        sections: { ...base.sections, hidden: ['projects', 'awards', 'education', 'skills'] },
        contact: { ...base.contact, location: false, hiddenLinks: ['linkedin'] },
      })
    );
    for (const id of ['projects', 'awards', 'location', 'linkedin', 'educationYear']) {
      expect(check(c.checks, id)).toBeUndefined();
    }
    expect(c.errors.map((e) => e.field)).toEqual(['education', 'skills']);
  });

  it('asks nothing about a job the design leaves off', () => {
    const undated = { company: 'Old Co', role: 'Intern', description: 'Data entry.' };
    const p = { ...full, experience: [...(full.experience as object[]), undated] };
    expect(check(checkupOf(p).checks, 'roleDates')?.done).toBe(false);
    const c = checkupOf(
      p,
      design({ hiddenItems: [entryKey('experience', 'Intern', 'Old Co', '')] })
    );
    expect(check(c.checks, 'roleDates')?.done).toBe(true);
  });
});

describe('resume checkup: score and strength', () => {
  it('scores what the PDF needs alone as getting there, one good job away from good', () => {
    const c = checkupOf(bare);
    expect(c.canGenerate).toBe(true);
    expect(c.score).toBe(52);
    expect(c.strength).toBe('getting-there');
    // A job with its dates and a description: three checks in one entry
    expect(c.next).toEqual({ strength: 'good', steps: 1 });
  });

  it('reaches each strength the same way for freshers and experienced candidates', () => {
    // Everything required and recommended, no extras: strong for both
    const extrasOff = {
      linkedinProfile: null,
      githubProfile: null,
      certifications: [],
      awards: [],
      languageProficiency: [],
    };
    const experienced = checkupOf({
      ...full,
      ...extrasOff,
      projects: [],
      experience: [
        {
          company: 'Now Co',
          role: 'Analyst',
          startDate: '2021-04',
          isCurrent: true,
          description: 'Ran the weekly reports.',
        },
      ],
      education: [{ institution: 'Pune University', degree: 'B.Sc.' }],
    });
    const fresher = checkupOf({
      ...full,
      ...extrasOff,
      experienceLevel: 'FRESHER',
      experience: [],
    });
    expect(experienced.score).toBe(85);
    expect(fresher.score).toBe(85);
    expect(experienced.strength).toBe('strong');
    expect(fresher.strength).toBe('strong');
    expect(experienced.next).toEqual({ strength: 'excellent', steps: 3 });
    expect(fresher.next).toEqual({ strength: 'excellent', steps: 2 });
  });

  it('names strengths from the score, and never one when the PDF can’t be made', () => {
    expect(strengthOf(64, true)).toBe('getting-there');
    expect(strengthOf(65, true)).toBe('good');
    expect(strengthOf(80, true)).toBe('strong');
    expect(strengthOf(90, true)).toBe('excellent');
    expect(strengthOf(100, false)).toBe('not-ready');
  });

  it('orders the checks required, then recommended, then optional', () => {
    const levels = checkupOf(bare).checks.map((c) => c.level);
    const rank = { required: 0, recommended: 1, optional: 2 };
    expect([...levels].sort((a, b) => rank[a] - rank[b])).toEqual(levels);
  });
});

describe('nameList', () => {
  it('reads as a list', () => {
    expect(nameList([])).toBe('');
    expect(nameList(['A'])).toBe('A');
    expect(nameList(['A', 'B'])).toBe('A and B');
    expect(nameList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(nameList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
  });
});
