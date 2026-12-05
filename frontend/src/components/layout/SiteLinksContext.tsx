'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { SiteLinks } from '@/services/curated.service';

/**
 * The curated links the server read for this page (lib/site-links.ts, given
 * by the root layout): the header menu's, the footer's and the homepage's
 * lists start with them, so their links are in the page's HTML.
 */
const SiteLinksContext = createContext<SiteLinks | null>(null);

export function SiteLinksProvider({
  value,
  children,
}: {
  value: SiteLinks | null;
  children: ReactNode;
}) {
  return <SiteLinksContext.Provider value={value}>{children}</SiteLinksContext.Provider>;
}

/** The page's curated links as the server read them; null outside the provider */
export function useSiteLinks(): SiteLinks | null {
  return useContext(SiteLinksContext);
}
