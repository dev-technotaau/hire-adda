'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Info, LogOut, Minus } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { promptDialog } from '@/components/ui/dialog-service';
import TeamPageHeader from '@/components/team/TeamPageHeader';
import RoleBadge from '@/components/team/RoleBadge';
import { useTeamContext, TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import { teamService } from '@/services/team.service';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import {
  OWNER_GRANTED_PERMISSIONS,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  ROLE_PRESETS,
  TEAM_PERMISSION_GROUPS,
  type TeamPermission,
  type TeamRole,
} from '@/constants/team-permissions';
import type { ApiError } from '@/types/api';
import type { TeamCatalog } from '@/types/team';
import Tooltip from '@/components/ui/Tooltip';

interface CatalogView {
  groups: Array<{
    group: string;
    permissions: Array<{ key: TeamPermission; label: string; description: string }>;
  }>;
  presets: Record<TeamRole, readonly string[]>;
  descriptions: Record<TeamRole, string>;
  ownerGranted: readonly string[];
}

/** The live catalog (GET /employer/team/catalog), or the bundled copy while it loads. */
function useCatalogView(): CatalogView {
  const { data } = useQuery<TeamCatalog>({
    queryKey: ['employer', 'team', 'catalog'],
    queryFn: () => teamService.catalog(),
    staleTime: 60 * 60 * 1000,
  });
  return useMemo(() => {
    if (!data) {
      return {
        groups: TEAM_PERMISSION_GROUPS.map((g) => ({
          group: g.group,
          permissions: g.permissions.map((p) => ({ ...p })),
        })),
        presets: ROLE_PRESETS,
        descriptions: ROLE_DESCRIPTION,
        ownerGranted: OWNER_GRANTED_PERMISSIONS,
      };
    }
    const groups: CatalogView['groups'] = [];
    for (const p of data.permissions) {
      const last = groups[groups.length - 1];
      if (last && last.group === p.group) last.permissions.push(p);
      else groups.push({ group: p.group, permissions: [p] });
    }
    const presets = { ...ROLE_PRESETS } as Record<TeamRole, readonly string[]>;
    const descriptions = { ...ROLE_DESCRIPTION };
    for (const r of data.roles) {
      presets[r.role] = r.permissions;
      descriptions[r.role] = r.description;
    }
    return { groups, presets, descriptions, ownerGranted: data.ownerGranted };
  }, [data]);
}

const ROLES: TeamRole[] = [
  'OWNER',
  'ADMIN',
  'RECRUITER',
  'HIRING_MANAGER',
  'BILLING_MANAGER',
  'VIEWER',
];

const STATUS_COPY = {
  ACTIVE: { label: 'Active', variant: 'success' as const },
  SUSPENDED: { label: 'Suspended', variant: 'warning' as const },
  NO_SEAT: { label: 'Waiting for a seat', variant: 'error' as const },
};

export default function TeamRolesPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <RolesView />
    </DashboardLayout>
  );
}

