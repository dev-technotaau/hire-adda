'use client';

/**
 * System (24 Dec 2026): whether what the site runs on works, the background
 * jobs and why some failed, the latest events, those that couldn't be handled,
 * and replaying past ones. Super admins only.
 *
 * The failed events and the replay were at the foot of the dashboard, where a
 * replay started on one click. Backend: src/staff-dashboard/system.ts and
 * services/kafka-replay.service.ts.
 */

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Server } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import DeadLetters from '@/components/super-admin/system/DeadLetters';
import EventReplay from '@/components/super-admin/system/EventReplay';
import Events from '@/components/super-admin/system/Events';
import Queues from '@/components/super-admin/system/Queues';
import Status from '@/components/super-admin/system/Status';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { systemService } from '@/services/staff-dashboard.service';

export default function SystemPage() {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['system', 'report'],
    queryFn: () => systemService.report(),
    refetchInterval: 30_000,
  });

  return (
    <DashboardLayout requiredRole={['SUPER_ADMIN']}>
      <div className="space-y-6">
        <PageHeader
          variant="admin"
          icon={Server}
          title="System"
          description="Whether what the site runs on works, the jobs it does in the background, and the events it couldn’t handle."
        />
        {data ? (
          <>
            <Status report={data} />
            <div className="grid gap-6 xl:grid-cols-2">
              <Queues queues={data.queues} />
              <Events events={data.events} />
            </div>
          </>
        ) : isError ? (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn’t check the systems"
            description="The server didn’t answer. Try again in a moment."
            action={
              <Button onClick={() => void refetch()} isLoading={isFetching}>
                Try again
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} variant="rect" height={112} />
            ))}
          </div>
        )}
        <DeadLetters />
        <EventReplay />
      </div>
    </DashboardLayout>
  );
}
