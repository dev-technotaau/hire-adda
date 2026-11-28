/**
 * The parsed-resume review against the career stage (27 Nov 2026;
 * docs/candidate-career-stage/PLAN.md §5.2): a resume that reads as the
 * other stage, or a fresher's resume with jobs, is said; the stage is never
 * changed without the candidate ticking it.
 */
import { render, screen } from '@testing-library/react';
import ResumeParseReview from '../ResumeParseReview';
import type { ParsedResumeData } from '@/types/resume-parse';

/** Every list the parse fills, empty: the review reads each one's length */
const LISTS = [
  'skills',
  'languages',
  'certifications',
  'interests',
  'hobbies',
  'blockedCompanies',
  'experience',
  'education',
  'itSkills',
  'skillsWithProficiency',
  'languageProficiency',
  'projects',
  'publications',
  'patents',
  'awards',
  'volunteerExperience',
  'professionalMemberships',
  'courses',
  'testScores',
  'references',
] as const;

const parsed = (over: Record<string, unknown>) =>
  ({
    ...Object.fromEntries(LISTS.map((k) => [k, []])),
    experienceLevel: null,
    ...over,
  }) as unknown as ParsedResumeData;

const job = {
  company: 'Acme',
  role: 'Accounts Executive',
  employmentType: 'FULL_TIME',
  location: null,
  industry: null,
  department: null,
  startDate: '2024-07',
  endDate: null,
  isCurrent: true,
  description: null,
  keyAchievements: null,
  teamSize: null,
  reportingTo: null,
  annualCtc: null,
};

describe('the parse review and the career stage', () => {
  it('keeps a fresher a fresher when the resume reads as experienced', () => {
    render(
      <ResumeParseReview
        parsedData={parsed({ experienceLevel: 'ENTRY', experienceYears: 2 })}
        onApplyFields={jest.fn()}
        onCancel={jest.fn()}
        currentLevel="FRESHER"
      />,
    );
    expect(screen.getByText(/Your resume reads as experienced/)).toBeInTheDocument();
  });

  it('says a fresher’s jobs come in while their stage stays fresher', () => {
    render(
      <ResumeParseReview
        parsedData={parsed({ experience: [job] })}
        onApplyFields={jest.fn()}
        onCancel={jest.fn()}
        currentLevel="FRESHER"
      />,
    );
    expect(screen.getByText(/lists a job that/)).toBeInTheDocument();
    expect(screen.getByText(/career stage stays fresher/)).toBeInTheDocument();
  });

  it('says nothing when the resume fits the stage', () => {
    render(
      <ResumeParseReview
        parsedData={parsed({ experienceLevel: 'MID', experienceYears: 4, experience: [job] })}
        onApplyFields={jest.fn()}
        onCancel={jest.fn()}
        currentLevel="MID"
      />,
    );
    expect(screen.queryByText(/career stage stays/)).toBeNull();
  });
});
