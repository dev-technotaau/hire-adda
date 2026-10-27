'use client';

import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { teamService } from '@/services/team.service';
import { useAuth } from '@/hooks/use-auth';
import { useSocket } from '@/hooks/use-socket';
import type { TeamPermission } from '@/constants/team-permissions';
import type { MyTeam } from '@/types/team';

export const TEAM_CONTEXT_KEY = ['employer', 'team', 'me'];

/**
 * The signed-in employer's place in their company: owner or member, role,
 * title, what they may do, and whether their seat works right now.
 *
 *   const team = useTeamContext();
 *   if (!team.can('jobs.manage')) return <TeamAccessNotice permission="jobs.manage" />;
 *
 * `can` is true for the owner, for an employer in no company (their pages
 * answer as before: set up a company first) and while loading (the server
 * re-checks every request, so hiding is only a convenience). Team changes
 * reach the person as a notification, which refreshes this.
 */
export function useTeamContext() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const { socket } = useSocket();
  const isEmployer = user?.role === 'EMPLOYER';

  const query = useQuery<MyTeam>({
    queryKey: TEAM_CONTEXT_KEY,
    queryFn: () => teamService.me(),
    enabled: isAuthenticated && !authLoading && isEmployer,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  // A role change, suspension or removal arrives as a notification
  useEffect(() => {
    if (!socket || !isEmployer) return;
    const handler = () => {
      queryClient.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
    };
    socket.on('notification', handler);
    return () => {
      socket.off('notification', handler);
    };
  }, [socket, queryClient, isEmployer]);

  const context = query.data?.context ?? null;
  const loading = isEmployer && query.isLoading;

  const can = useCallback(
    (permission: TeamPermission): boolean => {
      if (!isEmployer) return false;
      if (loading || !context) return true;
      return context.permissions.includes(permission);
    },
    [isEmployer, loading, context],
  );
  const canAny = useCallback(
    (...permissions: TeamPermission[]): boolean => permissions.some((p) => can(p)),
    [can],
  );

  return {
    data: query.data,
    context,
    isLoading: loading,
    isError: query.isError,
    refetch: query.refetch,
    /** In a company (owner or member) */
    inCompany: Boolean(context),
    isOwner: Boolean(context?.isOwner),
    /** On another owner's team */
    isMember: Boolean(context && !context.isOwner),
    role: context?.role ?? null,
    status: context?.status ?? null,
    /** The seat works (owners always) */
    active: !context || context.status === 'ACTIVE',
    seatIssue: query.data?.seatIssue ?? null,
    pending: query.data?.pending ?? { joinRequests: 0, invitations: 0 },
    can,
    canAny,
  };
}

export default useTeamContext;
