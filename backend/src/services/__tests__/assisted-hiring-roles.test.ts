/**
 * Assisted Hiring's roles (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md):
 * the candidates an offer suggests per role by its level, a role's cap and
 * progress, the quote form's checks, the brief a paid offer's role starts
 * with, the words the emails and pages use, and what a role update changes.
 * The cases in assisted-hiring-roles.fixtures.json are the frontend copy's
 * too (frontend/src/constants/__tests__/assisted-hiring-roles.test.ts).
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import fixtures from './assisted-hiring-roles.fixtures.json';
import {
  DEFAULT_ASSISTED_HIRING_SETTINGS,
  parseAssistedHiringSettings,
} from '../assisted-hiring-settings.service';
import {
  CTC_BANDS,
  LEVELS,
  assistedHiringRequirementsSchema,
  bandSalary,
  customerOfferRoles,
  isLegacyRequest,
  levelForBand,
  offerRoleSchema,
  offerRolesFromQuote,
  profileRule,
  qualificationOf,
  quoteRoleSchema,
  readOfferRoles,
  readRequirements,
  requestRoleTitle,
  requirementsSummary,
  roleBriefFilled,
  roleCap,
  roleCapFor,
  roleChanges,
  roleDetail,
  roleProgress,
  roleRowsFromOffer,
  rolesPhrase,
  salaryOutsideBand,
  suggestedProfiles,
  totalProfiles,
  totalVacancies,
  type OfferRole,
} from '../assisted-hiring-roles';

const rule = DEFAULT_ASSISTED_HIRING_SETTINGS.delivery;
type Sized = Parameters<typeof suggestedProfiles>[0];

describe('candidates per role', () => {
  it('suggests them by level and vacancies, or by the band without a level', () => {
    for (const { role, expect: expected } of fixtures.suggested) {
      expect([role, suggestedProfiles(role as Sized, rule)]).toEqual([role, expected]);
    }
    expect(suggestedProfiles({ vacancies: Number.NaN, level: 'MID' }, rule)).toBe(5);
  });

  it('follows the settings, level by level', () => {
    const own = {
      ...rule,
      byLevel: { ...rule.byLevel, SENIOR: { perVacancy: 1, min: 2 } },
      profilesPerVacancy: 4,
      minProfilesPerRole: 7,
      maxProfilesPerRole: 12,
    };
    expect(suggestedProfiles({ vacancies: 1, level: 'SENIOR' }, own)).toBe(2);
    expect(suggestedProfiles({ vacancies: 3, level: 'SENIOR' }, own)).toBe(3);
    // Another level keeps its own pair, and the most is everyone's
    expect(suggestedProfiles({ vacancies: 1, level: 'EXECUTIVE' }, own)).toBe(3);
    expect(suggestedProfiles({ vacancies: 10, level: 'ENTRY' }, own)).toBe(12);
    // Neither a level nor a band
    expect(suggestedProfiles({ vacancies: 1 }, own)).toBe(7);
    expect(suggestedProfiles({ vacancies: 2 }, own)).toBe(8);
  });

  it('gives the pages the same rule, with every level', () => {
    const page = profileRule(rule);
    expect(page).toMatchObject({ perVacancy: 3, min: 5, max: 60 });
    expect(Object.keys(page.byLevel).sort()).toEqual([...LEVELS].sort());
  });

  it('reads settings saved before levels counted, and part of a level', () => {
    const before = parseAssistedHiringSettings({
      delivery: { profilesPerVacancy: 4, minProfilesPerRole: 6, watermarkCvs: false },
    });
    expect(before.delivery).toMatchObject({
      profilesPerVacancy: 4,
      minProfilesPerRole: 6,
      watermarkCvs: false,
      byLevel: rule.byLevel,
    });
    const part = parseAssistedHiringSettings({ delivery: { byLevel: { SENIOR: { min: 2 } } } });
    expect(part.delivery.byLevel).toEqual({
      ...rule.byLevel,
      SENIOR: { perVacancy: 2, min: 2 },
    });
    // Out of range: the delivery settings go back to the defaults
    const bad = parseAssistedHiringSettings({ delivery: { byLevel: { MID: { perVacancy: 99 } } } });
    expect(bad.delivery).toEqual(rule);
  });

  it('lets a role hold twice what it promised; one from before roles, the settings most', () => {
    expect(roleCap(5)).toBe(10);
    expect(roleCap(30)).toBe(60);
    expect(roleCapFor({ profilesCommitted: 5 }, true, { maxProfiles: 12 })).toBe(12);
    expect(roleCapFor({ profilesCommitted: 5 }, false, { maxProfiles: 12 })).toBe(10);
    expect(isLegacyRequest({ offerId: null, source: 'ORDER' })).toBe(true);
    expect(isLegacyRequest({ offerId: 'o1', source: 'ORDER' })).toBe(false);
    expect(isLegacyRequest({ offerId: null, source: 'MANUAL' })).toBe(false);
  });
});

describe('a CTC band', () => {
  it('suggests a level, and is the salary a brief starts with', () => {
    expect(CTC_BANDS.map((b) => b.key)).toEqual(fixtures.bands.map((b) => b.key));
    for (const band of fixtures.bands) {
      expect(CTC_BANDS.find((b) => b.key === band.key)?.label).toBe(band.label);
      expect(levelForBand(band.key)).toBe(band.level);
      expect(bandSalary(band.key)).toEqual({ ctcMin: band.ctcMin, ctcMax: band.ctcMax });
    }
    expect(bandSalary(null)).toEqual({ ctcMin: null, ctcMax: null });
  });

  it('says when a brief’s salary goes outside it', () => {
    for (const { role, expect: expected } of fixtures.outside) {
      expect([role, salaryOutsideBand(role)]).toEqual([role, expected]);
    }
  });
});

describe('a role’s progress', () => {
  const role = { profilesCommitted: 6, moreRequestedAt: null, moreFulfilledAt: null };

  it('is fulfilled once its promised candidates are delivered', () => {
    expect(roleProgress(role, { delivered: 5, total: 7 })).toMatchObject({
      delivered: 5,
      waiting: 2,
      cap: 12,
      fulfilled: false,
    });
    expect(roleProgress(role, { delivered: 6, total: 6 }).fulfilled).toBe(true);
  });

  it('stays open while an ask for more is unanswered', () => {
    const asked = { ...role, moreRequestedAt: new Date(), moreFulfilledAt: null };
    expect(roleProgress(asked, { delivered: 6, total: 6 })).toMatchObject({
      fulfilled: false,
      moreOpen: true,
    });
    const answered = { ...asked, moreFulfilledAt: new Date() };
    expect(roleProgress(answered, { delivered: 8, total: 8 })).toMatchObject({
      fulfilled: true,
      moreOpen: false,
    });
  });
});

describe('the quote form', () => {
  const role = {
    title: 'Sales Executive',
    vacancies: 3,
    level: 'MID',
    ctcBand: '5-10',
    locations: ['Pune', 'Pune', ''],
    skills: ['B2B sales'],
  };

  it('takes a role and drops repeated and empty entries', () => {
    const parsed = quoteRoleSchema.parse(role);
    expect(parsed.locations).toEqual(['Pune']);
  });

  it('refuses experience that runs backwards, and a role without vacancies', () => {
    expect(quoteRoleSchema.safeParse({ ...role, experienceMin: 8, experienceMax: 3 }).success).toBe(
      false
    );
    expect(quoteRoleSchema.safeParse({ ...role, vacancies: 0 }).success).toBe(false);
  });

  it('needs at least one role and a timeline; reads back what it stored', () => {
    expect(
      assistedHiringRequirementsSchema.safeParse({ roles: [], hiringTimeline: 'FLEXIBLE' }).success
    ).toBe(false);
    const stored = { roles: [role], hiringTimeline: 'WITHIN_A_MONTH', industry: 'Retail' };
    expect(readRequirements(stored)?.roles[0].title).toBe('Sales Executive');
    expect(readRequirements('nonsense')).toBeNull();
    expect(readRequirements(null)).toBeNull();
  });

  it('summarises the roles in a line each', () => {
    const summary = requirementsSummary(
      assistedHiringRequirementsSchema.parse({ roles: [role], hiringTimeline: 'IMMEDIATE' })
    );
    expect(summary).toContain('Sales Executive: 3 vacancies (Mid level · ₹5–10 lakh · Pune)');
    expect(summary).toContain('Hiring: Immediately');
  });
});

describe('an offer’s roles', () => {
  const requirements = assistedHiringRequirementsSchema.parse({
    roles: [
      {
        title: 'Accountant',
        vacancies: 1,
        level: 'MID',
        ctcBand: '5-10',
        skills: ['Tally', 'GST'],
        locations: ['Mumbai'],
        workMode: 'ONSITE',
        notes: 'CA Inter preferred',
      },
      { title: 'Driver', vacancies: 10, level: 'ENTRY', ctcBand: '0-3' },
    ],
    hiringTimeline: 'FLEXIBLE',
  });

  it('starts from the quote, each role with its suggested candidates and its place there', () => {
    const roles = offerRolesFromQuote(requirements, rule);
    expect(roles.map((r) => r.profilesCommitted)).toEqual([5, 30]);
    expect(roles.map((r) => r.quoteRole)).toEqual([0, 1]);
    expect(totalVacancies(roles)).toBe(11);
    expect(totalProfiles(roles)).toBe(35);
  });

  it('gives the customer its roles without where their briefs start', () => {
    const roles = offerRolesFromQuote(requirements, rule);
    const theirs = customerOfferRoles(JSON.parse(JSON.stringify(roles)));
    expect(theirs).toEqual(roles.map(({ quoteRole: _from, ...role }) => role));
    expect(theirs[0]).not.toHaveProperty('quoteRole');
    expect(customerOfferRoles(null)).toEqual([]);
  });

  it('takes a quote role, a blank brief, or neither from an older page', () => {
    const role = { title: 'Driver', vacancies: 1, profilesCommitted: 5 };
    expect(offerRoleSchema.parse({ ...role, quoteRole: 2 }).quoteRole).toBe(2);
    expect(offerRoleSchema.parse({ ...role, quoteRole: null }).quoteRole).toBeNull();
    expect(offerRoleSchema.parse(role)).not.toHaveProperty('quoteRole');
    expect(offerRoleSchema.safeParse({ ...role, quoteRole: -1 }).success).toBe(false);
    expect(offerRoleSchema.safeParse({ ...role, quoteRole: 25 }).success).toBe(false);
  });

  it('reads back stored roles, and nothing for anything else', () => {
    const roles = offerRolesFromQuote(requirements, rule);
    expect(readOfferRoles(JSON.parse(JSON.stringify(roles)))).toHaveLength(2);
    expect(readOfferRoles({ not: 'roles' })).toEqual([]);
  });
});

describe('the brief a paid offer’s role starts with', () => {
  const full = {
    title: 'Accountant',
    vacancies: 2,
    level: 'MID',
    ctcBand: '5-10',
    locations: ['Mumbai'],
    workMode: 'ONSITE',
    employmentType: 'FULL_TIME',
    experienceMin: 3,
    experienceMax: 6,
    skills: ['Tally', 'GST'],
    notes: 'CA Inter preferred',
  };
  const quote = (...roles: object[]) =>
    assistedHiringRequirementsSchema.parse({
      roles: roles.map((r) => ({ ...full, ...r })),
      hiringTimeline: 'WITHIN_A_MONTH',
    });
  /** Each row's title, with the places and skills its brief starts with */
  const starts = (roles: OfferRole[], requirements: ReturnType<typeof quote>) =>
    roleRowsFromOffer('req-1', roles, requirements).map((row) => [
      row.title,
      row.locations ?? null,
      row.mustHaveSkills ?? null,
    ]);
  /** As an offer from before 30 Nov 2026, which didn't say where its roles came from */
  const older = (roles: OfferRole[]) => roles.map(({ quoteRole: _from, ...role }) => role);

  const three = quote(
    { title: 'Accountant', locations: ['Mumbai'], skills: ['Tally'] },
    { title: 'Driver', locations: ['Pune'], skills: ['LMV licence'] },
    { title: 'Cook', locations: ['Delhi'], skills: ['North Indian'] }
  );
  const twins = quote(
    { title: 'Sales Executive', locations: ['Delhi'], skills: ['Hindi'] },
    { title: 'Sales Executive', locations: ['Mumbai'], skills: ['Marathi'] }
  );

  it('has everything the quote gave for it, and the band as its salary', () => {
    const asked = quote({});
    const [row] = roleRowsFromOffer('req-1', offerRolesFromQuote(asked, rule), asked);
    expect(row).toEqual({
      requestId: 'req-1',
      position: 0,
      title: 'Accountant',
      vacancies: 2,
      level: 'MID',
      ctcBand: '5-10',
      profilesCommitted: 6,
      ctcMin: 5,
      ctcMax: 10,
      mustHaveSkills: ['Tally', 'GST'],
      locations: ['Mumbai'],
      workMode: 'ONSITE',
      employmentType: 'FULL_TIME',
      experienceMin: 3,
      experienceMax: 6,
      notes: 'CA Inter preferred',
    });
    // Still to be written and sent: nothing above marks it as in
    expect(row).not.toHaveProperty('briefSubmittedAt');
  });

  it('keeps the others’ details when a role is removed from the offer', () => {
    const roles = offerRolesFromQuote(three, rule);
    expect(starts(roles.slice(1), three)).toEqual([
      ['Driver', ['Pune'], ['LMV licence']],
      ['Cook', ['Delhi'], ['North Indian']],
    ]);
    expect(starts([roles[0], roles[2]], three)).toEqual([
      ['Accountant', ['Mumbai'], ['Tally']],
      ['Cook', ['Delhi'], ['North Indian']],
    ]);
  });

  it('never takes the details of another role with the same name', () => {
    expect(starts(offerRolesFromQuote(twins, rule).slice(1), twins)).toEqual([
      ['Sales Executive', ['Mumbai'], ['Marathi']],
    ]);
  });

  it('keeps its details when renamed, unless staff start it blank or from another', () => {
    const [accountant] = offerRolesFromQuote(three, rule);
    const renamed = { ...accountant, title: 'Senior Accountant' };
    expect(starts([renamed], three)).toEqual([['Senior Accountant', ['Mumbai'], ['Tally']]]);
    expect(starts([{ ...renamed, quoteRole: 2 }], three)).toEqual([
      ['Senior Accountant', ['Delhi'], ['North Indian']],
    ]);
    // Blank but for the salary it was sold on
    const [blank] = roleRowsFromOffer('req-1', [{ ...renamed, quoteRole: null }], three);
    expect(blank).toMatchObject({ level: 'MID', ctcBand: '5-10', ctcMin: 5, ctcMax: 10 });
    expect(blank).not.toHaveProperty('mustHaveSkills');
    expect(blank).not.toHaveProperty('notes');
  });

  it('takes the salary from the offer’s band, not the quote’s', () => {
    const [role] = offerRolesFromQuote(three, rule);
    const salaries = (['0-3', '15-30', '70+'] as const).map((ctcBand) => {
      const [row] = roleRowsFromOffer('req-1', [{ ...role, ctcBand }], three);
      return [row.ctcMin, row.ctcMax];
    });
    expect(salaries).toEqual([
      [null, 3],
      [15, 30],
      [70, null],
    ]);
  });

  it('gives a role added on the offer its band’s level and salary only', () => {
    const added = {
      title: 'CFO',
      vacancies: 1,
      ctcBand: '50-70' as const,
      profilesCommitted: 3,
      quoteRole: null,
    };
    expect(roleRowsFromOffer('req-1', [added], three)).toEqual([
      {
        requestId: 'req-1',
        position: 0,
        title: 'CFO',
        vacancies: 1,
        level: 'EXECUTIVE',
        ctcBand: '50-70',
        profilesCommitted: 3,
        ctcMin: 50,
        ctcMax: 70,
      },
    ]);
  });

  it('starts blank when the quote has no such role, or can’t be read', () => {
    const [role] = offerRolesFromQuote(three, rule);
    expect(starts([{ ...role, quoteRole: 9 }], three)).toEqual([['Accountant', null, null]]);
    expect(roleRowsFromOffer('req-1', [role], null)[0]).not.toHaveProperty('locations');
  });

  it('matches an older offer by name, and leaves a doubtful one blank', () => {
    const roles = older(offerRolesFromQuote(three, rule));
    // Removed or renamed roles no longer move the others
    expect(starts(roles.slice(1), three)).toEqual([
      ['Driver', ['Pune'], ['LMV licence']],
      ['Cook', ['Delhi'], ['North Indian']],
    ]);
    expect(starts([{ ...roles[0], title: 'Auditor' }, roles[1]], three)).toEqual([
      ['Auditor', null, null],
      ['Driver', ['Pune'], ['LMV licence']],
    ]);
    // Two with one name: in order while both are there, blank once one went
    const both = older(offerRolesFromQuote(twins, rule));
    expect(starts(both, twins)).toEqual([
      ['Sales Executive', ['Delhi'], ['Hindi']],
      ['Sales Executive', ['Mumbai'], ['Marathi']],
    ]);
    expect(starts(both.slice(1), twins)).toEqual([['Sales Executive', null, null]]);
  });
});

