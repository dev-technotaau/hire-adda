import {
  anyOfClauses,
  enumCondition,
  isEnumPicks,
  picksOf,
  textAnyOfClause,
  textPicksOf,
} from '../filter-picks';

const WorkMode = { ON_SITE: 'ON_SITE', REMOTE: 'REMOTE', HYBRID: 'HYBRID' };

describe('picksOf', () => {
  it.each([
    ['one value', 'REMOTE', ['REMOTE']],
    ['a comma', 'REMOTE,HYBRID', ['REMOTE', 'HYBRID']],
    ['a pipe', 'REMOTE|HYBRID', ['REMOTE', 'HYBRID']],
    ['a repeated parameter', ['REMOTE', 'HYBRID'], ['REMOTE', 'HYBRID']],
  ])('reads %s as any of them', (_, raw, picked) => {
    expect(picksOf(raw)).toEqual({ picked, except: [] });
  });

  it('reads "!" as except', () => {
    expect(picksOf('REMOTE,!HYBRID')).toEqual({ picked: ['REMOTE'], except: ['HYBRID'] });
  });

  it('finds nothing in nothing', () => {
    for (const raw of [undefined, null, '', ',|,', 7]) {
      expect(picksOf(raw)).toEqual({ picked: [], except: [] });
    }
  });

  it('drops repeats, and keeps a query small whatever an address holds', () => {
    expect(picksOf('A,A,B').picked).toEqual(['A', 'B']);
    const many = Array.from({ length: 500 }, (_, i) => `v${i}`).join(',');
    expect(picksOf(many).picked).toHaveLength(50);
  });
});

describe('textPicksOf', () => {
  it('keeps a comma inside a value', () => {
    expect(textPicksOf('Health, Wellness and Fitness')).toEqual(['Health, Wellness and Fitness']);
  });

  it('splits on "|" alone', () => {
    expect(textPicksOf('Health, Wellness and Fitness|Banking')).toEqual([
      'Health, Wellness and Fitness',
      'Banking',
    ]);
  });

  it('caps what it keeps', () => {
    const many = Array.from({ length: 500 }, (_, i) => `v${i}`).join('|');
    expect(textPicksOf(many)).toHaveLength(50);
  });
});

describe('anyOfClauses', () => {
  it('asks for any pick and none of the exceptions', () => {
    expect(anyOfClauses('workMode', 'REMOTE|HYBRID,!ON_SITE')).toEqual({
      filter: [{ terms: { workMode: ['REMOTE', 'HYBRID'] } }],
      mustNot: [{ terms: { workMode: ['ON_SITE'] } }],
    });
  });

  it('adds nothing without picks', () => {
    expect(anyOfClauses('workMode', undefined)).toEqual({ filter: [], mustNot: [] });
  });
});

describe('textAnyOfClause', () => {
  it('matches whole values in any case', () => {
    expect(textAnyOfClause('industry', 'Banking|Health, Wellness and Fitness')).toEqual({
      bool: {
        should: [
          { term: { industry: { value: 'Banking', case_insensitive: true } } },
          {
            term: {
              industry: { value: 'Health, Wellness and Fitness', case_insensitive: true },
            },
          },
        ],
        minimum_should_match: 1,
      },
    });
  });

  it('is null without picks', () => {
    expect(textAnyOfClause('industry', '')).toBeNull();
  });
});

describe('enumCondition', () => {
  it('asks the database for any pick and none of the exceptions', () => {
    expect(enumCondition('REMOTE|HYBRID,!ON_SITE', WorkMode)).toEqual({
      in: ['REMOTE', 'HYBRID'],
      notIn: ['ON_SITE'],
    });
  });

  it('drops a value Prisma would throw on, so asking only for one matches nothing', () => {
    expect(enumCondition('REMOTE,MOON', WorkMode)).toEqual({ in: ['REMOTE'] });
    expect(enumCondition('MOON', WorkMode)).toEqual({ in: [] });
  });
});

describe('isEnumPicks', () => {
  it.each(['REMOTE', 'REMOTE,HYBRID', 'REMOTE|HYBRID', '!REMOTE', 'REMOTE,!HYBRID'])(
    'accepts %s',
    (raw) => {
      expect(isEnumPicks(raw, WorkMode)).toBe(true);
    }
  );

  it.each(['', ',', 'MOON', 'REMOTE,MOON', 'remote'])('refuses "%s"', (raw) => {
    expect(isEnumPicks(raw, WorkMode)).toBe(false);
  });
});
