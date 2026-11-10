'use client';

import Link from 'next/link';
import { type ReactNode } from 'react';
import { CreditCard, Lock, LogOut, PauseCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import RoleBadge from '@/components/team/RoleBadge';
import { useTeamContext } from '@/hooks/use-team-context';
import { ROUTES } from '@/constants/routes';
import { permissionLabel, type TeamPermission } from '@/constants/team-permissions';

/**
 * Why a team member can't use a page: their seat is suspended, the
 * company's plan doesn't cover it, or their role doesn't include what the
 * page needs. The server refuses the requests anyway; this says why, and
 * who can change it.
 */
export default function TeamAccessNotice({
  permission,
  permissions,
  what,
}: {
  /** The permission the page needs */
  permission?: TeamPermission;
  /** …or any one of these */
  permissions?: TeamPermission[];
  /** "the company's billing" */
  what?: string;
}) {
  const team = useTeamContext();
  const ctx = team.context;
  const companyName = ctx?.company.name ?? 'your company';

  if (ctx?.status === 'SUSPENDED') {
    return (
      <NoticeCard
        icon={<PauseCircle className="h-6 w-6" />}
        tone="amber"
        title={`Your access to ${companyName} is suspended`}
        body="The company suspended your seat on its team, so you can't work in its jobs, applicants or plan for now. Your Hire Adda account is unaffected. Ask the company's owner or an admin to reactivate it."
        footer={<LeaveLink />}
      />
    );
  }
  if (ctx?.status === 'NO_SEAT') {
    const reason =
      team.seatIssue?.reason === 'OVER_LIMIT'
        ? `${companyName}'s plan has ${team.seatIssue.limit} seats and the team has ${team.seatIssue.used} people, so the most recent joiners wait for a seat.`
        : `${companyName}'s plan doesn't include team seats right now (it may have ended).`;
    return (
      <NoticeCard
        icon={<CreditCard className="h-6 w-6" />}
        tone="amber"
        title="Your seat is waiting for the company's plan"
        body={`${reason} You get access back as soon as the owner renews the plan, adds seats or frees one.`}
        footer={
          <div className="flex flex-wrap justify-center gap-2">
            {ctx.permissions.includes('billing.manage') && (
              <Link href={ROUTES.BILLING.MY_PLANS}>
                <Button size="sm">Renew the plan</Button>
              </Link>
            )}
            <LeaveLink />
          </div>
        }
      />
    );
  }
  const needed = permission ? [permission] : (permissions ?? []);
  return (
    <NoticeCard
      icon={<Lock className="h-6 w-6" />}
      tone="slate"
      title="Your role doesn't include this"
      body={`${what ? `To open ${what}` : 'To open this page'} you need ${needed.map((p) => `"${permissionLabel(p)}"`).join(' or ') || 'more access'} at ${companyName}. Ask the company's owner or an admin if you need it.`}
      footer={
        ctx ? (
          <div className="flex flex-col items-center gap-3">
            <p className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
              Your role <RoleBadge role={ctx.role} />
            </p>
            <Link href={ROUTES.EMPLOYER.TEAM_ROLES}>
              <Button size="sm" variant="outline">
                See what your role includes
              </Button>
            </Link>
          </div>
        ) : null
      }
    />
  );
}

function LeaveLink() {
  return (
    <Link href={`${ROUTES.EMPLOYER.TEAM_ROLES}#leave`}>
      <Button size="sm" variant="ghost">
        <LogOut className="mr-1.5 h-4 w-4" /> Leave the team
      </Button>
    </Link>
  );
}

function NoticeCard({
  icon,
  tone,
  title,
  body,
  footer,
}: {
  icon: ReactNode;
  tone: 'amber' | 'slate';
  title: string;
  body: string;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-[var(--border)] bg-white p-5 text-center shadow-sm sm:p-8">
      <div
        className={
          tone === 'amber'
            ? 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700'
            : 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
        }
      >
        {icon}
      </div>
      <h2 className="mt-4 text-lg font-semibold text-[var(--text)]">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{body}</p>
      {footer && <div className="mt-6">{footer}</div>}
    </div>
  );
}

/**
 * Renders the page when the person may use it (the owner, an employer in
 * no company, or a member whose working seat holds the permission), the
 * notice otherwise.
 */
export function TeamGuard({
  permission,
  permissions,
  what,
  children,
}: {
  permission?: TeamPermission;
  permissions?: TeamPermission[];
  what?: string;
  children: ReactNode;
}) {
  const team = useTeamContext();
  if (team.isLoading) {
    return (
      <div className="flex min-h-[40dvh] items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }
  const needed = permission ? [permission] : (permissions ?? []);
  const allowed =
    !team.context ||
    (team.context.status === 'ACTIVE' && (needed.length === 0 || team.canAny(...needed))) ||
    // Billing stays open to a waiting seat that looks after it
    (team.context.status === 'NO_SEAT' &&
      needed.length > 0 &&
      needed.every((p) => p === 'billing.view' || p === 'billing.manage') &&
      team.canAny(...needed));
  if (allowed) return <>{children}</>;
  return <TeamAccessNotice permission={permission} permissions={permissions} what={what} />;
}
