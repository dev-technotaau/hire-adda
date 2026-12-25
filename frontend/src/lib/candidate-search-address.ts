/**
 * A public job list's search, as the signed-in job search's address (22 Dec
 * 2026): "Save this search" and "Create job alert" on the public lists finish
 * there, after signing in (lib/auth-intent).
 */
import { ROUTES } from '@/constants/routes';
import { displayName } from '@/lib/job-slug-resolver';

/** The filters the two searches name the same */
const SAME_NAME = [
  'location',
  'place',
  'panIndia',
  'workMode',
  'experienceLevel',
  'industry',
  'department',
  'shiftType',
  'companyType',
  'employer',
  'educationRequired',
  'salaryMin',
  'salaryMax',
  'easyApply',
  'benefits',
  'latitude',
  'longitude',
  'radiusKm',
] as const;

/** The curated lists that a filter says better than words (lib/job-slug-resolver) */
const CURATED_FILTERS: Record<string, Record<string, string>> = {
  'work-from-home': { workMode: 'REMOTE' },
  'remote-jobs': { workMode: 'REMOTE' },
  'fresher-jobs': { fresherFriendly: 'true' },
  'part-time': { type: 'PART_TIME' },
  'full-time': { type: 'FULL_TIME' },
  internship: { type: 'INTERNSHIP' },
  contract: { type: 'CONTRACT' },
  freelance: { type: 'FREELANCE' },
  'walk-in': { isWalkIn: 'true' },
  'night-shift': { shiftType: 'NIGHT' },
  'mnc-jobs': { companyType: 'MNC' },
  'startup-jobs': { companyType: 'STARTUP' },
};

/** A landing page's address word as a search: "dept-finance-jobs" → "Finance" */
const asWords = (slug: string) => displayName(slug.replace(/^dept-/, '').replace(/-jobs$/, ''));

/**
 * The job list someone was reading, as the signed-in job search's address:
 * for "Save this search" and "Create job alert", which are made there. The
 * two searches name some filters differently (`q` and `keyword`), and a
 * landing page's own filter (its role, its company) goes in as words. A date
 * filter stays behind: a saved search looks for new jobs from now on.
 */
export function candidateSearchHref(filters: Record<string, string | undefined>): string {
  const out = new URLSearchParams();
  const curated = filters.curated ? CURATED_FILTERS[filters.curated] : undefined;
  const words = [
    filters.role && asWords(filters.role),
    filters.company && asWords(filters.company),
    filters.curated && !curated && asWords(filters.curated),
    filters.title ?? filters.designation,
  ].filter(Boolean);
  const keyword = filters.q?.trim() || words.join(' ');
  if (keyword) out.set('keyword', keyword);
  for (const [key, value] of Object.entries(curated ?? {})) out.set(key, value);
  for (const key of SAME_NAME) {
    const value = filters[key];
    if (value) out.set(key, value);
  }
  if (filters.jobType) out.set('type', filters.jobType);
  const [min, max] = [filters.experienceMin, filters.experienceMax];
  if (max) out.set('experience', `${min || 0}-${max}`);
  else if (min) out.set('experience', `${min}+`);
  if (filters.sortBy === 'distance' && filters.latitude && filters.longitude) {
    out.set('sortBy', 'distance');
  }
  const query = out.toString();
  return query ? `${ROUTES.CANDIDATE.JOBS}?${query}` : ROUTES.CANDIDATE.JOBS;
}
