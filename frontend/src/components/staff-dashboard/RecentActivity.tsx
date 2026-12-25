'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  ExternalLink,
  FileText,
  IndianRupee,
  MessageSquare,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import Tabs from '@/components/ui/Tabs';
import Tooltip from '@/components/ui/Tooltip';
import Skeleton from '@/components/ui/Skeleton';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { staffDashboardService } from '@/services/staff-dashboard.service';
import type { ActivityItem, ActivityKind } from '@/types/staff-dashboard';
import { IconBox, Panel, Quiet } from './pieces';
import { ago, fullTime, sentenceOf } from './words';

const SHOWN = 8;

/** Any of these has something to list; the server lists each kind by its own */
export const LATEST_NEEDS = [
  PERM.USERS_CANDIDATES_VIEW,
  PERM.USERS_EMPLOYERS_VIEW,
  PERM.JOBS_VIEW,
  PERM.JOBS_APPLICATIONS_VIEW,
  PERM.EXTERNAL_JOBS_APPLICANTS_VIEW,
  PERM.BILLING_ORDERS_VIEW,
  PERM.SUPPORT_TICKETS_VIEW_ALL,
  PERM.SUPPORT_CONTACT_VIEW,
  PERM.SUPPORT_ENQUIRIES_VIEW,
  PERM.BILLING_QUOTES_VIEW,
  PERM.COMPANY_CLAIMS_VIEW,
];

const ICON: Record<ActivityKind, LucideIcon> = {
  candidate: UserPlus,
  employer: Building2,
  job: Briefcase,
  application: FileText,
  employerSiteApply: ExternalLink,
  payment: IndianRupee,
  ticket: MessageSquare,
  contactMessage: MessageSquare,
  hiringEnquiry: MessageSquare,
  quoteRequest: MessageSquare,
  companyClaim: BadgeCheck,
};

const FILTERS: Array<{ key: string; label: string; kinds: ActivityKind[] }> = [
  { key: 'joined', label: 'Sign-ups', kinds: ['candidate', 'employer', 'companyClaim'] },
  { key: 'applied', label: 'Applying', kinds: ['application', 'employerSiteApply'] },
  { key: 'jobs', label: 'Jobs', kinds: ['job'] },
  {
    key: 'wrote',
    label: 'Messages',
    kinds: ['ticket', 'contactMessage', 'hiringEnquiry', 'quoteRequest'],
  },
  { key: 'paid', label: 'Payments', kinds: ['payment'] },
];

function hrefOf({ kind, id }: ActivityItem, isSuperAdmin: boolean): string {
  switch (kind) {
    case 'candidate':
    case 'employer':
      return isSuperAdmin ? ROUTES.SUPER_ADMIN.USER_DETAIL(id) : ROUTES.ADMIN.USER_DETAIL(id);
    case 'job':
      return isSuperAdmin ? ROUTES.SUPER_ADMIN.JOB_DETAIL(id) : ROUTES.ADMIN.JOB_DETAIL(id);
    case 'application':
      return ROUTES.ADMIN.APPLICATIONS;
    case 'employerSiteApply':
      return ROUTES.SUPER_ADMIN.XJ_APPLICANTS;
    case 'payment':
      return `/super-admin/billing/orders/${id}`;
    case 'ticket':
      return ROUTES.ADMIN.TICKET_DETAIL(id);
    case 'contactMessage':
      return ROUTES.SUPER_ADMIN.SUPPORT_CONTACT_MESSAGES;
    case 'hiringEnquiry':
      return ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(id);
    case 'quoteRequest':
      return `/super-admin/billing/quotes/${id}`;
    case 'companyClaim':
      return ROUTES.SUPER_ADMIN.COMPANY_CLAIM(id);
  }
}

/**
 * The latest things people did, in one list by time. It names them, so each
 * look is an audit entry: asked for when the page opens, not every minute.
 */
export default function RecentActivity({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const [chosen, setChosen] = useState('all');
  const { data, isLoading, isError, dataUpdatedAt } = useQuery({
    queryKey: ['staff-dashboard', 'latest'],
    queryFn: () => staffDashboardService.latest(),
    staleTime: 5 * 60_000,
  });
  const activity = data?.items ?? [];
  // Only the kinds there are some of
  const filters = FILTERS.filter((f) => activity.some((a) => f.kinds.includes(a.kind)));
  const filter = filters.find((f) => f.key === chosen);
  const rows = (filter ? activity.filter((a) => filter.kinds.includes(a.kind)) : activity).slice(
    0,
    SHOWN,
  );
  const now = new Date(dataUpdatedAt);

  return (
    <Panel title="Latest" note="What people did last, newest first" className="h-full">
      {filters.length > 1 && (
        <Tabs
          variant="pills"
          ariaLabel="What to list"
          tabs={[
            { key: 'all', label: 'All' },
            ...filters.map(({ key, label }) => ({ key, label })),
          ]}
          activeTab={filter?.key ?? 'all'}
          onChange={setChosen}
          className="mb-3"
        />
      )}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={44} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Quiet>
          {isError || data?.incomplete ? 'Couldn’t load the latest right now.' : 'Nothing yet.'}
        </Quiet>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {rows.map((item) => {
            const { text, detail } = sentenceOf(item);
            return (
              <li key={`${item.kind}-${item.id}`}>
                <Link
                  href={hrefOf(item, isSuperAdmin)}
                  className="group flex items-center gap-3 py-2.5"
                >
                  <IconBox icon={ICON[item.kind]} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm font-medium break-words text-[var(--text)] group-hover:underline sm:line-clamp-1">
                      {text}
                    </span>
                    {detail && (
                      <span className="line-clamp-1 text-xs break-words text-[var(--text-muted)]">
                        {detail}
                      </span>
                    )}
                  </span>
                  <Tooltip content={fullTime(item.at)} inline className="shrink-0">
                    <time
                      dateTime={item.at}
                      className="text-xs whitespace-nowrap text-[var(--text-muted)]"
                    >
                      {ago(item.at, now)}
                    </time>
                  </Tooltip>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && data?.incomplete && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Some of the latest couldn’t be read.
        </p>
      )}
    </Panel>
  );
}
