/**
 * Storing the profile score (27 Nov 2026; services/profile-completeness.ts):
 * written in SQL, so the profile's `updatedAt` stays as the candidate left
 * it (the untouched-profile reminders measure it); `profile_completed`
 * recorded only when the stored score changes to 100.
 */
const findProfile = jest.fn();
const findUser = jest.fn();
const executeRaw = jest.fn();
const update = jest.fn();
const trackServerEvent = jest.fn();

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  prisma: {
    candidateProfile: { findUnique: (...a: unknown[]) => findProfile(...a), update },
    user: { findUnique: (...a: unknown[]) => findUser(...a) },
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../tracking/ingest', () => ({
  trackServerEvent: (...a: unknown[]) => trackServerEvent(...a),
}));

import { refreshProfileCompleteness } from '../profile-completeness';

/** A fresher's profile with every essential */
const completeFresher = {
  experienceLevel: 'FRESHER',
  experienceYears: 0,
  totalExperienceMonths: null,
  workStatus: 'STUDENT',
  hasCareerBreak: false,
  currentRole: null,
  currentCompany: null,
  currentLocation: 'Pune',
  city: null,
  phone: '9800000000',
  headline: 'B.Com student',
  bio: 'Final-year B.Com student.',
  profileImage: null,
  skills: ['Tally', 'GST', 'Excel'],
  itSkills: null,
  skillsWithProficiency: null,
  education: [{ degree: 'B.Com', endDate: '2027-05' }],
  experience: null,
  projects: [{ name: 'GST calculator' }],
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
  resume: 'https://files.example/cv.pdf',
  generatedResumeUrl: null,
  preferredJobType: ['INTERNSHIP'],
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
};

const sqlOf = (call: unknown[]) => (call[0] as TemplateStringsArray).join('?');

beforeEach(() => {
  jest.clearAllMocks();
  findProfile.mockResolvedValue(completeFresher);
  findUser.mockResolvedValue({ firstName: 'Asha', lastName: 'Verma', mobileNumber: null });
});

describe('storing the profile score', () => {
  it('writes the score in SQL, never through an update that moves updatedAt', async () => {
    executeRaw.mockResolvedValue(1);
    const r = await refreshProfileCompleteness('user-1');
    expect(r.percentage).toBe(100);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const sql = sqlOf(executeRaw.mock.calls[0]);
    expect(sql).toContain('UPDATE "CandidateProfile" SET "profileCompleteness"');
    expect(sql).not.toContain('updatedAt');
    expect(sql).toContain('IS DISTINCT FROM');
    expect(executeRaw.mock.calls[0].slice(1)).toEqual([100, 'user-1', 100]);
    expect(update).not.toHaveBeenCalled();
  });

  it('records profile_completed, with the stage, when the stored score becomes 100', async () => {
    executeRaw.mockResolvedValue(1);
    await refreshProfileCompleteness('user-1');
    expect(trackServerEvent).toHaveBeenCalledWith(
      'user-1',
      { name: 'profile_completed', params: { completeness: 100, stage: 'fresher' } },
      { role: 'CANDIDATE', dedupeKey: 'profile_completed:user-1' }
    );
  });

  it('records nothing when the stored score was already right', async () => {
    executeRaw.mockResolvedValue(0);
    await refreshProfileCompleteness('user-1');
    expect(trackServerEvent).not.toHaveBeenCalled();
  });

  it('writes nothing for a candidate without a profile', async () => {
    findProfile.mockResolvedValue(null);
    const r = await refreshProfileCompleteness('user-2');
    expect(r.percentage).toBe(0);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('never fails the caller when the write fails', async () => {
    executeRaw.mockRejectedValue(new Error('db down'));
    await expect(refreshProfileCompleteness('user-1')).resolves.toMatchObject({ percentage: 100 });
  });
});
