'use client';

import { useQuery } from '@tanstack/react-query';
import { communityApi } from '@/lib/community/api';
import type { CommunityPageSettings } from '@/lib/community/types';
import { useAuthStore } from '@/store/auth.store';

/**
 * A staff member's early look at the feed while it's off for everyone else
 * (docs/community-feed/PLAN.md 11). Pages are made on the server without
 * anyone's sign-in, so the browser asks, and the API checks who they are.
 * Null: they're not staff who may see posts, or it's still being checked.
 */
export function useEarlyLook(): NonNullable<CommunityPageSettings['page']> | null {
  const role = useAuthStore((s) => s.user?.role);
  const { data } = useQuery({
    queryKey: ['community', 'early-look', role],
    queryFn: ({ signal }) => communityApi.settings(signal),
    enabled: role === 'ADMIN' || role === 'SUPER_ADMIN',
    staleTime: 60_000,
    retry: 1,
  });
  return data?.page ?? null;
}
