/**
 * The career stage, frontend copy (27 Nov 2026): it runs the backend's cases
 * (backend/src/services/__tests__/career-stage.fixtures.json), so the two
 * copies can't drift apart.
 */
import fs from 'fs';
import path from 'path';
import {
  FRESHER_WORK_STATUSES,
  careerStage,
  fresherLine,
  fresherShort,
  isInternshipEntry,
  levelForExperience,
  type CareerStageInput,
} from '../career-stage';

interface Fixture {
  name: string;
  now: string;
  input: CareerStageInput;
  expect: ReturnType<typeof careerStage>;
}

const FIXTURES = path.resolve(
  __dirname,
  '../../../../backend/src/services/__tests__/career-stage.fixtures.json',
);
const fixtures: Fixture[] = fs.existsSync(FIXTURES)
  ? (JSON.parse(fs.readFileSync(FIXTURES, 'utf8')) as Fixture[])
  : [];

describe('career stage (frontend): the backend’s cases', () => {
  it('finds the shared cases', () => {
    expect(fixtures.length).toBeGreaterThan(10);
  });

  it.each(fixtures.map((f) => [f.name, f] as const))('%s', (_name, f) => {
    expect(careerStage(f.input, new Date(f.now))).toEqual(f.expect);
  });
});

describe('career stage (frontend): its parts', () => {
  it('reads internships as the backend does', () => {
    expect(isInternshipEntry({ employmentType: 'INTERNSHIP' })).toBe(true);
    expect(isInternshipEntry({ role: 'Internal Auditor' })).toBe(false);
  });

  it('suggests a level from years, as the experience form does', () => {
    expect(levelForExperience(0)).toBe('ENTRY');
    expect(levelForExperience(3)).toBe('MID');
    expect(levelForExperience(15)).toBe('EXECUTIVE');
  });
});

describe('career stage (frontend): how employers read a fresher', () => {
  const now = new Date('2026-11-27T00:00:00Z');

  it('names the stage, the latest qualification and its year, and the counts', () => {
    expect(
      fresherLine(
        {
          experienceLevel: 'FRESHER',
          education: [
            { educationLevel: 'TWELFTH', degree: 'CBSE', field: 'SCIENCE', endDate: '2020-03' },
            { degree: 'B.Tech', field: 'Computer Science', endDate: '2024-06' },
          ],
          experience: [{ company: 'Acme', role: 'Design Intern' }],
          projects: [{ name: 'A' }, { name: 'B' }],
        },
        now,
      ),
    ).toBe('Fresher · B.Tech in Computer Science, 2024 · 1 internship · 2 projects');
  });

  it('reads a student as one, graduating', () => {
    expect(
      fresherLine(
        { experienceLevel: 'FRESHER', education: [{ degree: 'B.Com', endDate: '2027-05' }] },
        now,
      ),
    ).toBe('Student · B.Com · graduating 2027');
  });

  it('takes the index’s stage and counts when a card has them', () => {
    expect(
      fresherLine(
        {
          careerStage: 'FRESHER',
          graduationYear: 2026,
          studying: true,
          internshipCount: 2,
          projectCount: 0,
        },
        now,
      ),
    ).toBe('Student · graduating 2026 · 2 internships');
    expect(fresherShort({ careerStage: 'FRESHER', studying: false }, now)).toBe('Fresher');
  });

  it('says nothing for an experienced candidate: their years say it', () => {
    expect(fresherLine({ careerStage: 'EXPERIENCED' }, now)).toBeNull();
    expect(fresherLine({ experienceLevel: 'MID', experienceYears: 4 }, now)).toBeNull();
  });

  it('never offers a fresher the Employed work status', () => {
    expect(FRESHER_WORK_STATUSES).not.toContain('EMPLOYED');
    expect([...FRESHER_WORK_STATUSES].sort()).toEqual(['FREELANCER', 'STUDENT', 'UNEMPLOYED']);
  });
});
