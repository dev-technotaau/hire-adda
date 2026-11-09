/**
 * A candidate's "companies to keep away from" (CandidateProfile.blockedCompanies,
 * "Hide from these companies"): free-text names, matched loosely so "Acme"
 * also keeps them away from "Acme Corp Pvt Ltd". Used wherever a company is
 * shown candidates: the CV database (services/candidate-visibility.ts),
 * Assisted Hiring shortlists and a job's matched candidates.
 *
 * The search index matches the same way (blockedCompanyKeys on the
 * document, blocksCompanyQuery in the query); keep the three in step.
 */

/** A name as the lists are compared: lowercase letters and digits only. */
export const companyKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Names shorter than this (as keys) block nothing: "AB" would match half the market. */
const MIN_KEY = 3;

/** Whether a candidate listed this company among those to keep away from. */
export function blocksCompany(blockedCompanies: string[], companyName: string | null | undefined) {
  if (!companyName) return false;
  const company = companyKey(companyName);
  if (!company) return false;
  return blockedCompanies.some((b) => {
    const n = companyKey(b);
    return n.length >= MIN_KEY && (company.includes(n) || n.includes(company));
  });
}

/** A candidate's list as the search index keeps it: the keys that can block (3+ characters). */
export function blockedCompanyKeys(blockedCompanies: string[] | null | undefined): string[] {
  return [
    ...new Set(
      (blockedCompanies ?? [])
        .filter((b): b is string => typeof b === 'string')
        .map(companyKey)
        .filter((k) => k.length >= MIN_KEY)
    ),
  ];
}

/** Company names longer than this (as keys) are cut for the query's pieces. */
const MAX_PIECES_KEY = 100;

/**
 * The search-index clause that matches the candidates keeping away from this
 * company, by blocksCompany's rule: one of their keys inside the company's
 * name (any 3+ character piece of it), or the company's name inside one of
 * their keys. Null when the name has no letters or digits.
 *
 * A name longer than 100 characters only contributes its first 100 to the
 * pieces; callers filter the results with blocksCompany as well, so the rare
 * miss is still caught (only the counts can be off).
 */
export function blocksCompanyQuery(
  companyName: string | null | undefined
): Record<string, unknown> | null {
  const company = companyName ? companyKey(companyName) : '';
  if (!company) return null;
  const name = company.slice(0, MAX_PIECES_KEY);
  const pieces = new Set<string>();
  for (let i = 0; i < name.length; i++) {
    for (let j = i + MIN_KEY; j <= name.length; j++) pieces.add(name.slice(i, j));
  }
  // Keys are letters and digits only, so the wildcard needs no escaping
  const should: Record<string, unknown>[] = [
    { wildcard: { blockedCompanyKeys: { value: `*${company}*` } } },
  ];
  if (pieces.size > 0) should.unshift({ terms: { blockedCompanyKeys: [...pieces] } });
  return { bool: { should, minimum_should_match: 1 } };
}
