import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PUBLIC_ROUTES, ROUTES } from '@/constants/routes';
import { PRIVATE_DISALLOW_PATHS, PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';
import { llmsFullTxt, llmsTxt } from '@/lib/llms/build';
import { COMMUNITY_FEEDS } from '../feed-files';

/**
 * Every place a public page is listed, for the community feed and its
 * guidelines (docs/community-feed/PLAN.md 9). What's shown only while the
 * feed is on is tested where it's made: the sitemap (lib/__tests__/
 * sitemap-files.test.ts), the footer, and the pages below.
 */

const ROOT = path.resolve(__dirname, '../../../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

const PAGES = [ROUTES.PUBLIC.COMMUNITY, ROUTES.PUBLIC.COMMUNITY_GUIDELINES];
const FEEDS = Object.values(COMMUNITY_FEEDS).map((feed) => feed.path);

it.each(PAGES)('%s is in the list of public pages, and opens without signing in', (page) => {
  expect(PUBLIC_ROUTES).toContain(page);
  expect(read('src/proxy.ts')).toContain(`'${page}'`);
});

it.each(PAGES)('%s is in the public list every robots.txt group and ai.txt allow', (page) => {
  // One list since 9 Dec 2026 (lib/crawl-policy.ts), not two copies in the route
  expect(PUBLIC_ALLOW_PATHS).toContain(page);
});

it('lets search engines open posts and their feeds, but not the API', () => {
  expect(PUBLIC_ALLOW_PATHS).toContain('/community/');
  expect(PRIVATE_DISALLOW_PATHS).toContain('/api/');
  // A shared link's code never makes a page of its own
  expect(read('src/app/robots.txt/route.ts')).toContain("'/*?ref=*'");
});

/** The guides for AI assistants while the feed is on (lib/llms/build.ts) */
const guide = {
  origin: 'https://hireadda.in',
  plans: [],
  counts: null,
  communityOn: true,
};

it.each([...PAGES, ...FEEDS])('%s is in a file for AI assistants', (address) => {
  expect(llmsFullTxt(guide)).toContain(`https://hireadda.in${address})`);
});

it.each(PAGES)('%s is in the short file for AI assistants, and its data is checked', (page) => {
  expect(llmsTxt(guide)).toContain(`https://hireadda.in${page})`);
  expect(read('scripts/validate-structured-data.mjs')).toContain(`'${page}'`);
});

it('only lists the feed on the site map and Legal & Docs while it’s on', () => {
  for (const file of ['src/app/site-map/page.tsx', 'src/app/legal/page.tsx']) {
    const page = read(file);
    expect(page).toContain('await communityOn()');
    expect(page).toContain('COMMUNITY_FEEDS');
  }
  expect(read('src/app/site-map/page.tsx')).toContain("'/community-guidelines'");
  expect(read('src/app/legal/page.tsx')).toContain('COMMUNITY_GUIDELINES');
});

it('is linked from its own pages for feed readers', () => {
  for (const file of ['src/app/community/page.tsx', 'src/app/community/[slug]/page.tsx']) {
    expect(read(file)).toContain('<FeedFileLinks />');
  }
});

it('lets the reviews form’s link open a real page', () => {
  expect(read('src/components/reviews/ReviewForm.tsx')).toContain('href="/community-guidelines"');
  const page = read('src/app/community-guidelines/page.tsx');
  expect(page).toContain("id: 'reviews'");
  // The cards and posts link to this part of it
  expect(page).toContain("id: 'fake-jobs'");
});

it('shares its saved pages between servers, so a change clears them all', () => {
  const tags = /const SHARED_TAG =\s*\/(.+)\/;/.exec(read('cache-handler.cjs'));
  const shared = new RegExp(tags?.[1] ?? '^never$');
  for (const tag of ['community', 'community-settings', 'community-post:abc-12345678']) {
    expect(shared.test(tag)).toBe(true);
  }
});
