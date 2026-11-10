'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useInfiniteQuery } from '@tanstack/react-query';
import { History, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import TeamPageHeader from '@/components/team/TeamPageHeader';
import { TeamGuard } from '@/components/team/TeamAccessNotice';
import TeamActivityFeed from '@/components/team/TeamActivityFeed';
import { teamService } from '@/services/team.service';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';

const ACTIONS = [
  { value: '', label: 'Everything' },
  { value: 'INVITE_SENT', label: 'Invitations sent' },
  { value: 'INVITE_ACCEPTED', label: 'Invitations accepted' },
  { value: 'INVITE_DECLINED', label: 'Invitations declined' },
  { value: 'INVITE_REVOKED', label: 'Invitations withdrawn' },
  { value: 'JOIN_REQUEST_APPROVED', label: 'Requests to join approved' },
  { value: 'JOIN_REQUEST_DECLINED', label: 'Requests to join declined' },
  { value: 'MEMBER_ACCESS_CHANGED', label: 'Access changes' },
  { value: 'MEMBER_SUSPENDED', label: 'Suspensions' },
  { value: 'MEMBER_REACTIVATED', label: 'Reactivations' },
  { value: 'MEMBER_REMOVED', label: 'Removals' },
  { value: 'MEMBER_LEFT', label: 'People leaving' },
  { value: 'OWNERSHIP_TRANSFERRED', label: 'Handovers' },
  { value: 'REQUESTER_BLOCKED', label: 'Blocks' },
  { value: 'PLATFORM_BLOCK_LIFTED', label: "Hire Adda's blocks lifted" },
];

export default function TeamActivityPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <TeamGuard permission="team.view" what="the team's activity">
        <Suspense
          fallback={
            <div className="flex justify-center py-16">
              <Spinner size="lg" />
            </div>
          }
        >
          <ActivityView />
        </Suspense>
      </TeamGuard>
    </DashboardLayout>
  );
}

function ActivityView() {
  const params = useSearchParams();
  // One member's or invitation's history (from the Members page)
  const seatParam = params.get('seat') ?? '';
  const seatId = /^[0-9a-f-]{36}$/i.test(seatParam) ? seatParam : null;
  const [action, setAction] = useState('');
  const query = useInfiniteQuery({
    queryKey: ['employer', 'team', 'activity', action, seatId],
    queryFn: ({ pageParam }) =>
      teamService.activity({ before: pageParam, limit: 50, action: action || null, seatId }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
  });
  const items = (query.data?.pages ?? []).flatMap((p) => p.items);
  const subject = seatId ? (items.find((i) => i.target)?.target?.name ?? 'this member') : null;

  return (
    <div className="space-y-6">
      <TeamPageHeader
        title="Team activity"
        description="Who joined, left, was invited, or had their access changed, and by whom. Kept for the company's records."
        actions={
          <Select
            options={ACTIONS}
            value={action}
            onChange={setAction}
            className="w-full sm:w-56"
            clearable={false}
          />
        }
      />
      {seatId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-3 text-sm">
          <span className="text-[var(--text-secondary)]">
            Showing the history of <span className="font-medium text-[var(--text)]">{subject}</span>
          </span>
          <Link
            href={ROUTES.EMPLOYER.TEAM_ACTIVITY}
            className="text-primary inline-flex items-center gap-1 hover:underline"
          >
            <X className="h-3.5 w-3.5" /> Everyone
          </Link>
        </div>
      )}
      <div className="rounded-xl border border-[var(--border)] bg-white p-5">
        {query.isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : query.error ? (
          <p className="text-sm text-red-700">
            {(query.error as unknown as ApiError).message || 'The activity could not be loaded.'}
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={History}
            title="Nothing yet"
            description="Invitations, requests to join and changes to the team show up here."
          />
        ) : (
          <>
            <TeamActivityFeed
              items={items.map((i) => ({
                id: i.id,
                action: i.action,
                createdAt: i.createdAt,
                actor: i.actor ? { name: i.actor.name } : null,
                byPlatform: i.actor?.platform ?? false,
                target: i.target ? { name: i.target.name } : null,
                data: i.data,
              }))}
            />
            {query.hasNextPage && (
              <div className="mt-6 flex justify-center">
                <Button
                  variant="outline"
                  onClick={() => query.fetchNextPage()}
                  isLoading={query.isFetchingNextPage}
                >
                  Show older
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