function RolesView() {
  const team = useTeamContext();
  const qc = useQueryClient();
  const ctx = team.context;
  const catalog = useCatalogView();

  const leave = useMutation({
    mutationFn: (reason?: string) => teamService.leave(reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      qc.invalidateQueries({ queryKey: ['employer'] });
      qc.invalidateQueries({ queryKey: ['employers'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      showToast.success('You left the team');
      window.location.assign(ROUTES.EMPLOYER.DASHBOARD);
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Could not leave'),
  });

  const askLeave = async () => {
    const reason = await promptDialog({
      title: `Leave ${ctx?.company.name ?? 'the team'}?`,
      message:
        "You lose access to the company's jobs, applicants and plan at once. The owner and admins are told. To come back, someone has to invite you again.",
      label: 'Note to the team (optional)',
      multiline: true,
      confirmLabel: 'Leave the team',
    });
    if (reason === null) return;
    leave.mutate(reason.trim() || undefined);
  };

  if (team.isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  const mine = ctx?.seatPermissions ?? [];
  const status = ctx ? STATUS_COPY[ctx.status] : null;

  return (
    <div className="space-y-8">
      {ctx ? (
        <TeamPageHeader
          title="Roles & permissions"
          description="What each role on a company's team can do, and exactly what you can do."
        />
      ) : (
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Roles & permissions</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            How access works on a company&apos;s team on Hire Adda.
          </p>
        </div>
      )}

      {ctx ? (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[var(--text)]">Your access</h2>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
                <RoleBadge role={ctx.role} size="md" />
                {ctx.title && <span>{ctx.title}</span>}
                <span aria-hidden="true">·</span>
                <span>{ctx.company.name}</span>
                {status && (
                  <Badge variant={status.variant} size="sm">
                    {status.label}
                  </Badge>
                )}
              </p>
              <p className="mt-2 max-w-2xl text-sm text-[var(--text-muted)]">
                {ctx.isOwner
                  ? 'You own the company account: every permission, including the team, billing and handing the company over.'
                  : catalog.descriptions[ctx.role]}
                {ctx.joinedAt &&
                  ` ${ctx.isOwner ? 'Owner' : 'On the team'} since ${new Date(ctx.joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.`}
              </p>
            </div>
            {!ctx.isOwner && (
              <Button
                id="leave"
                variant="outline"
                onClick={askLeave}
                isLoading={leave.isPending}
                className="shrink-0"
              >
                <LogOut className="mr-1.5 h-4 w-4" /> Leave the team
              </Button>
            )}
          </div>
          {ctx.status !== 'ACTIVE' && (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {ctx.status === 'SUSPENDED'
                ? "Your seat is suspended: none of these apply until the company's owner or an admin reactivates it."
                : "The company's plan doesn't cover your seat right now: these apply again once it does (billing stays open to you if your role includes it)."}
            </p>
          )}
          <div className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.groups.map((g) => (
              <div key={g.group}>
                <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                  {g.group}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {g.permissions.map((p) => {
                    const has = mine.includes(p.key);
                    return (
                      <li
                        key={p.key}
                        className={cn(
                          'flex items-start gap-2 text-sm',
                          has
                            ? 'text-[var(--text)]'
                            : 'text-[var(--text-muted)] line-through decoration-[var(--border)]',
                        )}
                      >
                        <Tooltip content={p.description} className="flex-1">
                          <span className="flex items-start gap-2">
                            {has ? (
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            ) : (
                              <Minus className="mt-0.5 h-4 w-4 shrink-0" />
                            )}
                            {p.label}
                          </span>
                        </Tooltip>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          {!ctx.isOwner && (
            <p className="mt-5 flex items-start gap-2 text-xs text-[var(--text-muted)]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Need more? Ask the company&apos;s owner or an admin to change your access: they can
              adjust any permission without changing your role.
            </p>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-5">
          <p className="text-sm text-[var(--text-secondary)]">
            You&apos;re not in a company yet. Set up your company, or ask to join your
            company&apos;s team if it&apos;s already on Hire Adda.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={ROUTES.EMPLOYER.ONBOARDING}>
              <Button size="sm">Set up your company</Button>
            </Link>
            <Link href={ROUTES.EMPLOYER.JOIN_REQUEST}>
              <Button size="sm" variant="outline">
                Join your company
              </Button>
            </Link>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[var(--text)]">What each role can do</h2>
        <p className="max-w-3xl text-sm text-[var(--text-secondary)]">
          A role is a starting point: whoever manages the team can give someone more, or less, one
          permission at a time (their badge then says <em>Adjusted</em>). Seeing comes with doing: a
          person who can post jobs can see them.
        </p>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg-secondary)]">
                <th className="px-4 py-3 text-left text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                  Permission
                </th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 py-3 text-center">
                    <RoleBadge role={r} size="xs" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {catalog.groups.map((g) => (
                <GroupRows key={g.group} group={g} catalog={catalog} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Rule title="The owner">
            Owns the company account and its plan. Only the owner makes Admins, changes an Admin,
            gives or takes &ldquo;Manage members&rdquo; and &ldquo;Buy and manage plans&rdquo;, and
            hands the company over.
          </Rule>
          <Rule title="Managing the team">
            People who can manage members change roles and permissions, suspend and remove members,
            but never give a permission they don&apos;t hold, and never change their own access.
          </Rule>
          <Rule title="One company, one plan">
            Everyone works in the company&apos;s jobs, applicants and credits. Credits anyone uses
            come from the company&apos;s plan; the history shows who used them.
          </Rule>
        </div>
        <ul className="grid gap-2 text-sm text-[var(--text-secondary)] md:grid-cols-2">
          {ROLES.map((r) => (
            <li
              key={r}
              className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-white p-3"
            >
              <RoleBadge role={r} size="xs" />
              <span>
                {catalog.descriptions[r]}{' '}
                <span className="text-[var(--text-muted)]">
                  ({catalog.presets[r].length} permissions)
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function GroupRows({
  group,
  catalog,
}: {
  group: CatalogView['groups'][number];
  catalog: CatalogView;
}) {
  return (
    <>
      <tr className="border-b border-[var(--border)] bg-[var(--bg-secondary)]/50">
        <td
          colSpan={ROLES.length + 1}
          className="px-4 py-1.5 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase"
        >
          {group.group}
        </td>
      </tr>
      {group.permissions.map((p) => (
        <tr key={p.key} className="border-b border-[var(--border)] last:border-0">
          <td className="px-4 py-2.5">
            <p className="font-medium text-[var(--text)]">
              {p.label}
              {catalog.ownerGranted.includes(p.key) && (
                <span className="ml-1.5 rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800">
                  Owner gives
                </span>
              )}
            </p>
            <p className="text-xs text-[var(--text-muted)]">{p.description}</p>
          </td>
          {ROLES.map((r) => (
            <td key={r} className="px-2 py-2.5 text-center">
              {catalog.presets[r].includes(p.key) ? (
                <Check
                  className="mx-auto h-4 w-4 text-emerald-600"
                  aria-label={`${ROLE_LABEL[r]}: yes`}
                />
              ) : (
                <Minus
                  className="mx-auto h-4 w-4 text-[var(--border-hover)]"
                  aria-label={`${ROLE_LABEL[r]}: no`}
                />
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function Rule({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-sm font-semibold text-[var(--text)]">{title}</p>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">{children}</p>
    </div>
  );
}
