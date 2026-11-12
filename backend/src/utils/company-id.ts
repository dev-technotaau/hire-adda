/**
 * A company's id as the job search's Company filter sends it (`employer`):
 * CompanyProfile ids are UUIDs. Anything else names no company.
 */
const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a value shaped like a company's id */
export function isCompanyId(value: string): boolean {
  return COMPANY_ID.test(value.trim());
}

/** The id as the search index files it (lower case, no spaces) */
export function normaliseCompanyId(value: string): string {
  return value.trim().toLowerCase();
}
