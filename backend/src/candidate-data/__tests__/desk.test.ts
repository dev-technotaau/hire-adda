/**
 * The candidate data desk (9 Nov 2026): what a filter means, who it finds,
 * how a field reads in an export, and which fields an admin may ask for.
 */
jest.mock('../../config/env', () => ({ env: { FRONTEND_URL: 'https://hireadda.in/' } }));

import type { Prisma } from '@prisma/client';
import { candidateFilterSchema, candidateWhere, filtersInUse, spellings } from '../filters';
import {
  FIELDS,
  FIELD_BY_KEY,
  PRESETS,
  day,
  isPrivateField,
  resolveFields,
  selectFor,
  type CandidateRecord,
} from '../fields';

const now = new Date('2026-11-09T00:00:00Z');
const parts = (w: Prisma.CandidateProfileWhereInput) =>
  w.AND as Prisma.CandidateProfileWhereInput[];

describe('the filters', () => {
  it('read a query string', () => {
    const f = candidateFilterSchema.parse({
      q: '  asha ',
      keywords: '   ',
      skills: 'java, react ,',
      expMin: '2',
      relocate: 'true',
      noticePeriods: 'IMMEDIATE,THIRTY_DAYS',
      minCompleteness: '',
    });
    expect(f.q).toBe('asha');
    expect(f.keywords).toBeUndefined();
    expect(f.skills).toEqual(['java', 'react']);
    expect(f.expMin).toBe(2);
    expect(f.relocate).toBe(true);
    expect(f.noticePeriods).toEqual(['IMMEDIATE', 'THIRTY_DAYS']);
    expect(f.minCompleteness).toBeUndefined();
  });

  it('read lists and flags from a body', () => {
    const f = candidateFilterSchema.parse({
      skills: ['Java'],
      workModes: ['REMOTE'],
      hasCv: false,
    });
    expect(f.skills).toEqual(['Java']);
    expect(f.workModes).toEqual(['REMOTE']);
    expect(f.hasCv).toBe(false);
  });

  it('refuse what is not a choice or a date', () => {
    expect(() => candidateFilterSchema.parse({ noticePeriods: 'SOON' })).toThrow();
    expect(() => candidateFilterSchema.parse({ registeredFrom: 'yesterday' })).toThrow();
  });

  it('say which were set', () => {
    expect(filtersInUse({ q: 'asha', skills: [], relocate: undefined })).toEqual({ q: 'asha' });
  });
});

describe('who a filter finds', () => {
  it('active candidates who have not asked to be deleted, by default', () => {
    expect(parts(candidateWhere({}, { canPrivate: false, now }))[0]).toEqual({
      user: { role: 'CANDIDATE', deletionRequestedAt: null, isActive: true, isSuspended: false },
    });
  });

  it('everyone else too with status "all", still never the deleted', () => {
    expect(parts(candidateWhere({ status: 'all' }, { canPrivate: false, now }))[0]).toEqual({
      user: { role: 'CANDIDATE', deletionRequestedAt: null },
    });
  });

  it('by name only, without private details', () => {
    const text = JSON.stringify(
      candidateWhere({ q: 'asha@example.com' }, { canPrivate: false, now })
    );
    expect(text).toContain('firstName');
    expect(text).not.toContain('"email"');
    expect(text).not.toContain('mobileNumber');
  });

  it('by email or phone too, with private details', () => {
    const text = JSON.stringify(
      candidateWhere({ q: '+91 98765 43210' }, { canPrivate: true, now })
    );
    expect(text).toContain('"email"');
    expect(text).toContain('"mobileNumber":{"contains":"919876543210"}');
  });

  it('any skill, or every skill', () => {
    const any = parts(candidateWhere({ skills: ['react'] }, { canPrivate: false, now }));
    expect(any[1]).toEqual({ OR: [{ skills: { hasSome: spellings('react') } }] });
    const all = parts(
      candidateWhere({ skills: ['react', 'node'], skillMatch: 'all' }, { canPrivate: false, now })
    );
    expect(all[1]).toEqual({
      AND: [
        { skills: { hasSome: spellings('react') } },
        { skills: { hasSome: spellings('node') } },
      ],
    });
  });

  it('an experience range typed the wrong way round', () => {
    expect(parts(candidateWhere({ expMin: 8, expMax: 3 }, { canPrivate: false, now }))[1]).toEqual({
      experienceYears: { gte: 3, lte: 8 },
    });
  });

  it('candidates who have not said their salary, under a budget', () => {
    expect(parts(candidateWhere({ salaryUpTo: 600000 }, { canPrivate: false, now }))[1]).toEqual({
      OR: [{ expectedSalaryMin: null }, { expectedSalaryMin: { lte: 600000 } }],
    });
  });

  it('only the candidates ticked', () => {
    const ids = ['5b0c3a52-8f0e-4a51-9d37-0f3c2a1b9e11'];
    expect(parts(candidateWhere({}, { canPrivate: false, ids, now }))[1]).toEqual({
      userId: { in: ids },
    });
  });

  it('activity counted back from now', () => {
    expect(
      parts(candidateWhere({ activeWithinDays: 7 }, { canPrivate: false, now }))[0]
    ).toMatchObject({ user: { lastActiveAt: { gte: new Date('2026-11-02T00:00:00Z') } } });
  });
});