describe('words', () => {
  it('names one role, or the first with how many more', () => {
    expect(requestRoleTitle([{ title: 'Accountant' }])).toBe('Accountant');
    expect(
      requestRoleTitle([{ title: 'Accountant' }, { title: 'Driver' }, { title: 'Cook' }])
    ).toBe('Accountant (+2 more)');
    expect(rolesPhrase([{ title: 'Driver', vacancies: 3 }])).toBe('Driver (3 vacancies)');
    expect(
      rolesPhrase([
        { title: 'A', vacancies: 1 },
        { title: 'B', vacancies: 1 },
      ])
    ).toBe('2 roles: A and B');
  });

  it('describes a role in a line', () => {
    expect(
      roleDetail({ level: 'SENIOR', ctcBand: '15-30', locations: ['Pune'], workMode: 'HYBRID' })
    ).toBe('Senior · ₹15–30 lakh · Pune · Hybrid');
    expect(roleDetail({})).toBe('');
  });

  it('reads a Hire Adda candidate’s highest qualification from their education', () => {
    expect(
      qualificationOf([
        { degree: 'B.Com', institution: 'Pune University', endDate: '2015-05-01' },
        {
          degree: 'MBA',
          field: 'Finance',
          institution: 'IIM Indore',
          endDate: '2019-04-01',
        },
      ])
    ).toBe('MBA in Finance, IIM Indore, 2019');
    expect(qualificationOf([])).toBeNull();
    expect(qualificationOf('not a list')).toBeNull();
  });
});

