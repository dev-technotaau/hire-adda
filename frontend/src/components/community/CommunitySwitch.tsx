'use client';

import { createContext, use, type ReactNode } from 'react';

/**
 * Whether the community feed is on, for the site's menu and footer
 * (docs/community-feed/PLAN.md 5.1, D17). The root layout says
 * (lib/community/switch.ts), so their links are in the page from the start.
 */
const On = createContext(false);

export function CommunitySwitch({ on, children }: { on: boolean; children: ReactNode }) {
  return <On value={on}>{children}</On>;
}

export const useCommunityOn = (): boolean => use(On);