describe('spellings', () => {
  it('cover how a tag is usually written', () => {
    expect(spellings('react native')).toEqual(
      expect.arrayContaining(['react native', 'React Native', 'REACT NATIVE', 'React native'])
    );
  });
});

describe('the fields', () => {
  const record = {
    userId: 'u1',
    headline: 'Java developer',
    experienceYears: 4.25,
    skills: ['Java', 'React'],
    noticePeriod: 'THIRTY_DAYS',
    highestEducationLevel: 'BACHELORS',
    highestDegree: 'BTECH_BE',
    category: 'OBC',
    resume: 'https://files.example/r.pdf',
    generatedResumeUrl: null,
    preferredJobType: ['FULL_TIME', 'CONTRACT'],
    experience: [
      { role: 'Developer', company: 'Infosys', startDate: '2020-01-15', isCurrent: true },
      { company: 'TCS', role: 'Intern', startDate: '2019-06-01', endDate: '2019-12-01' },
      'not an entry',
    ],
    user: {
      firstName: 'Asha',
      lastName: 'Verma',
      mobileNumber: '+919876543210',
      whatsappNumber: null,
      isWhatsappVerified: true,
      isActive: true,
      isSuspended: false,
      createdAt: new Date('2026-11-08T20:00:00Z'),
    },
  } as unknown as CandidateRecord;
  const value = (key: string) => FIELD_BY_KEY.get(key)!.value(record);

  it('read as people expect', () => {
    expect(value('name')).toBe('Asha Verma');
    expect(value('experienceYears')).toBe(4.3);
    expect(value('skills')).toBe('Java, React');
    expect(value('noticePeriod')).toBe('30 days');
    expect(value('highestEducation')).toBe('Bachelor’s');
    expect(value('highestDegree')).toBe('B.Tech / B.E.');
    expect(value('category')).toBe('OBC');
    expect(value('hasCv')).toBe('Yes');
    expect(value('jobTypes')).toBe('Full time, Contract');
    expect(value('whatsapp')).toBe('+919876543210');
    expect(value('accountStatus')).toBe('Active');
    expect(value('staffLink')).toBe('https://hireadda.in/super-admin/users/u1');
  });

  it('put dates in India time', () => {
    // 20:00 UTC on the 8th is past midnight in India
    expect(value('registeredAt')).toBe('2026-11-09');
    expect(day(null)).toBeNull();
    expect(day('not a date')).toBeNull();
  });

  it('write each work history entry, skipping what is not one', () => {
    expect(value('workHistory')).toBe(
      'Developer at Infosys (Jan 2020 – Present); Intern at TCS (Jun 2019 – Dec 2019)'
    );
  });

  it('have one key each, and the sets only use real ones', () => {
    const keys = FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const preset of PRESETS) {
      for (const key of preset.fields) expect(FIELD_BY_KEY.has(key)).toBe(true);
    }
  });

  it('keep contact details, salary and personal details private', () => {
    for (const key of [
      'email',
      'mobile',
      'address',
      'currentSalary',
      'dob',
      'gender',
      'category',
    ]) {
      expect(isPrivateField(FIELD_BY_KEY.get(key)!)).toBe(true);
    }
    for (const key of ['name', 'skills', 'location', 'hasCv']) {
      expect(isPrivateField(FIELD_BY_KEY.get(key)!)).toBe(false);
    }
  });

  it('refuse unknown fields, and private ones without the grant', () => {
    expect(resolveFields(['name', 'email', 'nope'], false)).toMatchObject({
      unknown: ['nope'],
      refused: ['email'],
    });
    expect(resolveFields(['name', 'email'], true).refused).toEqual([]);
  });

  it('read the JSON columns only for the fields that show them', () => {
    expect(selectFor([FIELD_BY_KEY.get('name')!])).not.toHaveProperty('experience');
    const select = selectFor([FIELD_BY_KEY.get('workHistory')!, FIELD_BY_KEY.get('applications')!]);
    expect(select).toHaveProperty('experience', true);
    expect(select).toHaveProperty('_count');
  });
});
