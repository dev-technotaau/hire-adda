/**
 * Where the site's listing pages live and what they're called, with nothing
 * else to load (8 Dec 2026). The pages, the sitemap (app/sitemap.ts) and the
 * search for AI agents (lib/agent/search, which runs in proxy.ts) all address
 * them through here, so a page the search offers is at the address the
 * sitemap lists. Moved here unchanged from lib/company-landing-names.ts,
 * lib/site-lists.ts, lib/job-landings.ts and app/sitemap.ts, which re-export
 * them.
 */
import {
  defaultHeroFromSlug,
  displayName,
  parseJobSearchSlug,
  placeName,
  roleLabel,
} from '@/lib/job-slug-resolver';

/**
 * A name's address word: lower-cased, accents dropped, "&" as "and", and any
 * other run of punctuation or spaces a dash. A name of plain words keeps the
 * address it always had ("Software Development" is software-development);
 * "Oil & Energy" is oil-and-energy. Null for a name with nothing to address it
 * by: no letter or digit of its own ("&" alone isn't "and").
 */
export function nameToAddress(name: string): string | null {
  // Accents dropped: "é" is "e" plus a mark once decomposed
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!/[a-z0-9]/.test(plain)) return null;
  const address = plain
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return address || null;
}

/**
 * A name as a vendor place page's address, or null when the page couldn't
 * read it back. Company landing pages look their names up instead
 * (lib/company-landing-names.ts), so they take any name.
 */
export function vendorPlaceSlug(name: string): string | null {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9-]+$/.test(slug) && displayName(slug).toLowerCase() === name.trim().toLowerCase()
    ? slug
    : null;
}

/**
 * A curated listing's page, as the sitemap lists it: null for a type with no
 * page of its own. lib/curated-href.ts makes the menus' links; this is the
 * sitemap's own reading, which differs for the company place and industry
 * types.
 */
export function curatedSlugToPath(slug: string, type: string): string | null {
  switch (type) {
    case 'JOB_LOCATION':
      return `/jobs/in/${slug.replace(/^jobs-in-/, '')}`;
    case 'JOB_CATEGORY':
      return `/jobs/category/${slug.replace(/-jobs$/, '')}`;
    case 'JOB_DEPARTMENT':
      // Strip both the `dept-` prefix (added to avoid collision with
      // JOB_CATEGORY slugs in the seed) AND the `-jobs` suffix.
      return `/jobs/department/${slug.replace(/^dept-/, '').replace(/-jobs$/, '')}`;
    case 'JOB_QUALIFICATION':
      return `/jobs/qualification/${slug.replace(/-jobs$/, '')}`;
    case 'JOB_DEMAND':
      return `/jobs/${slug}`;
    case 'JOB_COLLECTION':
      return `/jobs/collection/${slug}`;
    case 'COMPANY_CATEGORY':
      return `/companies/category/${slug.replace(/^companies-/, '')}`;
    case 'COMPANY_COLLECTION':
      return `/companies/collection/${slug}`;
    // Companies-by-city: maps COMPANY_LOCATION curated entries to the
    // /companies/in/{city} surface. The route exists at
    // app/companies/in/[city]/page.tsx with full JSON-LD.
    case 'COMPANY_LOCATION':
      return `/companies/in/${slug.replace(/^companies-in-/, '').replace(/^companies-/, '')}`;
    // Companies-by-industry: maps COMPANY_INDUSTRY curated entries to
    // /companies/industry/{ind}. The route exists at
    // app/companies/industry/[ind]/page.tsx.
    case 'COMPANY_INDUSTRY':
      return `/companies/industry/${slug.replace(/^companies-industry-/, '').replace(/^companies-/, '')}`;
    default:
      return null;
  }
}

/** "{Company} Jobs", "{Company} Software Engineer Jobs in Pune". */
export function companyJobsLabel(name: string, role?: string | null, city?: string | null): string {
  const what = role ? `${name} ${roleLabel(role)} Jobs` : `${name} Jobs`;
  return city ? `${what} in ${placeName(city)}` : what;
}

/** What landingLabel reads from a landing page (lib/job-landings.ts JobLanding) */
export interface LabelledLanding {
  kind: string;
  role?: string;
  city?: string;
  company?: string;
  name?: string;
}

/** A landing page's heading, as the page itself shows it. */
export function landingLabel(path: string, landing?: LabelledLanding): string {
  if (landing?.kind === 'company') {
    return companyJobsLabel(
      landing.name ?? landing.company ?? 'Company',
      landing.role,
      landing.city,
    );
  }
  return defaultHeroFromSlug(parseJobSearchSlug(path.replace(/^\/jobs\//, '').split('/'))).h1;
}
