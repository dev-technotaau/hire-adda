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
/** The community feed: every list of its posts */
export const COMMUNITY_TAG = 'community';
/** One community post's page */
export const communityPostTag = (slug: string) => `community-post:${slug}`;
/** Whether the community feed is on, and how it's set up */
export const COMMUNITY_SETTINGS_TAG = 'community-settings';
/** The companies directory: a company added or changed */
export const EMPLOYERS_SEARCH_TAG = 'search:employers';
