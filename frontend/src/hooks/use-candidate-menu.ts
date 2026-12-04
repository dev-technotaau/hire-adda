'use client';

import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/config';
import { useAuth } from '@/hooks/use-auth';
import { candidateService } from '@/services/candidate.service';
import type { CandidateMenu } from '@/types/candidate-menu';

/**
 * The links a candidate's menus show only for some candidates (30 Nov 2026),
 * for the sidebar, the mobile menu and the command palette: one request
 * between them, kept five minutes. Its key is under the profile's, so saving
 * the profile (a new career stage) refreshes it. Asked only for a candidate.
 *
 * Until the answer comes, and if it can't be had, the menus show what this
 * account's last one said on this browser, so links don't come and go. The
 * first time there's none: the links wait, and nobody sees one that isn't for
 * them.
 */

const NONE: CandidateMenu = { connectRequests: false, interviewPrep: false };

const STORAGE_KEY = 'ha:candidate-menu';

/** This account's last answer on this browser; never another account's. */
function remembered(userId: string | null): CandidateMenu | undefined {
  if (!userId || typeof window === 'undefined') return undefined;
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      userId?: unknown;
      menu?: Partial<CandidateMenu>;
    } | null;
    if (saved?.userId !== userId) return undefined;
    return {
      connectRequests: saved.menu?.connectRequests === true,
      interviewPrep: saved.menu?.interviewPrep === true,
    };
  } catch {
    return undefined;
  }
}

function remember(userId: string, menu: CandidateMenu): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId, menu }));
  } catch {
    // Storage off or full: the links wait for the answer each time
  }
}

export function useCandidateMenu(enabled = true): CandidateMenu {
  const { user, isAuthenticated } = useAuth();
  const userId = isAuthenticated && user?.role === 'CANDIDATE' ? user.id : null;
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.CANDIDATES.MENU, userId],
    queryFn: async () => {
      const menu = await candidateService.getMenu();
      if (userId) remember(userId, menu);
      return menu;
    },
    enabled: enabled && userId !== null,
    // Already out of date, so it's always asked for again; unlike placeholder
    // data, it stays if that fails
    initialData: () => remembered(userId),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
  });
  return userId && data ? data : NONE;
}
