/**
 * Assisted Hiring's roles (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md):
 * the candidates an offer suggests per role, a role's cap and progress, the
 * quote form's checks, the words the emails and pages use, and what a role
 * update changes.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import {
  assistedHiringRequirementsSchema,
  isLegacyRequest,
  offerRolesFromQuote,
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
  suggestedProfiles,
  totalProfiles,
  totalVacancies,
} from '../assisted-hiring-roles';

const rule = { profilesPerVacancy: 3, minProfilesPerRole: 5, maxProfilesPerRole: 60 };

describe('candidates per role', () => {
  it('suggests 3 per vacancy, never fewer than 5 nor more than 60', () => {
    expect(suggestedProfiles(1, rule)).toBe(5);
    expect(suggestedProfiles(2, rule)).toBe(6);
    expect(suggestedProfiles(5, rule)).toBe(15);
    expect(suggestedProfiles(10, rule)).toBe(30);
    expect(suggestedProfiles(25, rule)).toBe(60);
    expect(suggestedProfiles(0, rule)).toBe(5);
    expect(suggestedProfiles(Number.NaN, rule)).toBe(5);
  });

  it('follows the settings', () => {
    expect(
      suggestedProfiles(4, { profilesPerVacancy: 2, minProfilesPerRole: 3, maxProfilesPerRole: 6 })
    ).toBe(6);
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

  it('starts from the quote, each role with its suggested candidates', () => {
    const roles = offerRolesFromQuote(requirements, rule);
    expect(roles.map((r) => r.profilesCommitted)).toEqual([5, 30]);
    expect(totalVacancies(roles)).toBe(11);
    expect(totalProfiles(roles)).toBe(35);
  });

  it('reads back stored roles, and nothing for anything else', () => {
    const roles = offerRolesFromQuote(requirements, rule);
    expect(readOfferRoles(JSON.parse(JSON.stringify(roles)))).toHaveLength(2);
    expect(readOfferRoles({ not: 'roles' })).toEqual([]);
  });

  it('starts each request role’s brief from the quote’s role with the same title', () => {
    const rows = roleRowsFromOffer(
      'req-1',
      [
        { title: 'Accountant', vacancies: 1, profilesCommitted: 5 },
        { title: 'Delivery Driver', vacancies: 10, profilesCommitted: 30 },
      ],
      requirements
    );
    expect(rows[0]).toMatchObject({
      requestId: 'req-1',
      position: 0,
      level: 'MID',
      ctcBand: '5-10',
      mustHaveSkills: ['Tally', 'GST'],
      locations: ['Mumbai'],
      workMode: 'ONSITE',
      notes: 'CA Inter preferred',
    });
    // Renamed on the offer: the quote's details don't carry over
    expect(rows[1]).toMatchObject({ position: 1, level: null, ctcBand: null });
    expect(rows[1]).not.toHaveProperty('mustHaveSkills');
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
