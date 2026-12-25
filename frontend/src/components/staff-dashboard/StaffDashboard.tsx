'use client';

/**
 * The dashboard super admins and admins land on (24 Dec 2026): one page for
 * both, each part shown only to someone who may open the page it is about.
 *
 * Top to bottom: what waits for them, how the site is this minute, how it's
 * going (against the period before), day by day, what people did last and
 * look for, and a few numbers from every console. Platform Analytics has the
 * charts in full; System has the job queues and failed events.
 *
 * Backend: backend/src/staff-dashboard. Before, /super-admin and /admin were
 * two pages of 1,700 and 1,200 lines that repeated a few totals and knew
 * nothing of most of the menu.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, KeyRound } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import { flattenNav, type NavStructure } from '@/components/layout/Sidebar';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import Tabs from '@/components/ui/Tabs';
import { ROUTES } from '@/constants/routes';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { getGreeting } from '@/lib/utils';
import { staffDashboardService } from '@/services/staff-dashboard.service';
import type { PeriodDays, StaffDashboardData } from '@/types/staff-dashboard';
import Consoles from './Consoles';
import FigureTiles, { FiguresLoading } from './Figures';
import { JobsOpened, SearchesNothing, Sources } from './Lists';
import NeedsYouNow from './NeedsYouNow';
import QuickActions from './QuickActions';
import RecentActivity, { LATEST_NEEDS } from './RecentActivity';
import RightNow from './RightNow';
import Trend from './Trend';
import { opener, useStaffMenu } from './menu';
import { PERIODS, PERIOD_KEYS } from './words';

/** "Thursday, 24 December", in India */
const today = () =>
  new Date().toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

export default function StaffDashboard() {
  const { user } = useAuth();
  const { can, canAny, isSuperAdmin, isLoading: permissionsLoading } = usePermissions();
  const menu = useStaffMenu(user?.role);
  const [period, setPeriod] = useUrlParam<`${PeriodDays}`>('period', '7', PERIOD_KEYS);
  const days = Number(period) as PeriodDays;

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['staff-dashboard', days],
    queryFn: () => staffDashboardService.get(days),
    // The server keeps each part for a minute
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={getGreeting(user?.firstName)}
        description={today()}
        actions={
          <Tabs
            variant="pills"
            ariaLabel="The period the numbers cover"
            tabs={PERIODS}
            activeTab={period}
            onChange={(key) => setPeriod(key as `${PeriodDays}`)}
          />
        }
      />
      <QuickActions can={can} />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <NeedsYouNow menu={menu} />
        </div>
        <div className="min-w-0">
          {data ? (
            <RightNow data={data} isSuperAdmin={isSuperAdmin} />
          ) : (
            !isError && <Skeleton variant="rect" height={240} />
          )}
        </div>
      </div>

      {data ? (
        <Numbers
          data={data}
          menu={menu}
          isSuperAdmin={isSuperAdmin}
          seesLatest={canAny(...LATEST_NEEDS)}
        />
      ) : isError ? (
        <EmptyState
          icon={AlertTriangle}
          title="Couldn’t load the numbers"
          description="What waits for you above still works. Try again in a moment."
          action={
            <Button onClick={() => void refetch()} isLoading={isFetching}>
              Try again
            </Button>
          }
        />
      ) : (
        <FiguresLoading />
      )}

      {!permissionsLoading && !hasConsole(menu) && (
        <EmptyState
          icon={KeyRound}
          title="No console is yours yet"
          description="A super admin gives access in the Admin Control Centre. What you’re given shows here and in the menu."
        />
      )}
    </div>
  );
}

/** Whether the menu has more than what every admin has: this page and their own settings */
const EVERYONES: readonly string[] = [ROUTES.ADMIN.DASHBOARD, ROUTES.ADMIN.SETTINGS];
const hasConsole = (menu: NavStructure) =>
  flattenNav(menu).some((item) => !EVERYONES.includes(item.href));

function Numbers({
  data,
  menu,
  isSuperAdmin,
  seesLatest,
}: {
  data: StaffDashboardData;
  menu: NavStructure;
  isSuperAdmin: boolean;
  seesLatest: boolean;
}) {
  const open = opener(menu);
  const hasFigures = Object.keys(data.figures).length > 0;
  const seesLists = data.searchesNothing !== undefined || data.jobsOpened !== undefined;

  return (
    <>
      {hasFigures && <FigureTiles data={data} open={open} isSuperAdmin={isSuperAdmin} />}
      {hasFigures && (
        <div className="grid gap-6 xl:grid-cols-3">
          <div
            className={
              data.sources === undefined ? 'min-w-0 xl:col-span-3' : 'min-w-0 xl:col-span-2'
            }
          >
            <Trend data={data} />
          </div>
          {data.sources !== undefined && <Sources data={data} open={open} />}
        </div>
      )}
      {(seesLatest || seesLists) && (
        <div className={`grid gap-6 ${seesLatest && seesLists ? 'lg:grid-cols-2' : ''}`}>
          {seesLatest && <RecentActivity isSuperAdmin={isSuperAdmin} />}
          {seesLists && (
            <div className="min-w-0 space-y-6">
              <SearchesNothing data={data} open={open} />
              <JobsOpened data={data} />
            </div>
          )}
        </div>
      )}
      <Consoles data={data} menu={menu} open={open} isSuperAdmin={isSuperAdmin} />
    </>
  );
}
