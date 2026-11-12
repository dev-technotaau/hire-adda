'use client';

import { createContext, useContext, type ComponentProps } from 'react';
import Link from 'next/link';
import { ROUTES } from '@/constants/routes';
import { useListHref } from '@/hooks/use-url-state';

/**
 * Links that keep signed-in candidates and employers inside their dashboard
 * (11 Nov 2026).
 *
 * Some public pages open in the dashboard look for them (PublicLayout's
 * InAppChrome): company pages and their reviews and jobs, job pages, writing
 * a review, pricing and vendors. Their breadcrumbs and "Back to …" links
 * named the public pages (the home page, the company and job lists), so
 * following one left the dashboard for the public site. Inside the dashboard
 * look those links go to its own counterparts instead: the dashboard, Find
 * Companies, Search Jobs. Visitors, and search engines, keep the public links.
 */

export type InAppRole = 'CANDIDATE' | 'EMPLOYER';

/** The role of the dashboard look a page is shown in; null under the public chrome. */
export const InAppChromeContext = createContext<InAppRole | null>(null);

/** The dashboard counterparts of public pages, by role. */
const COUNTERPARTS: Record<InAppRole, Record<string, string>> = {
  CANDIDATE: {
    '/': ROUTES.CANDIDATE.DASHBOARD,
    '/companies': '/candidate/companies',
    '/jobs': ROUTES.CANDIDATE.JOBS,
  },
  // No company or job lists in the employer dashboard: those stay public
  EMPLOYER: {
    '/': ROUTES.EMPLOYER.DASHBOARD,
  },
};

/** Counterparts that are lists: they open as they were last left. */
const LISTS = new Set(['/candidate/companies', ROUTES.CANDIDATE.JOBS]);

/** A public page's dashboard counterpart for this role, or null when it has none. */
export function inAppPathOf(href: string, role: InAppRole | null): string | null {
  if (!role) return null;
  const path = href.split(/[?#]/)[0] || '/';
  return COUNTERPARTS[role][path] ?? null;
}

type InAppAwareLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: string;
  /**
   * The link is to a list: open it as it was last left (its search, filters
   * and page), like the site's other "Back to …" links. A dashboard
   * counterpart that is a list always does.
   */
  list?: boolean;
};

/**
 * A link to a public page that, inside the dashboard look, goes to that
 * page's dashboard counterpart instead. Anything without one, and every link
 * for visitors, goes where it says.
 */
export default function InAppAwareLink({ href, list = false, ...rest }: InAppAwareLinkProps) {
  const role = useContext(InAppChromeContext);
  const inApp = inAppPathOf(href, role);
  const suffix = inApp ? href.slice(href.split(/[?#]/)[0].length) : '';
  const target = inApp ? `${inApp}${suffix}` : href;
  const remembered = useListHref(inApp ?? (href.split(/[?#]/)[0] || '/'));
  const asLeft = inApp ? LISTS.has(inApp) : list;
  return <Link href={asLeft ? remembered : target} {...rest} />;
}
