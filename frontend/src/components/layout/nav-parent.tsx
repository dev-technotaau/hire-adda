'use client';

import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * The sidebar item a page belongs under when its own address has none
 * (4 Dec 2026). A community post's page names the list the post is in:
 * Feed, Scheduled, Drafts, Archive or Trash. Without it, the longest
 * address that matched was the dashboard's, which lit up instead.
 */

interface NavParent {
  parent: string | null;
  setParent: (href: string | null) => void;
}

const NavParentContext = createContext<NavParent>({ parent: null, setParent: () => {} });

/** Around a dashboard page and its sidebar (DashboardLayout) */
export function NavParentProvider({ children }: { children: ReactNode }) {
  const [parent, setParent] = useState<string | null>(null);
  const value = useMemo(() => ({ parent, setParent }), [parent]);
  return <NavParentContext.Provider value={value}>{children}</NavParentContext.Provider>;
}

/** This page belongs under `href` in the sidebar; null until it's known */
export function useNavParent(href: string | null): void {
  const { setParent } = use(NavParentContext);
  useEffect(() => {
    setParent(href);
    return () => setParent(null);
  }, [href, setParent]);
}

/** The item the page named, if any (the sidebar's) */
export function useNavParentHref(): string | null {
  return use(NavParentContext).parent;
}
