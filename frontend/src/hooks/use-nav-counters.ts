'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/use-auth';
import { useSocket } from '@/hooks/use-socket';
import { navCountersService } from '@/services/nav-counters.service';

/**
 * The dashboard sidebar's counters (GET /nav/counters), one query for every
 * badge: each badge reads the same cached answer, so the sidebar makes one
 * request however many tabs carry a number.
 *
 * Fresh enough without hammering the API:
 *   · every minute while the tab is in front (React Query stops interval
 *     polling while the tab is in the background), and on focus;
 *   · soon after a notification arrives or is settled (useNavCountersLive):
 *     most queues notify the people who work them;
 *   · on a page change, once the last answer is a little old, so what was
 *     just done on the page before shows.
 * The server caches each count for 15 to 60 seconds (see the service).
 */

export const NAV_COUNTERS_KEY = ['nav-counters'] as const;

/** The roles with a dashboard sidebar. */
const SIDEBAR_ROLES = new Set(['CANDIDATE', 'EMPLOYER', 'ADMIN', 'SUPER_ADMIN']);

export function useNavCounters() {
  const { user, isAuthenticated, isLoading } = useAuth();
  return useQuery({
    queryKey: NAV_COUNTERS_KEY,
    queryFn: () => navCountersService.get(),
    enabled: isAuthenticated && !isLoading && SIDEBAR_ROLES.has(user?.role ?? ''),
    staleTime: 10_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

/**
 * Several events can arrive together (a bulk action notifies many times):
 * refresh once, shortly after the first. Module-level, so the desktop and
 * mobile sidebars mounted together still refresh once.
 */
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
function refreshSoon(queryClient: QueryClient) {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void queryClient.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
  }, 1_500);
}

/** Answers older than this are refreshed on a page change. */
const PAGE_CHANGE_REFRESH_MS = 10_000;

/** Keeps the counters live. Mounted once per sidebar (SidebarNavTree). */
export function useNavCountersLive() {
  const queryClient = useQueryClient();
  const { socket } = useSocket();
  const pathname = usePathname();

  useEffect(() => {
    if (!socket) return;
    const onEvent = () => refreshSoon(queryClient);
    socket.on('notification', onEvent);
    socket.on('notifications:changed', onEvent);
    return () => {
      socket.off('notification', onEvent);
      socket.off('notifications:changed', onEvent);
    };
  }, [socket, queryClient]);

  useEffect(() => {
    const updatedAt = queryClient.getQueryState(NAV_COUNTERS_KEY)?.dataUpdatedAt ?? 0;
    if (updatedAt > 0 && Date.now() - updatedAt > PAGE_CHANGE_REFRESH_MS) {
      refreshSoon(queryClient);
    }
  }, [pathname, queryClient]);
}
