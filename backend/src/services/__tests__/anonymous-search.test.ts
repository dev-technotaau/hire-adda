/**
 * An anonymous candidate in an employer's CV search (services/anonymous-search.ts;
 * STAGE-FEATURES EP4): matched, and left out, only by fields that can't say
 * who they are, whatever the employer types.
 */
import { textQuery, type SearchFields } from '../../lib/search-query';
import { NO_FIELD, anonymousSafeFields, isIdentityField } from '../anonymous-search';

/** The CV search's "all" fields and scopes, as search.service defines them */
const COMPANY = ['currentCompany', 'experienceText'];
const ALL: SearchFields = {
  phrase: ['fullName^3', 'headline.exact^2', 'currentRole.exact^2', 'headline', 'currentRole'],
  primary: ['fullName^4', 'headline^3', 'currentRole^3', 'skills.text^3', 'currentCompany^2'],
  all: [
    'fullName^4',
    'headline^3',
    'currentRole^3',
    'skills.text^3',
    'skills^3',
    'currentCompany^2',
    'experienceText^1.5',
    'educationText',
    'certificationText',
    'currentLocation^0.5',
    'bio',
  ],
  fuzzy: ['fullName^2', 'headline^2', 'currentRole^2', 'skills.text^2', 'currentCompany'],
  prefix: 'headline.exact',
  partial: 'currentRole.autocomplete',
  exactKeyword: 'currentRole.keyword',
  scopes: {
    name: ['fullName'],
    title: ['headline', 'currentRole'],
    skill: ['skills.text', 'skills'],
    company: COMPANY,
    employer: COMPANY,
    location: ['currentLocation'],
  },
};
const BY_COMPANY: SearchFields = {
  phrase: ['currentCompany.exact^2', 'currentCompany', 'experienceText'],
  primary: ['currentCompany^3'],
  all: ['currentCompany^3', 'experienceText^2'],
  fuzzy: ['currentCompany'],
  partial: 'currentCompany.autocomplete',
  exactKeyword: 'currentCompany.keyword',
  scopes: ALL.scopes,
};

/** Every field name a query clause reads */
function fieldsIn(clause: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(clause)) {
    for (const c of clause) fieldsIn(c, out);
  } else if (clause && typeof clause === 'object') {
    for (const [k, v] of Object.entries(clause as Record<string, unknown>)) {
      if (k === 'fields' && Array.isArray(v)) {
        for (const f of v) out.add(String(f));
      } else if (['match', 'match_phrase', 'match_phrase_prefix', 'term', 'prefix'].includes(k)) {
        for (const f of Object.keys(v as object)) out.add(f);
      }
      fieldsIn(v, out);
    }
  }
  return out;
}

describe('anonymousSafeFields', () => {
  it('knows the fields that say who someone is', () => {
    expect(isIdentityField('fullName^4')).toBe(true);
    expect(isIdentityField('currentCompany.keyword')).toBe(true);
    expect(isIdentityField('headline.exact^2')).toBe(true);
    expect(isIdentityField('experienceText^1.5')).toBe(true);
    expect(isIdentityField('currentRole^3')).toBe(false);
    expect(isIdentityField('skills.text^3')).toBe(false);
  });

  it.each([
    ['a name', 'priya sharma'],
    ['a company', 'infosys'],
    ['a scoped name', 'name:priya analyst'],
    ['a scoped company', 'company:infosys "data analyst"'],
    ['an exclusion', 'data analyst -infosys NOT priya'],
    ['a left-out scope', 'analyst -company:infosys -name:priya'],
    ['either of', 'infosys OR wipro'],
  ])('never reads an identity field for %s', (_what, typed) => {
    for (const fields of [ALL, BY_COMPANY]) {
      const q = textQuery(typed, anonymousSafeFields(fields), { requireAll: false });
      const read = fieldsIn([q.query, q.mustNot]);
      for (const f of read) expect(isIdentityField(f)).toBe(false);
    }
  });

  it('matches no document for a required name or company', () => {
    const q = textQuery('company:infosys', anonymousSafeFields(ALL));
    expect(fieldsIn(q.query)).toEqual(new Set([NO_FIELD]));
    const byCompany = textQuery('infosys', anonymousSafeFields(BY_COMPANY));
    expect([...fieldsIn(byCompany.query)].every((f) => f === NO_FIELD)).toBe(true);
  });

  it('still finds them by their role and skills', () => {
    const q = textQuery('data analyst sql', anonymousSafeFields(ALL));
    const read = fieldsIn(q.query);
    expect(read.has('currentRole^3')).toBe(true);
    expect(read.has('skills.text^3')).toBe(true);
  });
});
