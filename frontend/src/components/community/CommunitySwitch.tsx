'use client';

import { createContext, use, type ReactNode } from 'react';

/**
 * Whether the community feed is on, for the site's menu (docs/community-feed/
 * PLAN.md 5.1, D17). The root layout says (lib/community/switch.ts), so its
 * link is in the page from the start. The footer has no link (4 Dec 2026).
 */
const On = createContext(false);

export function CommunitySwitch({ on, children }: { on: boolean; children: ReactNode }) {
  return <On value={on}>{children}</On>;
}

export const useCommunityOn = (): boolean => use(On);
