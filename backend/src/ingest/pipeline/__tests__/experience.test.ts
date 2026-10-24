/**
 * Experience (ingest/pipeline/experience.ts): a range read from what the
 * source states. Nothing stated means "not known" (`experienceKnown` false),
 * never a made-up 0 years.
 */
import { ExperienceLevel } from '@prisma/client';
import { levelForYears, parseExperience, parseExperienceText } from '../experience';

describe('parseExperienceText', () => {
  it.each([
    ['3-6 years of experience', { min: 3, max: 6, known: true }],
    ['2 to 4 yrs', { min: 2, max: 4, known: true }],
    ['5+ years', { min: 5, max: null, known: true }],
    ['minimum 2 years', { min: 2, max: null, known: true }],
    ['at least 7 years in sales', { min: 7, max: null, known: true }],
    ['Freshers welcome', { min: 0, max: 1, known: true }],
    ['2 years of relevant experience', { min: 2, max: null, known: true }],
  ])('reads %s', (text, expected) => {
    expect(parseExperienceText(text)).toEqual(expected);
  });

  it('ignores a backwards range and finds nothing else', () => {
    expect(parseExperienceText('Experience: 10 to 5 years')).toBeNull();
  });

  it('returns null when nothing is stated', () => {
    expect(parseExperienceText('Great team, great pay')).toBeNull();
    expect(parseExperienceText(null)).toBeNull();
  });
});

describe('parseExperience', () => {
  it('prefers the source field', () => {
    expect(parseExperience({ experienceText: '1-3 years', description: '8+ years' })).toEqual({
      min: 1,
      max: 3,
      known: true,
    });
  });

  it('falls back to the first sentence that states it', () => {
    expect(
      parseExperience({ description: 'We build things. You have 4+ yrs in Node. Great team.' })
    ).toEqual({ min: 4, max: null, known: true });
  });

  it('says unknown when nothing is stated', () => {
    expect(parseExperience({ description: 'Join us.' })).toEqual({
      min: 0,
      max: null,
      known: false,
    });
  });
});

describe('levelForYears', () => {
  it.each([
    [0, ExperienceLevel.FRESHER],
    [2, ExperienceLevel.ENTRY],
    [5, ExperienceLevel.MID],
    [9, ExperienceLevel.SENIOR],
    [14, ExperienceLevel.LEAD],
    [15, ExperienceLevel.EXECUTIVE],
  ])('%i years → %s', (years, level) => {
    expect(levelForYears(years)).toBe(level);
  });
});
