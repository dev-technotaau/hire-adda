/**
 * The backend's cache tags (backend/src/services/cache-tags.ts), for a
 * server render's `fetch(url, { next: { tags } })`. A fetch tagged with one is
 * shared by every frontend pod, and dropped within seconds of the backend
 * bumping the tag when its data changes (cache-handler.cjs, which lists the
 * tags it shares). Keep the names in step with the backend's.
 */

/** A company: its profile, open jobs and reviews */
export const companySlugTag = (slug: string) => `company-slug:${slug}`;
/** A job */
export const jobSlugTag = (slug: string) => `job-slug:${slug}`;
/** The plan catalogue and plan pages: a plan created, edited, published or archived */
export const PLANS_TAG = 'plans';
/** Curated listings: the mega-menu and footer */
export const CURATED_TAG = 'curated';
/** The companies directory: a company added or changed */
export const EMPLOYERS_SEARCH_TAG = 'search:employers';
