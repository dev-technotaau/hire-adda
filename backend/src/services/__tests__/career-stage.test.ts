/**
 * The career stage (27 Nov 2026; services/career-stage.ts): one meaning of
 * "fresher" for the whole backend. The cases live in
 * career-stage.fixtures.json, which the frontend's copy
 * (frontend/src/lib/career-stage.ts) runs too, so the two can't drift.
 */
import fixtures from './career-stage.fixtures.json';
import { careerStage, educationTimeline, isInternshipEntry } from '../career-stage';

describe('career stage: the shared cases', () => {
  it.each(fixtures.map((f) => [f.name, f] as const))('%s', (_name, f) => {
    expect(careerStage(f.input as Record<string, unknown>, new Date(f.now))).toEqual(f.expect);
  });
});

describe('career stage: its parts', () => {
  it('reads an internship by its type or its title, as the resume heading does', () => {
    expect(isInternshipEntry({ employmentType: 'INTERNSHIP', role: 'Analyst' })).toBe(true);
    expect(isInternshipEntry({ title: 'Summer Intern' })).toBe(true);
    // The word, not a part of one (27 Nov 2026)
    expect(isInternshipEntry({ role: 'Internal Auditor' })).toBe(false);
    expect(isInternshipEntry({ role: 'International Sales Manager' })).toBe(false);
    expect(isInternshipEntry({ role: 'Interns Coordinator' })).toBe(false);
    expect(isInternshipEntry({ employmentType: 'FULL_TIME', role: 'Analyst' })).toBe(false);
    expect(isInternshipEntry({})).toBe(false);
  });

  it('takes the latest qualification’s end, and nothing from an unreadable one', () => {
    const now = new Date('2026-11-27T00:00:00Z');
    expect(educationTimeline([{ endDate: '2026-12' }, { endDate: '2019-04' }], now)).toEqual({
      graduationYear: 2026,
      studying: true,
    });
    expect(educationTimeline([{ endDate: '2026-11' }], now)).toEqual({
      graduationYear: 2026,
      studying: false,
    });
    expect(educationTimeline('not a list', now)).toEqual({ graduationYear: null, studying: false });
    expect(educationTimeline([{ endDate: '1850-01' }], now)).toEqual({
      graduationYear: null,
      studying: false,
    });
  });
});
