const queryRaw = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));

import { Prisma } from '@prisma/client';
import {
  CLICK_ID_TYPES,
  adClickSql,
  isAdClick,
  mediumSql,
  sourceOf,
  sourceSql,
} from '../click-ids';
import { attributionReport } from '../reports';
import { conversionsScopeOf } from '../scope';

type Row = Record<'utmSource' | 'utmMedium' | 'referrer' | 'clickIdType', string | null>;

/** Works out one of the SQL expressions over a row, so the two copies of the rules can be compared */
function evaluate(sql: string, row: Row): unknown {
  const tokens = sql.match(/'[^']*'|"\w+"|~\*|[(),]|\w+(?=\.)|\w+|\./g)!;
  let at = 0;
  const eat = (t: string) => {
    if (tokens[at] !== t) throw new Error(`expected ${t}, found ${tokens[at]} at ${at}`);
    at++;
  };
  const list = (): unknown[] => {
    eat('(');
    const out = [value()];
    while (tokens[at] === ',') out.push((at++, value()));
    eat(')');
    return out;
  };
  function value(): unknown {
    const t = tokens[at++];
    if (t.startsWith("'")) return t.slice(1, -1);
    if (t.startsWith('"')) return row[t.slice(1, -1) as keyof Row];
    if (t === 'v' || t === 'e') return (eat('.'), value());
    if (t === 'COALESCE') return list().find((x) => x !== null) ?? null;
    if (t === 'NULLIF') {
      const [a, b] = list();
      return a === b ? null : a;
    }
    if (t === 'CASE') {
      const subject = tokens[at] === 'WHEN' ? undefined : value();
      let result: unknown = null;
      let found = false;
      while (tokens[at] === 'WHEN') {
        at++;
        const hit = subject === undefined ? condition() : value() === subject;
        eat('THEN');
        const then = value();
        if (hit && !found) [result, found] = [then, true];
      }
      if (tokens[at] === 'ELSE') {
        at++;
        const other = value();
        if (!found) result = other;
      }
      eat('END');
      return result;
    }
    throw new Error(`unexpected ${t}`);
  }
  function condition(): boolean {
    let ok = comparison();
    while (tokens[at] === 'OR') {
      at++;
      const next = comparison();
      ok = ok || next;
    }
    return ok;
  }
  function comparison(): boolean {
    const left = value();
    const op = tokens[at++];
    if (op === 'IS') return (eat('NOT'), eat('NULL'), left !== null);
    if (op === 'IN') return list().includes(left);
    if (op === 'NOT') return (eat('IN'), !list().includes(left));
    if (op === '~*') return new RegExp(value() as string, 'i').test(left as string);
    throw new Error(`unexpected ${op}`);
  }
  // A condition comes in brackets; an expression doesn't
  let out: unknown;
  if (tokens[0] === '(') {
    eat('(');
    out = condition();
    eat(')');
  } else out = value();
  if (at !== tokens.length) throw new Error(`left over: ${tokens.slice(at).join(' ')}`);
  return out;
}

const row = (o: Partial<Row> = {}): Row => ({
  utmSource: null,
  utmMedium: null,
  referrer: null,
  clickIdType: null,
  ...o,
});

describe('isAdClick', () => {
  it('takes a tag only ads carry as proof', () => {
    for (const t of ['gclid', 'msclkid', 'ttclid', 'li_fat_id']) expect(isAdClick(t)).toBe(true);
  });

  it('takes Facebook’s and Pinterest’s as an ad only when the link says it was paid for', () => {
    expect(isAdClick('fbclid')).toBe(false);
    expect(isAdClick('fbclid', 'social')).toBe(false);
    expect(isAdClick('epik')).toBe(false);
    for (const m of ['paid_social', 'cpc', 'Paid', 'paid-social', 'cpm', 'ads', 'sponsored']) {
      expect(isAdClick('fbclid', m)).toBe(true);
    }
  });

  it('says no without a tag it knows', () => {
    expect(isAdClick(null, 'cpc')).toBe(false);
    expect(isAdClick('constructor')).toBe(false);
  });
});

describe('sourceOf', () => {
  it('names the link’s own source first', () => {
    expect(sourceOf(row({ utmSource: 'diwali', referrer: 'facebook.com' }))).toBe('diwali');
  });

  it('names a Facebook visit whose browser hides the site', () => {
    expect(sourceOf(row({ clickIdType: 'fbclid', referrer: 'facebook.com' }))).toBe('facebook.com');
    expect(sourceOf(row({ clickIdType: 'fbclid' }))).toBe('facebook or instagram');
    expect(sourceOf(row())).toBe('(direct)');
  });

  it('names an ad by its platform, not as a visit from its site', () => {
    expect(sourceOf(row({ clickIdType: 'gclid', referrer: 'google.com' }))).toBe('google');
  });
});

describe('the SQL copies', () => {
  const rows = [null, ...CLICK_ID_TYPES].flatMap((clickIdType) =>
    [null, 'google.com', 'facebook.com'].flatMap((referrer) =>
      [null, '', 'newsletter'].flatMap((utmSource) =>
        [null, '', 'social', 'paid_social', 'CPC', 'email'].map((utmMedium) => ({
          clickIdType,
          referrer,
          utmSource,
          utmMedium,
        }))
      )
    )
  );

  it.each([undefined, 'v', 'e'] as const)(
    'agree with the code on every kind of visit (%s)',
    (a) => {
      for (const r of rows) {
        expect(evaluate(sourceSql(a).sql, r)).toBe(sourceOf(r));
        if (r.clickIdType) {
          expect(evaluate(adClickSql(a).sql, r)).toBe(isAdClick(r.clickIdType, r.utmMedium));
        }
      }
    }
  );

  it('give the medium beside the source', () => {
    const medium = (o: Partial<Row>) => evaluate(mediumSql().sql, row(o));
    expect(medium({ utmMedium: 'email', clickIdType: 'gclid' })).toBe('email');
    expect(medium({ clickIdType: 'gclid', referrer: 'google.com' })).toBe('cpc');
    expect(medium({ clickIdType: 'fbclid' })).toBe('referral');
    expect(medium({ referrer: 'some-blog.example' })).toBe('referral');
    // ChatGPT's links say utm_source=chatgpt.com and no medium: one row with its other visits
    expect(medium({ utmSource: 'chatgpt.com' })).toBe('referral');
    expect(medium({ utmSource: '' })).toBe('(none)');
    expect(medium({})).toBe('(none)');
  });

  it('take nothing from outside', () => {
    expect([sourceSql(), mediumSql('v'), adClickSql()].flatMap((s) => s.values)).toEqual([]);
  });
});

describe('attributionReport', () => {
  it('lists only ads under ad clicks', async () => {
    const asked: string[] = [];
    queryRaw.mockImplementation((strings: TemplateStringsArray, ...values: unknown[]) => {
      const { sql } = Prisma.sql(strings, ...(values as Prisma.Sql[]));
      asked.push(sql);
      if (!sql.includes('"clickIdType" AS type')) return Promise.resolve([]);
      return Promise.resolve([{ type: 'gclid', n: sql.includes('"PageView" v') ? 3n : 1n }]);
    });
    const report = await attributionReport(conversionsScopeOf({}));
    expect(report.paidClicks).toEqual([{ type: 'gclid', visits: 3, conversions: 1 }]);
    const [visits, conversions] = asked.filter((s) => s.includes('"clickIdType" AS type'));
    expect(visits).toContain(adClickSql('v').sql);
    expect(conversions).toContain(adClickSql().sql);
  });
});