describe('a role update', () => {
  const role = {
    title: 'Accountant',
    requirementText: null,
    mustHaveSkills: ['Tally'],
    vacancies: 2,
    ctcMin: null,
  };

  it('keeps only what changed, and never clears a title', () => {
    const { data, changed } = roleChanges(
      role,
      { title: '  ', requirementText: 'Books and GST filing', mustHaveSkills: ['Tally', 'Tally'] },
      { terms: false }
    );
    expect(changed).toEqual(['requirementText']);
    expect(data).toEqual({ requirementText: 'Books and GST filing' });
  });

  it('leaves what was sold to the team', () => {
    expect(roleChanges(role, { vacancies: 5 }, { terms: false }).changed).toEqual([]);
    expect(roleChanges(role, { vacancies: 5 }, { terms: true }).changed).toEqual(['vacancies']);
  });

  it('keeps its ranges in order with what it already holds', () => {
    const held = { ...role, experienceMin: 2, experienceMax: 5, ctcMin: 4, ctcMax: 6 };
    // Only the least experience sent, above the most the role holds
    expect(() => roleChanges(held, { experienceMin: 8 }, { terms: false })).toThrow(
      'The lower experience figure is above the higher one.'
    );
    expect(() => roleChanges(held, { ctcMax: 3 }, { terms: false })).toThrow(
      'The lower salary figure is above the higher one.'
    );
    // Both moved together is fine, and so is clearing one
    expect(
      roleChanges(held, { experienceMin: 8, experienceMax: 10 }, { terms: false }).changed
    ).toEqual(['experienceMin', 'experienceMax']);
    expect(roleChanges(held, { experienceMax: null }, { terms: false }).changed).toEqual([
      'experienceMax',
    ]);
  });

  it('counts a brief in once it has a real title and a description', () => {
    expect(roleBriefFilled({ title: 'Accountant', requirementText: 'Books' })).toBe(true);
    expect(roleBriefFilled({ title: 'To be discussed on call', requirementText: 'Books' })).toBe(
      false
    );
    expect(roleBriefFilled({ title: 'Accountant', requirementText: '  ' })).toBe(false);
  });
});
