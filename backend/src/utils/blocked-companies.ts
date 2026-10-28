/**
 * A candidate's "companies to keep away from" (CandidateProfile.blockedCompanies):
 * free-text names, matched loosely so "Acme" also keeps them away from
 * "Acme Corp Pvt Ltd". Used wherever a company is shown candidates it didn't
 * search for: Assisted Hiring shortlists and a job's matched candidates.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Whether a candidate listed this company among those to keep away from. */
export function blocksCompany(blockedCompanies: string[], companyName: string | null | undefined) {
  if (!companyName) return false;
  const company = norm(companyName);
  if (!company) return false;
  return blockedCompanies.some((b) => {
    const n = norm(b);
    return n.length >= 3 && (company.includes(n) || n.includes(company));
  });
}
