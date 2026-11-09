/**
 * Generated resumes (9 Nov 2026): everything on the profile reaches the
 * resume (resume-document.ts), reads as a resume reads (resume-view.ts), and
 * every template shows every section (templates/resume/*.hbs).
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { RESUME_TEMPLATES } from '../../config/resume-templates';
import { DEMO_RESUME } from '../resume-demo';
import {
  resumeDataFromProfile,
  resumeSections,
  safeUrl,
  type ResumeProfile,
} from '../resume-document';
import { dateRange, presentResumeData } from '../resume-view';
import { resumeGenerator } from '../resume-generator.service';

const profile: ResumeProfile = {
  user: { firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com' },
  mobileNumber: '+919800000000',
  headline: 'Data analyst',
  bio: 'Turns data into decisions.',
  phone: null,
  currentLocation: 'Pune',
  experienceYears: 4,
  linkedinProfile: 'linkedin.com/in/asha',
  githubProfile: 'javascript:alert(1)',
  mediumProfile: 'https://medium.com/@asha',
  skills: ['SQL', 'Python', 'sql'],
  languages: ['Marathi'],
  interests: ['Cycling'],
  hobbies: ['Chess'],
  experience: [
    { company: 'Old Co', role: 'Intern', startDate: '2019-01', endDate: '2019-06' },
    {
      company: 'Now Co',
      role: 'Analyst',
      startDate: '2021-04',
      isCurrent: true,
      keyAchievements: ['Built dashboards'],
    },
    {
      company: 'Mid Co',
      role: 'Associate',
      startDate: '2019-07',
      endDate: '2021-03',
      employmentType: 'FULL_TIME',
      teamSize: 5,
    },
    { description: 'no title or company' },
    'not an entry',
  ],
  education: [
    {
      institution: 'School',
      degree: 'Class 12',
      endDate: '2014',
      grade: '91',
      gradeType: 'PERCENTAGE',
    },
    {
      institution: 'College',
      degree: 'B.Sc',
      field: 'Statistics',
      startDate: '2014-07',
      endDate: '2017-05',
      grade: '8.4 CGPA',
      gradeType: 'CGPA',
    },
  ],
  itSkills: [
    { technology: 'Tableau', version: '2024', experienceYears: 3, proficiency: 'ADVANCED' },
  ],
  skillsWithProficiency: [{ skill: 'SQL', proficiency: 'EXPERT', yearsOfExperience: 4 }],
  certifications: [
    { name: 'Data Cert', issuer: 'Board', issueDate: '2022-01', doesNotExpire: true },
  ],
  projects: [{ name: 'Churn model', technologies: ['Python'], url: 'example.com/churn' }],
  publications: [{ title: 'A paper', publisher: 'Journal', publicationDate: '2023-03' }],
  patents: [{ title: 'A patent', status: 'GRANTED', patentNumber: 'IN1', issueDate: '2024-01' }],
  awards: [{ title: 'Best analyst', issuer: 'Now Co', date: '2023-12' }],
  volunteerExperience: [
    { organization: 'NGO', role: 'Tutor', isCurrent: true, startDate: '2020-01' },
  ],
  professionalMemberships: [{ organization: 'Stats Society', role: 'Member' }],
  courses: [{ name: 'Deep learning', provider: 'Online', completionDate: '2022-08' }],
  testScores: [{ testName: 'GRE', score: '325' }],
  languageProficiency: [
    { language: 'English', proficiency: 'FLUENT', read: true, write: true, speak: true },
  ],
  noticePeriod: 'THIRTY_DAYS',
  servingNoticePeriod: true,
  preferredLocations: ['Pune', 'Remote'],
  willingToRelocate: true,
  preferredJobType: ['FULL_TIME'],
  preferredWorkMode: ['HYBRID'],
  dob: '1997-02-03T18:30:00.000Z',
  gender: 'FEMALE',
  maritalStatus: 'PREFER_NOT_TO_SAY',
  nationality: 'Indian',
};

describe('what reaches a resume', () => {
  const data = resumeDataFromProfile(profile);

  it('takes every section the profile holds', () => {
    expect(resumeSections(data)).toEqual([
      'summary',
      'experience',
      'projects',
      'education',
      'skills',
      'itSkills',
      'certifications',
      'publications',
      'patents',
      'awards',
      'volunteering',
      'memberships',
      'courses',
      'testScores',
      'languages',
      'interests',
      'links',
      'availability',
    ]);
  });

  it('uses the account mobile when the profile has no phone', () => {
    expect(data.phone).toBe('+919800000000');
  });

  it('lists jobs newest first, the current one on top, and skips half-filled ones', () => {
    expect(data.experience?.map((e) => e.company)).toEqual(['Now Co', 'Mid Co', 'Old Co']);
    expect(data.experience?.[0]).toMatchObject({
      endDate: 'Present',
      current: true,
      highlights: ['Built dashboards'],
    });
    expect(data.experience?.[1]).toMatchObject({ employmentType: 'Full-time', teamSize: 5 });
  });

  it('puts education newest first, with its dates and a grade written once', () => {
    expect(data.education?.map((e) => e.institution)).toEqual(['College', 'School']);
    expect(data.education?.[0]).toMatchObject({
      startDate: '2014-07',
      year: '2017-05',
      grade: '8.4 CGPA',
    });
    expect(data.education?.[1].grade).toBe('91%');
  });

  it('keeps every skill once, whatever its case', () => {
    expect(data.skills).toEqual(['SQL', 'Python']);
  });

  it('keeps only links a browser opens safely', () => {
    expect(data.links?.map((l) => l.kind)).toEqual(['linkedin', 'medium']);
    expect(data.linkedin).toBe('https://linkedin.com/in/asha');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('www.example.com/a')).toBe('https://www.example.com/a');
  });

  it('adds availability unless turned off, personal details only when asked', () => {
    expect(data.availability).toEqual(
      expect.arrayContaining([
        { label: 'Notice period', value: '30 days (serving notice)' },
        { label: 'Preferred locations', value: 'Pune, Remote' },
        { label: 'Willing to relocate', value: 'Yes' },
      ])
    );
    expect(data.personal).toBeUndefined();
    expect(resumeDataFromProfile(profile, { preferences: false }).availability).toBeUndefined();

    const personal = resumeDataFromProfile(profile, { personal: true }).personal ?? [];
    expect(personal).toEqual(
      expect.arrayContaining([
        { label: 'Date of birth', value: '4 Feb 1997' },
        { label: 'Gender', value: 'Female' },
        { label: 'Nationality', value: 'Indian' },
      ])
    );
    // "Prefer not to say" stays unsaid
    expect(personal.some((f) => f.label === 'Marital status')).toBe(false);
  });

  it('never prints salaries, category, disability, passport or references', () => {
    const everything = JSON.stringify(
      resumeDataFromProfile(
        {
          ...profile,
          // Fields a resume must never show, even when they are on the profile
          ...({
            currSalary: 1200000,
            expectedSalaryMin: 1500000,
            category: 'OBC',
            isPhysicallyChallenged: true,
            passportNumber: 'P1234567',
            references: [{ name: 'Ref', phone: '+910000000000' }],
          } as object),
        },
        { personal: true, preferences: true }
      )
    );
    for (const secret of ['1200000', '1500000', 'OBC', 'P1234567', '+910000000000', 'Ref']) {
      expect(everything).not.toContain(secret);
    }
  });
});

describe('how a resume reads', () => {
  it('writes date ranges as people do', () => {
    expect(dateRange('2022-04', 'Present', true)).toBe('Apr 2022 – Present');
    expect(dateRange('2014-07', '2017-05')).toBe('Jul 2014 – May 2017');
    expect(dateRange(undefined, '2013')).toBe('2013');
    expect(dateRange()).toBe('');
  });

  it('gives levels a bar and dots, and contact before links', () => {
    const view = presentResumeData(resumeDataFromProfile(profile));
    expect(view.skillLevels[0]).toMatchObject({
      name: 'SQL',
      levelLabel: 'Expert',
      pct: 100,
      years: '4 yrs',
    });
    expect(view.skillTags).toEqual(['Python']);
    expect(view.languages[0]).toMatchObject({
      language: 'English',
      levelLabel: 'Fluent',
      abilities: 'Read, write, speak',
    });
    expect(view.languages[0].dots).toEqual([true, true, true, true, false]);
    expect(view.contactAll.map((c) => c.name)).toEqual([
      'Email',
      'Phone',
      'Location',
      'LinkedIn',
      'Medium',
    ]);
    expect(view.itSkills[0]).toMatchObject({
      name: 'Tableau',
      experience: '3 yrs',
      levelLabel: 'Advanced',
    });
  });
});

describe('the templates', () => {
  it.each(RESUME_TEMPLATES.map((t) => t.id))('%s shows every section of the demo resume', (id) => {
    const html = resumeGenerator.renderHtml(id, DEMO_RESUME);
    for (const text of [
      'Aarav Mehta',
      'aarav.mehta@example.com',
      'Orbit Payments',
      'Cut payment failure rate',
      'Smart Retry Engine',
      'Kaveri Institute of Technology',
      'Sahyadri Public School',
      'Kubernetes',
      'Spring Boot',
      'AWS Certified Solutions Architect',
      'Designing Idempotent Payment APIs',
      'Method for routing payments',
      'Engineering Excellence Award',
      'Code for Kids Bengaluru',
      'Association for Computing Machinery',
      'Distributed Systems',
      'GATE (Computer Science)',
      'Kannada',
      'Trekking',
      'Notice period',
      'Date of birth',
      'medium.com/@aarav-demo',
    ]) {
      expect(html).toContain(text.replace(/&/g, '&amp;'));
    }
  });

  it('shows a preview of each template with the made-up candidate', () => {
    for (const t of RESUME_TEMPLATES) {
      expect(resumeGenerator.previewHtml(t.id)).toContain('Aarav Mehta');
    }
  });
});
