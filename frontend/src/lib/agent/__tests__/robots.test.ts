/**
 * A page's indexing rules, merged as search engines read them
 * (lib/agent/robots.ts): pages as Markdown carry them on, so a page kept out
 * of search engines in its HTML is kept out as Markdown too (8 Dec 2026).
 */
import { mergeRobots } from '../robots';

/** next.config.ts's X-Robots-Tag for every page */
const SITE_WIDE = 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';
/** next.config.ts's for sign-in and dashboards */
const PRIVATE = 'noindex, nofollow, nosnippet, noarchive';
/** What Next writes for components/common/SEO.tsx's `robots` (googleBot mirrors it) */
const GOOGLEBOT = 'index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1';

describe('mergeRobots', () => {
  it('reads an ordinary page as the site-wide header says it', () => {
    expect(mergeRobots([SITE_WIDE, 'index, follow', GOOGLEBOT])).toEqual({
      header: SITE_WIDE,
      noindex: false,
      nofollow: false,
    });
  });

  it('keeps a page out when its HTML does, whatever the site-wide header says', () => {
    // A job whose source doesn't allow indexing (seoMode NOINDEX), or a thin landing page
    const rules = mergeRobots([
      SITE_WIDE,
      'noindex, follow',
      'noindex, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1',
    ]);
    expect(rules).toEqual({
      header: 'noindex, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1',
      noindex: true,
      nofollow: false,
    });
  });

  it('keeps sign-in pages and dashboards out, with no snippet or copy', () => {
    expect(mergeRobots([PRIVATE, 'noindex, nofollow'])).toEqual({
      header: 'noindex, nofollow, noarchive, nosnippet',
      noindex: true,
      nofollow: true,
    });
    // nosnippet wins over a snippet length
    expect(mergeRobots([SITE_WIDE, PRIVATE]).header).toBe(
      'noindex, nofollow, noarchive, nosnippet, max-image-preview:large, max-video-preview:-1',
    );
  });

  it('reads "none" as noindex and nofollow, and "all" as neither', () => {
    expect(mergeRobots(['none'])).toMatchObject({ header: 'noindex, nofollow', noindex: true });
    expect(mergeRobots(['all'])).toMatchObject({ header: 'index, follow', noindex: false });
    expect(mergeRobots(['all', 'NOINDEX'])).toMatchObject({ header: 'noindex, follow' });
  });

  it("reads one crawler's rule as everyone's: stricter, never looser", () => {
    expect(mergeRobots(['index, follow', 'googlebot: noindex'])).toMatchObject({
      header: 'noindex, follow',
      noindex: true,
    });
    expect(mergeRobots(['bingbot: max-snippet:20'])).toMatchObject({ header: 'max-snippet:20' });
  });

  it('takes the tighter of two limits, -1 being none', () => {
    expect(
      mergeRobots([
        'max-snippet:-1, max-video-preview:30, max-image-preview:large',
        'max-snippet:50, max-video-preview:-1, max-image-preview:standard',
      ]).header,
    ).toBe('max-snippet:50, max-image-preview:standard, max-video-preview:30');
    expect(mergeRobots(['max-snippet:0']).header).toBe('max-snippet:0');
  });

  it('keeps the earliest unavailable_after, written as an ISO date', () => {
    expect(
      mergeRobots([
        'unavailable_after: 2027-03-01T00:00:00Z',
        'unavailable_after: 2026-12-31T10:00:00Z, unavailable_after: not a date',
      ]).header,
    ).toBe('unavailable_after: 2026-12-31T10:00:00.000Z');
  });

  it('passes on a rule it doesn’t know, and drops anything that isn’t a rule', () => {
    expect(mergeRobots(['noindex, noai, NoImageAI']).header).toBe('noindex, noai, noimageai');
    expect(
      mergeRobots(['<script>, max-snippet:abc, max-image-preview:huge, two words, "x"']).header,
    ).toBeNull();
  });

  it('is nothing when there is nothing', () => {
    expect(mergeRobots([])).toEqual({ header: null, noindex: false, nofollow: false });
    expect(mergeRobots([null, undefined, '', ' , '])).toEqual({
      header: null,
      noindex: false,
      nofollow: false,
    });
  });

  it('never loses a noindex behind a long list, and passes on few rules it doesn’t know', () => {
    const many = Array.from({ length: 200 }, (_, i) => `rule${i}`).join(', ');
    const rules = mergeRobots([`${many}, noindex`]);
    expect(rules.noindex).toBe(true);
    const parts = (rules.header ?? '').split(', ');
    expect(parts[0]).toBe('noindex');
    expect(parts).toHaveLength(1 + 16);
  });
});
