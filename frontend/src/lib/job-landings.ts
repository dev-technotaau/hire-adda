/**
 * The job landing pages worth indexing, and how they link to one another.
 *
 * The backend keeps a catalogue of every landing page that indexes itself
 * (landing-catalogue.service.ts): a city page for every city open jobs are
 * in, a role page for every role job titles name, every role in every city
 * and by experience, each counted by the search its page shows. The sitemap
 * lists them, and each landing page links to its neighbours through
 * `relatedLandings`, so none is an orphan only the sitemap knows about.
 */
import { serverRenderHeaders } from '@/lib/server-api';
import {
  curatedSlugFromMatch,
  defaultHeroFromSlug,
  displayName,
  parseJobSearchSlug,
  roleLabel,
  type JobSearchSlugMatch,
} from '@/lib/job-slug-resolver';

export interface JobLanding {
  /** The page's address, from /jobs */
  path: string;
  kind: 'city' | 'role' | 'role-city' | 'role-experience';
  role?: string;
  city?: string;
  years?: number;
  /** Jobs the page showed when the catalogue was built */
  count: number;
}

export interface RelatedGroup {
  heading: string;
  links: Array<{ href: string; label: string }>;
}

/** The catalogue, from a server render; empty when the backend can't be read. */
export async function fetchJobLandings(): Promise<JobLanding[]> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/sitemap/job-landings`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600 },
    });
    if (!res.ok) return [];
    const landings: unknown = (await res.json())?.data?.landings;
    return Array.isArray(landings) ? (landings as JobLanding[]) : [];
  } catch {
    return [];
  }
}

/** A landing page's heading, as the page itself shows it. */
export function landingLabel(path: string): string {
  return defaultHeroFromSlug(parseJobSearchSlug(path.replace(/^\/jobs\//, '').split('/'))).h1;
}

/**
 * The role a page is about, as the catalogue names it ("it" for
 * /jobs/category/it, "dept-finance" for /jobs/department/finance).
 */
function roleOfPage(match: JobSearchSlugMatch): string | null {
  switch (match.kind) {
    case 'role':
    case 'role-city':
    case 'role-experience':
      return match.role.replace(/-jobs$/, '');
    case 'category':
    case 'department':
    case 'qualification':
    case 'collection':
    case 'curated':
      return curatedSlugFromMatch(match)?.replace(/-jobs$/, '') ?? null;
    default:
      return null;
  }
}

function cityOfPage(match: JobSearchSlugMatch): string | null {
  return match.kind === 'city' || match.kind === 'role-city' ? match.city.toLowerCase() : null;
}

/**
 * The searches next to a landing page: the same role in other cities and at
 * other levels of experience, other roles in the same city. Only pages in the
 * catalogue, so every link leads to a page worth indexing; biggest first.
 */
export function relatedLandings(
  match: JobSearchSlugMatch,
  landings: JobLanding[],
  self: string,
  perGroup = 12,
): RelatedGroup[] {
  const role = roleOfPage(match);
  const city = cityOfPage(match);
  const others = landings.filter((l) => l.path !== self);
  const group = (heading: string, items: JobLanding[]): RelatedGroup | null =>
    items.length === 0
      ? null
      : {
          heading,
          links: items
            .slice(0, perGroup)
            .map((l) => ({ href: l.path, label: landingLabel(l.path) })),
        };
  const roleName = role ? roleLabel(role) : '';
  const cityName = city ? displayName(city) : '';
  const groups: Array<RelatedGroup | null> = [];

  if (role && city) {
    groups.push(
      group(
        `${roleName} jobs in other cities`,
        others.filter((l) => l.kind === 'role-city' && l.role === role && l.city !== city),
      ),
      group(
        `More jobs in ${cityName}`,
        others.filter((l) => l.kind === 'role-city' && l.city === city && l.role !== role),
      ),
      group(
        'Also browse',
        others.filter(
          (l) => (l.kind === 'role' && l.role === role) || (l.kind === 'city' && l.city === city),
        ),
      ),
    );
  } else if (role) {
    groups.push(
      group(
        `${roleName} jobs by city`,
        others.filter((l) => l.kind === 'role-city' && l.role === role),
      ),
      group(
        `${roleName} jobs by experience`,
        others
          .filter((l) => l.kind === 'role-experience' && l.role === role)
          .sort((a, b) => (a.years ?? 0) - (b.years ?? 0)),
      ),
    );
  } else if (city) {
    groups.push(
      group(
        `Popular searches in ${cityName}`,
        others.filter((l) => l.kind === 'role-city' && l.city === city),
      ),
      group(
        'Jobs in other cities',
        others.filter((l) => l.kind === 'city'),
      ),
    );
  }
  return groups.filter((g): g is RelatedGroup => g !== null);
}
