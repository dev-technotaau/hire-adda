'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode } from 'react';
import { BarChart3, History, KeyRound, UserPlus, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import { useTeamContext } from '@/hooks/use-team-context';
import RoleBadge from '@/components/team/RoleBadge';
import type { TeamPermission } from '@/constants/team-permissions';
import type { SeatSummary } from '@/types/team';

interface TeamTab {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown with any one of these (none: everyone in the company) */
  any?: TeamPermission[];
  badge?: number;
}

/**
 * The top of every team page: the title, the company and the viewer's role,
 * and tabs between Members, Requests, Roles & permissions, Activity and
 * Usage (each shown to whoever may open it).
 */
export default function TeamPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  const pathname = usePathname();
  const team = useTeamContext();
  const pendingCount = team.pending.joinRequests;

  const allTabs: TeamTab[] = [
    { label: 'Members', href: ROUTES.EMPLOYER.TEAM, icon: Users, any: ['team.view'] },
    {
      label: 'Requests',
      href: ROUTES.EMPLOYER.TEAM_REQUESTS,
      icon: UserPlus,
      any: ['team.invite'],
      badge: pendingCount,
    },
    { label: 'Roles & permissions', href: ROUTES.EMPLOYER.TEAM_ROLES, icon: KeyRound },
    { label: 'Activity', href: ROUTES.EMPLOYER.TEAM_ACTIVITY, icon: History, any: ['team.view'] },
    {
      label: 'Usage',
      href: ROUTES.EMPLOYER.TEAM_USAGE,
      icon: BarChart3,
      any: ['team.manage', 'billing.view'],
    },
  ];
  const tabs = allTabs.filter((t) => !t.any || team.canAny(...t.any));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-[var(--text)]">{title}</h1>
          {description && <p className="mt-1 text-sm text-[var(--text-muted)]">{description}</p>}
          {team.context && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text)]">{team.context.company.name}</span>
              <span aria-hidden="true">·</span>
              <span>You&apos;re</span>
              <RoleBadge role={team.context.role} />
              {team.context.title && (
                <span className="text-[var(--text-muted)]">({team.context.title})</span>
              )}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
      <nav
        aria-label="Team pages"
        className="-mx-1 flex gap-1 overflow-x-auto border-b border-[var(--border)] px-1"
      >
        {tabs.map((tab) => {
          const active =
            tab.href === ROUTES.EMPLOYER.TEAM
              ? pathname === tab.href
              : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text)]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
              {Boolean(tab.badge) && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">
                  {tab.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** "4 of 10 seats used · 2 invitations open", with a bar when there's a cap. */
export function SeatMeter({ seats, className }: { seats: SeatSummary; className?: string }) {
  const { used, pendingInvites, limit, multiSeat } = seats;
  const capped = limit !== null;
  const pct = capped
    ? Math.min(100, Math.round(((used + pendingInvites) / Math.max(1, limit)) * 100))
    : 0;
  return (
    <div className={cn('rounded-xl border border-[var(--border)] bg-white p-4', className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-[var(--text)]">Seats</p>
        <p className="text-sm text-[var(--text-secondary)]">
          {!multiSeat ? (
            'No team seats on the plan'
          ) : capped ? (
            <>
              <span className="font-semibold text-[var(--text)]">{used}</span> of {limit} used
              {pendingInvites > 0 && <> · {pendingInvites} invited</>}
            </>
          ) : (
            <>
              <span className="font-semibold text-[var(--text)]">{used}</span> on the team
              {pendingInvites > 0 && <> · {pendingInvites} invited</>} · no seat limit
            </>
          )}
        </p>
      </div>
      {capped && multiSeat && (
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={limit ?? 0}
          aria-valuenow={used + pendingInvites}
          aria-label="Seats used, open invitations included"
        >
          <div
            className={cn(
              'h-full rounded-full transition-all',
              pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary',
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
