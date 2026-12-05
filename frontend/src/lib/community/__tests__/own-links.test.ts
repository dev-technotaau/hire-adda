/**
 * A community post's links (lib/community/own-links.ts, 5 Dec 2026): Hire
 * Adda's own pages are the site's own links; anything else someone wrote
 * opens in a new tab, nofollow ugc.
 */
import { isOwnSiteLink, postLinkProps } from '../own-links';

describe('a post’s links', () => {
  it('knows Hire Adda’s own pages', () => {
    expect(isOwnSiteLink('https://hireadda.in/jobs/in/pune')).toBe(true);
    expect(isOwnSiteLink('https://www.hireadda.in/companies/acme')).toBe(true);
    expect(isOwnSiteLink('https://hireadda.in.evil.example/jobs')).toBe(false);
    expect(isOwnSiteLink('https://example.com/?u=hireadda.in')).toBe(false);
    expect(isOwnSiteLink('mailto:hr@hireadda.in')).toBe(false);
    expect(isOwnSiteLink('not a link')).toBe(false);
  });

  it('opens our own pages here, and anything else in a new tab, nofollow ugc', () => {
    expect(postLinkProps('https://hireadda.in/jobs')).toEqual({});
    expect(postLinkProps('https://example.com/apply')).toEqual({
      target: '_blank',
      rel: 'nofollow ugc noopener noreferrer',
    });
  });
});
