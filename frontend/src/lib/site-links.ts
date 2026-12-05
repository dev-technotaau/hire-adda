import {
  fetchCuratedFooter,
  fetchCuratedMenu,
  MENU_LINKS_PER_TYPE,
  slimCuratedLinks,
  type SiteLinks,
} from '@/services/curated.service';

/**
 * The header menu's, footer's and homepage's curated links for a page
 * (5 Dec 2026), read on the server by the root layout: the browser's own
 * fetch of them goes through /api/, which robots.txt keeps search engines
 * out of, so until now no page's HTML linked a single landing page from its
 * menus or footer. Cached for 10 minutes, and dropped the moment staff edit
 * a curated listing (CURATED_TAG). Empty when they can't be read: the menus
 * then fetch their own, as before.
 */
export async function fetchSiteLinks(): Promise<SiteLinks> {
  const [menu, footer] = await Promise.all([fetchCuratedMenu(), fetchCuratedFooter()]);
  return {
    menu: slimCuratedLinks(menu, MENU_LINKS_PER_TYPE),
    footer: slimCuratedLinks(footer),
  };
}
