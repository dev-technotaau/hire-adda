/**
 * Assisted Hiring's role rules, frontend copy (30 Nov 2026). It passes the
 * backend's cases (backend/src/services/__tests__/assisted-hiring-roles.fixtures.json)
 * so the two copies can't drift apart. Then what only the forms do: the level
 * a CTC band suggests, the pairs worth a second look, and the candidates the
 * team's forms show.
 */
import fs from 'fs';
import path from 'path';
import {
  CTC_BANDS,
  DEFAULT_PROFILE_RULE,
  LEVELS,
  bandSalary,
  ctcBandLabel,
  levelAfterBand,
  levelForBand,
  levelMismatch,
  levelWasChosen,
  ruleText,
  salaryOutsideBand,
  suggestedProfiles,
  type AssistedHiringLevel,
  type CtcBandKey,
} from '../assisted-hiring-roles';
import {
  NEW_ROLE_TERMS,
  levelAfter,
  shownProfiles,
  type RoleTermsDraft,
} from '@/components/assisted-hiring/staff/role-terms';

interface Fixtures {
  suggested: Array<{ role: Parameters<typeof suggestedProfiles>[0]; expect: number }>;
  bands: Array<{
    key: CtcBandKey;
    label: string;
    level: AssistedHiringLevel;
    ctcMin: number | null;
    ctcMax: number | null;
  }>;
  outside: Array<{ role: Parameters<typeof salaryOutsideBand>[0]; expect: boolean }>;
}

const FIXTURES = path.resolve(
  __dirname,
  '../../../../backend/src/services/__tests__/assisted-hiring-roles.fixtures.json',
);
const fixtures = fs.existsSync(FIXTURES)
  ? (JSON.parse(fs.readFileSync(FIXTURES, 'utf8')) as Fixtures)
  : null;
// A checkout of the frontend alone has no backend to compare with
const withBackend = fixtures ? it : it.skip;

describe('the same as the backend', () => {
  withBackend('suggests the same candidates', () => {
    for (const { role, expect: expected } of fixtures!.suggested) {
      expect([role, suggestedProfiles(role, DEFAULT_PROFILE_RULE)]).toEqual([role, expected]);
    }
  });

  withBackend('has the same CTC bands, levels and salaries', () => {
    expect(CTC_BANDS.map((b) => b.key)).toEqual(fixtures!.bands.map((b) => b.key));
    for (const band of fixtures!.bands) {
      expect(ctcBandLabel(band.key)).toBe(band.label);
      expect(levelForBand(band.key)).toBe(band.level);
      expect(bandSalary(band.key)).toEqual({ ctcMin: band.ctcMin, ctcMax: band.ctcMax });
    }
  });

  withBackend('says the same salaries are outside a band', () => {
    for (const { role, expect: expected } of fixtures!.outside) {
      expect([role, salaryOutsideBand(role)]).toEqual([role, expected]);
    }
  });
});

describe('candidates from an API that has no levels yet', () => {
  it('go by its one pair, whatever the level', () => {
    const before = { perVacancy: 3, min: 5, max: 60 };
    for (const level of LEVELS) {
      expect(suggestedProfiles({ vacancies: 1, level }, before)).toBe(5);
    }
    expect(ruleText({ level: 'SENIOR' }, before)).toBe('3 per vacancy, at least 5');
  });
});

describe('a level and a CTC band', () => {
  it('ask for a second look only when two or more levels apart', () => {
    const flagged = LEVELS.map((level) => [
      level,
      CTC_BANDS.filter((b) => levelMismatch(level, b.key)).map((b) => b.key),
    ]);
    expect(flagged).toEqual([
      ['ENTRY', ['15-30', '30-50', '50-70', '70+']],
      ['MID', ['30-50', '50-70', '70+']],
      ['SENIOR', ['0-3', '3-5']],
      ['EXECUTIVE', ['0-3', '3-5', '5-10', '10-15']],
      ['SPECIALIZED', []],
    ]);
  });

  it('offer the level the band suggests, and need both', () => {
    expect(levelMismatch('ENTRY', '70+')).toBe('EXECUTIVE');
    expect(levelMismatch('EXECUTIVE', '0-3')).toBe('ENTRY');
    expect(levelMismatch('', '70+')).toBeNull();
    expect(levelMismatch('ENTRY', '')).toBeNull();
    expect(levelMismatch(undefined, undefined)).toBeNull();
  });

  it('keep the level following the band until someone chooses one', () => {
    expect(levelAfterBand('', false, '0-3')).toBe('ENTRY');
    // The team's forms used to stay at Entry here
    expect(levelAfterBand('ENTRY', false, '70+')).toBe('EXECUTIVE');
    expect(levelAfterBand('SPECIALIZED', true, '70+')).toBe('SPECIALIZED');
    // Chosen and then cleared: the band suggests again
    expect(levelAfterBand('', true, '15-30')).toBe('SENIOR');
    // Clearing the band leaves the level
    expect(levelAfterBand('SENIOR', false, '')).toBe('SENIOR');
  });

  it('read a saved level as chosen only when the band would not have set it', () => {
    expect(levelWasChosen('MID', '5-10')).toBe(false);
    expect(levelWasChosen('SENIOR', '5-10')).toBe(true);
    expect(levelWasChosen('SENIOR', null)).toBe(true);
    expect(levelWasChosen(null, '5-10')).toBe(false);
  });
});

describe('the team’s role forms', () => {
  const change = (role: RoleTermsDraft, patch: Partial<RoleTermsDraft>): RoleTermsDraft => ({
    ...role,
    ...patch,
    ...levelAfter(role, patch),
  });
  const shown = (role: RoleTermsDraft) => shownProfiles(role, DEFAULT_PROFILE_RULE);

  it('suggest the candidates from the band, the level and the vacancies', () => {
    let role = NEW_ROLE_TERMS;
    expect(shown(role)).toBe('5');
    role = change(role, { ctcBand: '30-50' });
    expect([role.level, role.levelChosen, shown(role)]).toEqual(['EXECUTIVE', false, '3']);
    role = change(role, { ctcBand: '0-3' });
    expect([role.level, shown(role)]).toEqual(['ENTRY', '5']);
    role = change(role, { level: 'SPECIALIZED' });
    expect([role.levelChosen, shown(role)]).toEqual([true, '3']);
    // Chosen: another band leaves it
    role = change(role, { ctcBand: '70+', vacancies: '5' });
    expect([role.level, shown(role)]).toEqual(['SPECIALIZED', '10']);
  });

  it('keep a number someone typed until they go back to the suggestion', () => {
    let role = change(NEW_ROLE_TERMS, { level: 'SENIOR', profiles: '8' });
    role = change(role, { vacancies: '4', level: 'ENTRY' });
    expect(shown(role)).toBe('8');
    // Emptied is not the suggestion: the form asks for a number
    expect(shown(change(role, { profiles: '' }))).toBe('');
    expect(shown(change(role, { profiles: null }))).toBe('12');
  });

  it('say where the suggestion comes from', () => {
    expect(ruleText({ level: 'SENIOR' }, DEFAULT_PROFILE_RULE)).toBe(
      '2 per vacancy, at least 3 for a senior role',
    );
    expect(ruleText({ level: '', ctcBand: '5-10' }, DEFAULT_PROFILE_RULE)).toBe(
      '3 per vacancy, at least 5 for a mid-level role',
    );
    expect(ruleText({}, DEFAULT_PROFILE_RULE)).toBe('3 per vacancy, at least 5');
  });
});
