/**
 * The resume's checkup and its layout read the same career stage (27 Nov
 * 2026; docs/candidate-career-stage/PLAN.md §8): before, the checkup read the
 * level and the layout read the jobs, and a profile could be a fresher to one
 * and experienced to the other. Whenever there is work history they agree
 * (with none, the layout leads with education whatever the stage: there's
 * nothing else to lead with).
 */
import { resumeCheckup } from '../resume-checkup';
import { resumeDataFromProfile, type ResumeProfile } from '../resume-document';
import { isFresher } from '../resume-view';

type Profile = ResumeProfile & {
  experienceLevel?: string | null;
  workStatus?: string | null;
  experienceYears?: number | null;
};

const base: Profile = {
  user: { firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com' },
  phone: '9800000000',
  skills: ['Excel', 'Tally', 'GST'],
  education: [{ institution: 'Pune University', degree: 'B.Com', endDate: '2024-05' }],
};

const job = {
  company: 'Now Co',
  role: 'Accountant',
  startDate: '2024-07',
  employmentType: 'FULL_TIME',
};
const internship = {
  company: 'CA firm',
  role: 'Audit Intern',
  startDate: '2023-05',
  endDate: '2023-07',
};

const cases: Array<{ name: string; profile: Profile; fresher: boolean }> = [
  {
    name: 'a fresher with internships',
    profile: { ...base, experienceLevel: 'FRESHER', experience: [internship] },
    fresher: true,
  },
  {
    name: 'a fresher who added a job (their stage stands until they switch)',
    profile: { ...base, experienceLevel: 'FRESHER', experience: [job] },
    fresher: true,
  },
  {
    name: 'experienced with jobs',
    profile: { ...base, experienceLevel: 'MID', experienceYears: 4, experience: [job] },
    fresher: false,
  },
  {
    name: 'experienced with only internships (their stage stands)',
    profile: { ...base, experienceLevel: 'ENTRY', experienceYears: 0.5, experience: [internship] },
    fresher: false,
  },
  {
    name: 'no stage, internships only: read as a fresher',
    profile: { ...base, experienceLevel: null, experience: [internship] },
    fresher: true,
  },
  {
    name: 'no stage, a job: read as experienced',
    profile: { ...base, experienceLevel: null, experienceYears: 2, experience: [job] },
    fresher: false,
  },
];

describe('the checkup and the layout read one career stage', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const data = resumeDataFromProfile(c.profile);
    const checkup = resumeCheckup({ profile: c.profile, data });
    expect(checkup.fresher).toBe(c.fresher);
    expect(isFresher(data)).toBe(c.fresher);
  });

  it('carries the chosen stage on the resume, and nothing when none was chosen', () => {
    expect(resumeDataFromProfile({ ...base, experienceLevel: 'FRESHER' }).careerStage).toBe(
      'FRESHER'
    );
    expect(resumeDataFromProfile({ ...base, experienceLevel: 'SENIOR' }).careerStage).toBe(
      'EXPERIENCED'
    );
    expect(resumeDataFromProfile({ ...base, experienceLevel: null }).careerStage).toBeUndefined();
  });
});
