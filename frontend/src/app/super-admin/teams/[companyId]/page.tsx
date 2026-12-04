'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  KeyRound,
  MailX,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PlayCircle,
  Undo2,
  UserMinus,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { promptDialog } from '@/components/ui/dialog-service';
import { SeatMeter } from '@/components/team/TeamPageHeader';
import RoleBadge from '@/components/team/RoleBadge';
import TeamActivityFeed from '@/components/team/TeamActivityFeed';
import SaMemberAccessModal, {
  type SaAccessTarget,
} from '@/components/super-admin/teams/SaMemberAccessModal';
import SaTransferOwnershipModal from '@/components/super-admin/teams/SaTransferOwnershipModal';
import SaRemoveMemberModal from '@/components/super-admin/teams/SaRemoveMemberModal';
import { CompanyFollowersPanel } from '@/components/super-admin/FollowDrillPanels';
import CompanyReviewsPanel from '@/components/super-admin/CompanyReviewsPanel';
import {
  superAdminTeamsService,
  type SaTeamInvitation,
  type SaTeamMember,
} from '@/services/super-admin-teams.service';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { TEAM_PERMISSION_GROUPS } from '@/constants/team-permissions';
import { cn, formatRelativeDate } from '@/lib/utils';
import type { ApiError } from '@/types/api';
import { useListHref } from '@/hooks/use-url-state';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';

type Tab = 'members' | 'invitations' | 'requests' | 'blocked' | 'activity' | 'audit';
const TABS: readonly Tab[] = ['members', 'invitations', 'requests', 'blocked', 'activity', 'audit'];

const fmt = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

const SOURCE: Record<string, string> = {
  INVITE: 'by invitation',
  JOIN_REQUEST: 'by request',
  OWNERSHIP_TRANSFER: 'after a handover',
};

