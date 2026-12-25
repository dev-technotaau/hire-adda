/**
 * Open Graph image variants.
 *
 * Single source of truth consumed by:
 *   - src/app/layout.tsx (default site-wide OG + Twitter images)
 *   - src/components/common/SEO.tsx (per-page metadata builder)
 *   - src/lib/json-ld.ts (Organization schema `image` array)
 *
 * Ship the PNG file into `public/images/` at the declared dimensions before
 * listing a variant here — crawlers that fetch a 404 cache the miss and may
 * fall back gracefully or may not, depending on platform.
 *
 * Crawler behaviour per-variant:
 *   - wide  (1200×630, 1.91:1): Facebook, LinkedIn, Twitter/X summary_large_image,
 *     Slack, Discord, Google SERP cards — the baseline everyone picks first.
 *   - square (1200×1200, 1:1):   WhatsApp, iMessage, Slack inline attachments,
 *     iOS Messages preview — stops "wide image cropped to square" quality loss.
 *   - tall  (1000×1500, 2:3):    Pinterest pins, some mobile news feeds.
 *
 * Order matters: crawlers that pick the FIRST valid og:image (Facebook)
 * follow array order. Keep the wide hero first.
 */

import { phaseNow } from '@/lib/launch';

export type OgImageKind = 'wide' | 'square' | 'tall';

export interface OgImageVariant {
  kind: OgImageKind;
  /** Path relative to public/ (absolute path resolved via metadataBase). */
  url: string;
  width: number;
  height: number;
  alt: string;
}

/**
 * Toggle variants on/off by adding/removing entries. Only list files that
 * actually exist in `public/images/` — otherwise crawlers 404 on them.
 */
export const OG_IMAGE_VARIANTS: OgImageVariant[] = [
  {
    kind: 'wide',
    url: '/images/og-home.jpg',
    width: 1200,
    height: 630,
    alt: 'Hire Adda — Find Your Dream Job',
  },
  {
    kind: 'square',
    url: '/images/og-square.jpg',
    width: 1200,
    height: 1200,
    alt: 'Hire Adda — Find Your Dream Job',
  },
  {
    kind: 'tall',
    url: '/images/og-tall.jpg',
    width: 1000,
    height: 1500,
    alt: 'Hire Adda — Find Your Dream Job',
  },
];

/** Primary wide image — the one Facebook/LinkedIn pick first. */
export const OG_IMAGE_DEFAULT: OgImageVariant =
  OG_IMAGE_VARIANTS.find((v) => v.kind === 'wide') ?? OG_IMAGE_VARIANTS[0];

/** Twitter cards only support a single image URL — use the wide hero. */
export const TWITTER_IMAGE_URL: string = OG_IMAGE_DEFAULT.url;

/**
 * Override the alt text on all variants for a specific page. Useful when
 * a page needs a different caption than the default site-wide one.
 */
export function withAltOverride(alt: string): OgImageVariant[] {
  return OG_IMAGE_VARIANTS.map((v) => ({ ...v, alt }));
}

/**
 * Pages about Hire Adda itself. Until the end of January 2027 a link to one is
 * shared with the launch's picture (lib/launch.ts, user, 25 Dec 2026). A link
 * to a job, a company or a post never is: it isn't about our launch.
 */
const LAUNCH_PAGES: ReadonlySet<string> = new Set([
  '/',
  '/about',
  '/auth/login',
  '/auth/register',
  '/auth/register/candidate',
  '/auth/register/employer',
  '/companies',
  '/contact',
  '/hiring-enquiry',
  '/jobs',
  '/pricing',
  '/pricing/candidate',
  '/pricing/employer',
]);

const SIZES: Record<OgImageKind, readonly [width: number, height: number]> = {
  wide: [1200, 630],
  square: [1200, 1200],
  tall: [1000, 1500],
};
const launchPictures = (name: 'launch' | 'live', alt: string): OgImageVariant[] =>
  (Object.keys(SIZES) as OgImageKind[]).map((kind) => ({
    kind,
    // A name of its own for each: sites that share a link keep a picture by its address
    url: `/images/og-${name}-${kind}.jpg`,
    width: SIZES[kind][0],
    height: SIZES[kind][1],
    alt,
  }));

/**
 * The pictures a link to one of our pages is shared with, for a page without
 * its own. Asked each time a page is drawn (components/common/SEO.tsx), so it
 * changes by itself as the launch comes and as January ends.
 */
export function sharePictures(page: string, title: string): OgImageVariant[] {
  const phase = LAUNCH_PAGES.has(page) ? phaseNow() : 'over';
  if (phase === 'countdown') {
    return launchPictures('launch', 'Hire Adda launches on 1 January 2027. Early access is open.');
  }
  if (phase === 'live') {
    return launchPictures('live', 'Hire Adda is live. Happy New Year 2027!');
  }
  return withAltOverride(title);
}
