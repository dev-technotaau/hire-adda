import type { SearchFields } from '../lib/search-query';

/**
 * An anonymous candidate in an employer's CV search (27 Nov 2026;
 * anonymous-profile.service.ts; docs/candidate-career-stage/STAGE-FEATURES.md
 * EP4, §9.4): found only by the fields that can't say who they are. Their
 * name, headline, summary, current company and work history (which names it)
 * are left out of every match and every exclusion, so whether they show up
 * never depends on them: searching "priya" or "-infosys" can't reveal anyone.
 * A scope left with nothing ("name:", "company:") matches no document.
 * Staff searches never use this (search.service searchCandidates:
 * `discoverableOnly` is an employer's search).
 */
const IDENTITY_FIELD = /^(fullName|headline|bio|currentCompany|experienceText)(?:[.^]|$)/;

/** A field no document has: a clause on it matches nothing */
export const NO_FIELD = 'identityHidden';

/** A candidate document that is anonymous (search.service candidate documents) */
export const ANONYMOUS_DOC = { term: { anonymous: true } };

/** Whether a field (with or without a boost or sub-field) can say who a candidate is */
export function isIdentityField(field: string): boolean {
  return IDENTITY_FIELD.test(field);
}

export function anonymousSafeFields(fields: SearchFields): SearchFields {
  const keep = (list: string[]) => {
    const kept = list.filter((f) => !isIdentityField(f));
    return kept.length ? kept : [NO_FIELD];
  };
  const one = (f?: string) => (f && !isIdentityField(f) ? f : undefined);
  return {
    phrase: keep(fields.phrase),
    primary: keep(fields.primary),
    all: keep(fields.all),
    fuzzy: keep(fields.fuzzy),
    prefix: one(fields.prefix),
    partial: one(fields.partial),
    exactKeyword: one(fields.exactKeyword),
    scopes: fields.scopes
      ? Object.fromEntries(Object.entries(fields.scopes).map(([k, v]) => [k, keep(v)]))
      : undefined,
    joined: fields.joined?.filter((f) => !isIdentityField(f)),
  };
}