const INVITE_STATE: Record<
  SaTeamInvitation['status'],
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' }
> = {
  PENDING: { label: 'Waiting', variant: 'warning' },
  ACCEPTED: { label: 'Accepted', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
  REVOKED: { label: 'Withdrawn', variant: 'neutral' },
};

const JOIN_STATE: Record<
  string,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' }
> = {
  PENDING: { label: 'Waiting', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  CANCELLED: { label: 'Withdrawn', variant: 'neutral' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
};

/** A reason for a support action (at least 5 characters, as the API wants). */
async function askReason(
  title: string,
  message: string,
  confirmLabel: string,
): Promise<string | null> {
  const reason = await promptDialog({
    title,
    message,
    label: "Reason (the company's owner sees it)",
    multiline: true,
    required: true,
    confirmLabel,
  });
  if (reason === null) return null;
  if (reason.trim().length < 5) {
    showToast.error('Say why in a few words (at least 5 characters)');
    return null;
  }
  return reason.trim();
}

export default function SuperAdminTeamDetailPage() {
  // "Back to …" returns to the list as it was left
  const listHref = useListHref('/super-admin/teams');
  const params = useParams();
  const companyId = String(params?.companyId ?? '');
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.TEAMS_MANAGE);
  const canRevoke = can(PERM.TEAMS_REVOKE);
  const canTransfer = can(PERM.TEAMS_TRANSFER);
  const [tab, setTab] = useUrlParam<Tab>('tab', 'members', TABS);
  const [showFormer, setShowFormer] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<SaAccessTarget | null>(null);
  const [removing, setRemoving] = useState<SaTeamMember | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['super-admin', 'teams', companyId],
    queryFn: () => superAdminTeamsService.detail(companyId),
    enabled: Boolean(companyId),
  });

  const activity = useInfiniteQuery({
    queryKey: ['super-admin', 'teams', companyId, 'activity'],
    queryFn: ({ pageParam }) =>
      superAdminTeamsService.activity(companyId, { before: pageParam, limit: 50 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled: Boolean(companyId) && tab === 'activity',
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['super-admin', 'teams', companyId] });
  const failed = (fallback: string) => (err: unknown) =>
    showToast.error((err as ApiError).message || fallback);

  const suspend = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      superAdminTeamsService.suspend(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Member suspended', 'They and the owner were told.');
    },
    onError: failed('Not suspended'),
  });
  const reactivate = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      superAdminTeamsService.reactivate(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Member reactivated');
    },
    onError: failed('Not reactivated'),
  });
  const revokeInvite = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      superAdminTeamsService.revokeInvitation(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Invitation withdrawn');
    },
    onError: failed('Not withdrawn'),
  });
  const unblock = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      superAdminTeamsService.unblock(companyId, id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Block lifted');
    },
    onError: failed('Not lifted'),
  });
  const liftHold = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      superAdminTeamsService.liftPlatformBlock(companyId, id, reason),
    onSuccess: () => {
      refresh();
      showToast.success(
        'Lifted',
        'The company can add them to the team again. The owner was told.',
      );
    },
    onError: failed('Not lifted'),
  });

  const members = useMemo(() => data?.members ?? [], [data?.members]);
  const shownMembers = members.filter((m) => showFormer || m.status !== 'REVOKED');

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="teams.view">
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }
  if (!data) {
    return (
      <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="teams.view">
        <Card padding="lg">
          <p className="text-sm text-[var(--text-muted)]">
            {(error as unknown as ApiError | null)?.message || 'Team not found.'}
          </p>
          <Link
            href={listHref}
            className="text-primary mt-3 inline-flex items-center gap-1 text-sm"
          >
            <ArrowLeft className="h-4 w-4" /> Back to teams
          </Link>
        </Card>
      </DashboardLayout>
    );
  }

  const { company, seats, invitations, joinRequests, blocks, platformBlocks, audit } = data;
  const ownerName =
    [company.user.firstName, company.user.lastName].filter(Boolean).join(' ') || company.user.email;
  const counts = {
    active: members.filter((m) => !m.isOwner && m.status === 'ACTIVE').length,
    suspended: members.filter((m) => m.status === 'SUSPENDED').length,
    waiting: members.filter((m) => m.seatCovered === false).length,
    former: members.filter((m) => m.status === 'REVOKED').length,
  };

  const memberActions = (m: SaTeamMember): DropdownItem[] => {
    if (m.isOwner || m.status === 'REVOKED') return [];
    const items: DropdownItem[] = [];
    if (canManage) {
      items.push({
        label: 'Change access',
        icon: Pencil,
        onClick: () =>
          setEditing({
            id: m.id,
            kind: 'member',
            name: m.name,
            email: m.email,
            role: m.role,
            permissions: m.permissions,
            title: m.title,
          }),
      });
      if (m.status === 'ACTIVE') {
        items.push({
          label: 'Suspend',
          icon: PauseCircle,
          onClick: async () => {
            const reason = await askReason(
              `Suspend ${m.name}?`,
              `They lose access to ${company.companyName} until reactivated. They and the owner are emailed.`,
              'Suspend',
            );
            if (reason) suspend.mutate({ id: m.id, reason });
          },
        });
      }
      if (m.status === 'SUSPENDED') {
        items.push({
          label: 'Reactivate',
          icon: PlayCircle,
          onClick: async () => {
            const reason = await askReason(
              `Reactivate ${m.name}?`,
              'They get back the access they had (if the plan covers their seat).',
              'Reactivate',
            );
            if (reason) reactivate.mutate({ id: m.id, reason });
          },
        });
      }
    }
    if (canRevoke) {
      if (items.length) items.push({ label: '', onClick: () => {}, separator: true });
      items.push({
        label: 'Remove from the team',
        icon: UserMinus,
        destructive: true,
        onClick: () => setRemoving(m),
      });
    }
    return items;
  };

  const tabs: Array<{ key: Tab; label: string; count?: number }> = [
    { key: 'members', label: 'Members', count: counts.active + counts.suspended + 1 },
    { key: 'invitations', label: 'Invitations', count: invitations.length },
    { key: 'requests', label: 'Requests to join', count: joinRequests.length },
    { key: 'blocked', label: 'Blocked', count: blocks.length + platformBlocks.length },
    { key: 'activity', label: 'Activity' },
    { key: 'audit', label: 'Audit log', count: audit.length },
  ];

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="teams.view">
      <div className="space-y-6">
        <Link
          href={listHref}
          className="text-primary inline-flex items-center gap-1.5 text-sm hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Back to teams
        </Link>

        <Card padding="lg">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-secondary)]">
                {company.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={company.logo}
                    alt={company.companyName}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <Building2 className="h-7 w-7 text-[var(--text-muted)]" />
                )}
              </div>
              <div>
                <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold text-[var(--text)]">
                  {company.companyName}
                  {company.isVerified && (
                    <CheckCircle className="h-5 w-5 text-blue-600" aria-label="Verified" />
                  )}
                  {company.integrityStatus !== 'CLEAR' && (
                    <Badge variant="warning" size="sm">
                      {company.integrityStatus === 'RESTRICTED' ? 'Restricted' : 'Under review'}
                    </Badge>
                  )}
                </h1>
                <AuditHistoryLink kind="record" id={companyId} entity="CompanyProfile" />
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-muted)]">
                  <RoleBadge role="OWNER" size="xs" /> {ownerName} · {company.user.email}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  Created {new Date(company.createdAt).toLocaleDateString('en-IN')}
                  {company.slug && (
                    <Link
                      href={`/companies/${company.slug}`}
                      target="_blank"
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      Public page <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                  <Link
                    href={`/super-admin/users/${company.user.id}`}
                    className="text-primary inline-flex items-center gap-1 hover:underline"
                  >
                    Owner&apos;s account <ExternalLink className="h-3 w-3" />
                  </Link>
                  {/* Its "Connect your ATS" connections and requests, external jobs and aliases */}
                  {can(PERM.EXTERNAL_JOBS_COMPANIES_VIEW) && (
                    <Link
                      href={`/super-admin/external-jobs/companies/${companyId}`}
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      ATS connections &amp; external jobs <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </p>
              </div>
            </div>
            {canTransfer && (
              <Button variant="outline" onClick={() => setTransferOpen(true)}>
                <KeyRound className="mr-1.5 h-4 w-4" /> Change owner
              </Button>
            )}
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-[1fr_auto]">
            <SeatMeter seats={seats} />
            <div className="xs:grid-cols-4 grid grid-cols-2 gap-2">
              <Mini label="Active" value={counts.active} />
              <Mini label="Suspended" value={counts.suspended} warn={counts.suspended > 0} />
              <Mini label="No seat" value={counts.waiting} warn={counts.waiting > 0} />
              <Mini label="Former" value={counts.former} />
            </div>
          </div>
        </Card>

        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-[var(--border)]">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                '-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                tab === t.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]',
              )}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className="ml-1.5 rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px]">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab === 'members' && (
          <Card padding="md">
            <label className="mb-3 flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="checkbox"
                className="accent-primary h-4 w-4"
                checked={showFormer}
                onChange={(e) => setShowFormer(e.target.checked)}
              />
              Show former members
            </label>
            <ul className="divide-y divide-[var(--border)]">
              {shownMembers.map((m) => {
                const actions = memberActions(m);
                const open = expanded === m.id;
                const usage = Object.entries(m.usage30d.perUnit);
                return (
                  <li key={m.id} className="py-3">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <Avatar
                          src={m.avatar}
                          firstName={m.name.split(' ')[0]}
                          lastName={m.name.split(' ').slice(1).join(' ')}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text)]">
                            {m.name}
                            <RoleBadge role={m.role} size="xs" />
                            {m.customized && (
                              <span className="rounded-full border border-dashed border-[var(--border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                                Adjusted
                              </span>
                            )}
                            <MemberStatus member={m} />
                          </p>
                          <p className="truncate text-sm text-[var(--text-muted)]">
                            {m.email}
                            {m.title ? ` · ${m.title}` : ''}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                            {m.isOwner
                              ? `Owner since ${fmt(m.joinedAt)}`
                              : m.status === 'REVOKED'
                                ? `Left ${fmt(m.revokedAt)}${m.revokedBy ? ` (by ${m.revokedBy})` : ''}`
                                : `Joined ${fmt(m.joinedAt)} ${m.source ? (SOURCE[m.source] ?? '') : ''}${m.invitedBy ? ` · added by ${m.invitedBy.name}` : ''}`}
                            {m.lastActiveAt && ` · active ${formatRelativeDate(m.lastActiveAt)}`}
                            {m.usage30d.total > 0 &&
                              ` · 30-day use ${m.usage30d.total} (${usage.map(([u, n]) => `${prettyUnit(u)} ${n}`).join(', ')})`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 md:justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setExpanded(open ? null : m.id)}
                          aria-expanded={open}
                          aria-label={open ? 'Hide permissions' : 'Show permissions'}
                        >
                          {open ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </Button>
                        {actions.length > 0 && (
                          <Dropdown
                            align="right"
                            items={actions}
                            trigger={
                              <span
                                role="button"
                                aria-label={`Actions for ${m.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] hover:bg-[var(--bg-secondary)]"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </span>
                            }
                          />
                        )}
                      </div>
                    </div>
                    {open && (
                      <div className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-3 md:ml-[3.25rem]">
                        {m.status === 'SUSPENDED' && (
                          <p className="mb-2 text-sm text-amber-800">
                            Suspended {fmt(m.suspendedAt)}
                            {m.suspendedBy ? ` by ${m.suspendedBy}` : ''}
                            {m.suspendReason ? `: ${m.suspendReason}` : ''}
                            {m.suspendedByPlatform &&
                              ' Only Hire Adda can lift it: the company can’t.'}
                          </p>
                        )}
                        {m.status === 'REVOKED' && m.removeReason && (
                          <p className="mb-2 text-sm text-[var(--text-secondary)]">
                            Reason: {m.removeReason}
                          </p>
                        )}
                        {m.keptOff && (
                          <p className="mb-2 text-sm text-amber-800">
                            Kept off the team: the company can&apos;t invite them and their requests
                            to join are refused. Lift it on the Blocked tab.
                          </p>
                        )}
                        {m.customized && (
                          <p className="mb-2 text-xs text-[var(--text-muted)]">
                            Adjusted from the preset:
                            {m.permissionGrants.length > 0 && ` +${m.permissionGrants.join(', +')}`}
                            {m.permissionRevokes.length > 0 &&
                              ` −${m.permissionRevokes.join(', −')}`}
                          </p>
                        )}
                        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                          {TEAM_PERMISSION_GROUPS.map((g) => {
                            const held = g.permissions.filter((p) => m.permissions.includes(p.key));
                            return (
                              <div key={g.group}>
                                <p className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                                  {g.group}
                                </p>
                                <p className="text-sm text-[var(--text-secondary)]">
                                  {held.length ? held.map((p) => p.label).join(', ') : '—'}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {tab === 'invitations' && (
          <Card padding="md">
            {invitations.length === 0 ? (
              <EmptyState
                icon={MailX}
                title="No invitations"
                description="Invitations the company sent show here."
              />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {invitations.map((i) => {
                  const state = INVITE_STATE[i.status];
                  return (
                    <li
                      key={i.id}
                      className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]">
                          {i.email}
                          <RoleBadge role={i.role} size="xs" />
                          <Badge variant={state.variant} size="sm">
                            {state.label}
                          </Badge>
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {i.title ? `${i.title} · ` : ''}Invited {fmt(i.invitedAt)}
                          {i.invitedBy ? ` by ${i.invitedBy.name}` : ''}
                          {i.sendCount > 1 ? ` · sent ${i.sendCount} times` : ''}
                          {i.status === 'PENDING' && i.expiresAt
                            ? ` · open until ${fmt(i.expiresAt)}`
                            : ''}
                          {i.status === 'DECLINED' && i.declineReason
                            ? ` · “${i.declineReason}”`
                            : ''}
                          {i.status === 'REVOKED'
                            ? ` · withdrawn ${fmt(i.revokedAt)}${i.revokedBy ? ` by ${i.revokedBy}` : ''}${i.removeReason ? `: ${i.removeReason}` : ''}`
                            : ''}
                        </p>
                      </div>
                      {canManage && i.status === 'PENDING' && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={revokeInvite.isPending && revokeInvite.variables?.id === i.id}
                          onClick={async () => {
                            const reason = await askReason(
                              `Withdraw the invitation to ${i.email}?`,
                              'The link stops working; the invitee and the company are told.',
                              'Withdraw',
                            );
                            if (reason) revokeInvite.mutate({ id: i.id, reason });
                          }}
                        >
                          <MailX className="mr-1.5 h-4 w-4" /> Withdraw
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        {tab === 'requests' && (
          <Card padding="md">
            {joinRequests.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No requests to join"
                description="People who asked to join this company show here."
              />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {joinRequests.map((r) => {
                  const state = JOIN_STATE[r.status] ?? JOIN_STATE.EXPIRED;
                  return (
                    <li key={r.id} className="py-3">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]">
                        {r.requester?.name ?? 'Deleted account'}
                        <span className="font-normal text-[var(--text-muted)]">
                          {r.requester?.email}
                        </span>
                        <Badge variant={state.variant} size="sm">
                          {state.label}
                        </Badge>
                        {!r.notified && r.status === 'PENDING' && (
                          <Badge variant="neutral" size="sm">
                            Email not confirmed yet
                          </Badge>
                        )}
                        {r.role && r.status === 'APPROVED' && <RoleBadge role={r.role} size="xs" />}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Asked {fmt(r.createdAt)}
                        {r.title ? ` as ${r.title}` : ''}
                        {r.status === 'PENDING' ? ` · open until ${fmt(r.expiresAt)}` : ''}
                        {r.decidedAt ? ` · answered ${fmt(r.decidedAt)}` : ''}
                        {r.decidedBy ? ` by ${r.decidedBy}` : ''}
                        {r.decisionNote ? ` · “${r.decisionNote}”` : ''}
                      </p>
                      {r.message && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)] italic">
                          “{r.message}”
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        {tab === 'blocked' && platformBlocks.length > 0 && (
          <Card padding="md">
            <h2 className="text-sm font-semibold text-[var(--text)]">Kept off by Hire Adda</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              People the support team removed and keeps off this team: the company can&apos;t invite
              them, and their requests to join are refused. Only the support team lifts this.
            </p>
            <ul className="mt-2 divide-y divide-[var(--border)]">
              {platformBlocks.map((b) => {
                const who = b.name ?? b.emails[0] ?? 'A former member';
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text)]">{who}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {b.emails.join(', ')} · removed {fmt(b.createdAt)}
                        {b.createdBy ? ` by ${b.createdBy}` : ''} · “{b.reason}”
                      </p>
                    </div>
                    {canRevoke && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={liftHold.isPending && liftHold.variables?.id === b.id}
                        onClick={async () => {
                          const reason = await askReason(
                            `Let ${who} be added to the team again?`,
                            'The company can invite them, and approve a request from them, once more. The owner is told.',
                            'Lift',
                          );
                          if (reason) liftHold.mutate({ id: b.id, reason });
                        }}
                      >
                        <Undo2 className="mr-1.5 h-4 w-4" /> Lift
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {tab === 'blocked' && (
          <Card padding="md">
            {platformBlocks.length > 0 && (
              <h2 className="mb-1 text-sm font-semibold text-[var(--text)]">
                Blocked by the company
              </h2>
            )}
            {blocks.length === 0 ? (
              <EmptyState
                icon={Ban}
                title="Nobody is blocked"
                description="People this company blocked from asking to join show here."
              />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {blocks.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text)]">{b.email}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Blocked {fmt(b.createdAt)}
                        {b.createdBy ? ` by ${b.createdBy}` : ''}
                        {b.reason ? ` · “${b.reason}”` : ''}
                      </p>
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={unblock.isPending && unblock.variables?.id === b.id}
                        onClick={async () => {
                          const reason = await askReason(
                            `Lift the block on ${b.email}?`,
                            'They can ask to join this company again. The owner is told.',
                            'Lift the block',
                          );
                          if (reason) unblock.mutate({ id: b.id, reason });
                        }}
                      >
                        <Undo2 className="mr-1.5 h-4 w-4" /> Lift block
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {tab === 'activity' && (
          <Card padding="md">
            {activity.isLoading ? (
              <div className="flex justify-center py-10">
                <Spinner />
              </div>
            ) : (activity.data?.pages ?? []).flatMap((p) => p.items).length === 0 ? (
              <EmptyState icon={Activity} title="No team activity yet" />
            ) : (
              <>
                <TeamActivityFeed
                  showActorEmail
                  items={(activity.data?.pages ?? []).flatMap((p) =>
                    p.items.map((i) => ({
                      id: i.id,
                      action: i.action,
                      createdAt: i.createdAt,
                      actor: i.actor ? { name: i.actor.name, email: i.actor.email } : null,
                      byPlatform: i.byPlatform,
                      target: i.target ? { name: i.target.name, email: i.target.email } : null,
                      data: i.data,
                    })),
                  )}
                />
                {activity.hasNextPage && (
                  <div className="mt-6 flex justify-center">
                    <Button
                      variant="outline"
                      onClick={() => activity.fetchNextPage()}
                      isLoading={activity.isFetchingNextPage}
                    >
                      Show older
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        )}

        {tab === 'audit' && (
          <Card padding="md">
            {audit.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">No audit entries yet.</p>
            ) : (
              <ul className="space-y-2">
                {audit.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 text-sm">
                    <Activity className="mt-0.5 h-4 w-4 text-[var(--text-muted)]" />
                    <div className="flex-1">
                      <p>
                        <span className="font-mono text-xs text-[var(--text-muted)]">
                          {new Date(entry.createdAt).toLocaleString('en-IN')}
                        </span>{' '}
                        <strong>{entry.action.replace(/_/g, ' ').toLowerCase()}</strong>
                        {entry.details ? (
                          <span className="text-[var(--text-muted)]">
                            {' '}
                            — {summariseDetails(entry.details)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {/* Follow-graph drill-down — candidates following this company. */}
        <CompanyFollowersPanel companyId={companyId} />

        {/* Reviews drill-down — paginated reviews + per-row moderation
            actions (Approve / Flag / Reject / Delete). All statuses
            shown so admins can audit the full history. */}
        <CompanyReviewsPanel companyId={companyId} />
      </div>

      <SaMemberAccessModal
        companyId={companyId}
        target={editing}
        onClose={() => setEditing(null)}
      />
      <SaRemoveMemberModal
        companyName={company.companyName}
        member={removing}
        onClose={() => setRemoving(null)}
      />
      <SaTransferOwnershipModal
        isOpen={transferOpen}
        onClose={() => setTransferOpen(false)}
        companyId={companyId}
        companyName={company.companyName}
        ownerName={ownerName}
        members={members}
      />
    </DashboardLayout>
  );
}

function MemberStatus({ member: m }: { member: SaTeamMember }) {
  if (m.status === 'REVOKED' && m.keptOff) {
    return (
      <Badge variant="warning" size="sm">
        Former · kept off
      </Badge>
    );
  }
  if (m.status === 'REVOKED') return <Badge size="sm">Former</Badge>;
  if (m.status === 'SUSPENDED')
    return (
      <Badge variant="warning" size="sm">
        {m.suspendedByPlatform ? 'Suspended by Hire Adda' : 'Suspended'}
      </Badge>
    );
  if (m.seatCovered === false)
    return (
      <Badge variant="error" size="sm">
        No seat on the plan
      </Badge>
    );
  if (m.account && !m.account.active)
    return (
      <Badge variant="error" size="sm">
        Account inactive
      </Badge>
    );
  if (m.account && !m.account.emailVerified)
    return (
      <Badge variant="neutral" size="sm">
        Email unconfirmed
      </Badge>
    );
  return null;
}

function Mini({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-center">
      <p
        className={
          warn ? 'text-lg font-bold text-amber-700' : 'text-lg font-bold text-[var(--text)]'
        }
      >
        {value}
      </p>
      <p className="text-[11px] text-[var(--text-muted)]">{label}</p>
    </div>
  );
}

function summariseDetails(d: unknown): string {
  if (!d || typeof d !== 'object') return '';
  const keys = Object.keys(d as Record<string, unknown>);
  return keys
    .filter((k) => k !== 'requestId' && k !== 'companyId')
    .slice(0, 5)
    .map((k) => `${k}=${truncate(stringify((d as Record<string, unknown>)[k]))}`)
    .join(' · ');
}

function stringify(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join(',');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function truncate(s: string): string {
  return s.length > 40 ? s.slice(0, 37) + '…' : s;
}

function prettyUnit(unit: string): string {
  return unit
    .toLowerCase()
    .split('_')
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join(' ');
}
