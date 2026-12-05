import { APP_CONFIG } from '@/constants/config';

/**
 * A post's links to Hire Adda's own pages (5 Dec 2026): a job, a company, a
 * search the team links in a post. They're the site's own links, so they open
 * here like any other and pass their weight; anything else is a link someone
 * wrote, opened in a new tab and marked `nofollow ugc`. Every link in a post
 * was marked so before, Hire Adda's own included.
 */

const OWN_HOSTS = new Set(
  ['hireadda.in', 'www.hireadda.in', hostOf(APP_CONFIG.url)].filter((h): h is string => !!h),
);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Whether a link is to a page of Hire Adda's own (http or https) */
export function isOwnSiteLink(href: string): boolean {
  try {
    const url = new URL(href);
    return /^https?:$/.test(url.protocol) && OWN_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** A post link's target and rel: our own pages open here; anything else in a new tab, nofollow ugc */
export function postLinkProps(href: string): { target?: '_blank'; rel?: string } {
  return isOwnSiteLink(href) ? {} : { target: '_blank', rel: 'nofollow ugc noopener noreferrer' };
}
