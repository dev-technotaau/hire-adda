'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  History,
  KeyRound,
  LogOut,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PlayCircle,
  Search,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import TeamPageHeader, { SeatMeter } from '@/components/team/TeamPageHeader';
import { TeamGuard } from '@/components/team/TeamAccessNotice';
import RoleBadge from '@/components/team/RoleBadge';
import InviteMembersModal from '@/components/team/InviteMembersModal';
import EditAccessModal, { type AccessTarget } from '@/components/team/EditAccessModal';
import TransferOwnershipModal from '@/components/team/TransferOwnershipModal';
import { useTeamContext, TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import { useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { teamService } from '@/services/team.service';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABEL, TEAM_PERMISSION_GROUPS, type TeamRole } from '@/constants/team-permissions';
import { formatRelativeDate } from '@/lib/utils';
import type { TeamMemberRow } from '@/types/team';
import type { ApiError } from '@/types/api';

const SOURCE_LABEL: Record<string, string> = {
  INVITE: 'by invitation',
  JOIN_REQUEST: 'by request',
  OWNERSHIP_TRANSFER: 'after handing the company over',
};

const fmtDate = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export default function EmployerTeamMembersPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <TeamGuard permission="team.view" what="the team">
        <MembersView />
      </TeamGuard>
    </DashboardLayout>
  );
}

function MembersView() {
  const qc = useQueryClient();
  const team = useTeamContext();
  const upgrade = useUpgradeModal();
  const [showFormer, setShowFormer] = useState(false);
  // The search and filters live in the address, so a reload or coming back
  // keeps them
  const [query, setQuery] = useUrlSearch('q', { delay: 300 });
  const [roleFilter, setRoleFilter] = useUrlParam('role', '', [
    '',
    'OWNER',
    'ADMIN',
    'RECRUITER',
    'HIRING_MANAGER',
    'BILLING_MANAGER',
    'VIEWER',
  ]);
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', [
    '',
    'ACTIVE',
    'SUSPENDED',
    'WAITING',
    'REVOKED',
  ]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<AccessTarget | null>(null);
  const [handover, setHandover] = useState<{ open: boolean; userId: string | null }>({
    open: false,
    userId: null,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['employer', 'team', 'members', { former: showFormer }],
    queryFn: () => teamService.list({ former: showFormer }),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['employer', 'team'] });
    qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
  };
  const onError = (fallback: string) => (err: unknown) => {
    const e = err as ApiError;
    showToast.error(e.message || fallback);
  };

  const suspend = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      teamService.suspend(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Access suspended', 'They were told by email.');
    },
    onError: onError('Could not suspend this member'),
  });
  const reactivate = useMutation({
    mutationFn: (id: string) => teamService.reactivate(id),
    onSuccess: () => {
      refresh();
      showToast.success('Access restored');
    },
    onError: onError('Could not reactivate this member'),
  });
  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => teamService.remove(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Removed from the team');
    },
    onError: onError('Could not remove this member'),
  });
  const leave = useMutation({
    mutationFn: (reason?: string) => teamService.leave(reason),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ['employers'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      showToast.success('You left the team');
      window.location.assign(ROUTES.EMPLOYER.DASHBOARD);
    },
    onError: onError('Could not leave the team'),
  });

  const viewer = data?.viewer;
  const members = useMemo(() => data?.members ?? [], [data?.members]);
  const giver = {
    isOwner: Boolean(viewer?.isOwner),
    permissions: viewer?.permissions ?? [],
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => {
      if (q && ![m.name, m.email, m.title ?? ''].some((v) => v.toLowerCase().includes(q)))
        return false;
      if (roleFilter && m.role !== roleFilter) return false;
      if (statusFilter === 'WAITING') return m.seatCovered === false;
      if (statusFilter && m.status !== statusFilter) return false;
      return true;
    });
  }, [members, query, roleFilter, statusFilter]);

  const counts = useMemo(
    () => ({
      active: members.filter((m) => m.status === 'ACTIVE').length,
      suspended: members.filter((m) => m.status === 'SUSPENDED').length,
      waiting: members.filter((m) => m.seatCovered === false).length,
      former: members.filter((m) => m.status === 'REVOKED').length,
    }),
    [members],
  );

  const handoverCandidates = members
    .filter((m) => m.can.makeOwner && m.userId)
    .map((m) => ({
      userId: m.userId!,
      name: m.name,
      email: m.email,
      avatar: m.avatar,
      role: m.role,
      title: m.title,
    }));

  const askSuspend = async (m: TeamMemberRow) => {
    const reason = await promptDialog({
      title: `Suspend ${m.name}?`,
      message:
        "They lose access to the company's jobs, applicants and plan until you reactivate them. Their seat, history and the jobs they posted stay.",
      label: 'Reason (they see it)',
      placeholder: 'e.g. On leave until the audit is finished',
      multiline: true,
      confirmLabel: 'Suspend',
    });
    if (reason === null) return;
    suspend.mutate({ id: m.id, reason: reason.trim() || undefined });
  };
  const askReactivate = async (m: TeamMemberRow) => {
    const ok = await confirmDialog({
      title: `Reactivate ${m.name}?`,
      message: `They get back the access they had: ${ROLE_LABEL[m.role]}${m.customized ? ' (adjusted)' : ''}.`,
      confirmLabel: 'Reactivate',
    });
    if (ok) reactivate.mutate(m.id);
  };
  const askRemove = async (m: TeamMemberRow) => {
    const reason = await promptDialog({
      title: `Remove ${m.name} from the team?`,
      message:
        'They lose access at once. Their Hire Adda account stays theirs, and the jobs they posted stay with the company. To bring them back, invite them again.',
      label: 'Reason (they see it)',
      placeholder: 'e.g. Moved to our sister company',
      multiline: true,
      confirmLabel: 'Remove',
    });
    if (reason === null) return;
    remove.mutate({ id: m.id, reason: reason.trim() || undefined });
  };
  const askLeave = async () => {
    const reason = await promptDialog({
      title: `Leave ${data?.company.companyName ?? 'the team'}?`,
      message:
        "You lose access to the company's jobs, applicants and plan. The owner and admins are told. To come back, someone has to invite you again.",
      label: 'Note to the team (optional)',
      multiline: true,
      confirmLabel: 'Leave the team',
    });
    if (reason === null) return;
    leave.mutate(reason.trim() || undefined);
  };

  const actionsFor = (m: TeamMemberRow): DropdownItem[] => {
    const items: DropdownItem[] = [];
    if (m.can.edit) {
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
    }
    if (m.can.suspend)
      items.push({ label: 'Suspend access', icon: PauseCircle, onClick: () => askSuspend(m) });
    if (m.can.reactivate)
      items.push({ label: 'Reactivate', icon: PlayCircle, onClick: () => askReactivate(m) });
    if (m.can.makeOwner) {
      items.push({
        label: 'Make owner',
        icon: Crown,
        onClick: () => setHandover({ open: true, userId: m.userId }),
      });
    }
    if (!m.isOwner) {
      items.push({
        label: 'See their history',
        icon: History,
        onClick: () => {
          window.location.href = `${ROUTES.EMPLOYER.TEAM_ACTIVITY}?seat=${encodeURIComponent(m.id)}`;
        },
      });
    }
    if (m.can.remove) {
      if (items.length) items.push({ label: '', onClick: () => {}, separator: true });
      items.push({
        label: 'Remove from team',
        icon: UserMinus,
        destructive: true,
        onClick: () => askRemove(m),
      });
    }
    return items;
  };

  const seats = data?.seats;
  const roleOptions = [
    { value: '', label: 'All roles' },
    ...(
      ['OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'BILLING_MANAGER', 'VIEWER'] as TeamRole[]
    ).map((r) => ({ value: r, label: ROLE_LABEL[r] })),
  ];
  const statusOptions = [
    { value: '', label: 'Any status' },
    { value: 'ACTIVE', label: 'Active' },
    { value: 'SUSPENDED', label: 'Suspended' },
    { value: 'WAITING', label: 'Waiting for a seat' },
    ...(showFormer ? [{ value: 'REVOKED', label: 'Former members' }] : []),
  ];

  return (
    <div className="space-y-6">
      <TeamPageHeader
        title="Team members"
        description="Everyone who works in your company on Hire Adda, what each of them can do, and their access."
        actions={
          <>
            {viewer?.canInvite && (
              <Button
                onClick={() =>
                  seats && !seats.multiSeat
                    ? upgrade.open({ feature: 'feature.multi_seat' })
                    : setInviteOpen(true)
                }
              >
                <UserPlus className="mr-1.5 h-4 w-4" /> Invite people
              </Button>
            )}
            {viewer?.isOwner && handoverCandidates.length > 0 && (
              <Button variant="outline" onClick={() => setHandover({ open: true, userId: null })}>
                <KeyRound className="mr-1.5 h-4 w-4" /> Hand over the company
              </Button>
            )}
            {viewer && !viewer.isOwner && (
              <Button variant="ghost" onClick={askLeave} isLoading={leave.isPending}>
                <LogOut className="mr-1.5 h-4 w-4" /> Leave team
              </Button>
            )}
          </>
        }
      />
      {upgrade.modal}

      {isLoading && (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {(error as unknown as ApiError).message || 'The team could not be loaded.'}
        </div>
      )}

      {data && seats && (
        <>
          <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
            <SeatMeter seats={seats} />
            <div className="grid grid-cols-3 gap-2 sm:flex">
              <Stat label="Active" value={counts.active} />
              <Stat
                label="Suspended"
                value={counts.suspended}
                tone={counts.suspended ? 'amber' : undefined}
              />
              <Stat
                label="Waiting for a seat"
                value={counts.waiting}
                tone={counts.waiting ? 'red' : undefined}
              />
            </div>
          </div>

          {!seats.multiSeat && (
            <button
              type="button"
              onClick={() => upgrade.open({ feature: 'feature.multi_seat' })}
              className="group flex w-full items-start gap-3 rounded-xl bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600 p-4 text-left shadow-sm transition-all hover:shadow-md"
            >
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-white/20 text-white ring-1 ring-white/30">
                <Crown className="h-5 w-5" />
              </span>
              <span className="flex-1">
                <span className="block font-semibold text-white">
                  Add your team with CV Enterprise
                </span>
                <span className="mt-0.5 block text-sm text-white/90">
                  Team seats let recruiters and hiring managers work in the same jobs, applicants
                  and credits, each with their own access.
                  {counts.active + counts.suspended > 0 &&
                    ' Members wait for a seat until the plan includes them.'}
                </span>
              </span>
              <span className="hidden self-center rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-amber-700 sm:inline-flex">
                Talk to sales
              </span>
            </button>
          )}
          {counts.waiting > 0 && seats.multiSeat && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {counts.waiting} member{counts.waiting === 1 ? ' is' : 's are'} waiting for a seat:
                the plan has {seats.limit} seats and the team has {seats.used} people (suspended
                members keep their seat). Add seats to the plan or remove someone, and they get
                access at once.
              </p>
            </div>
          )}

          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-white p-3 md:flex-row md:items-center">
            <Input
              type="search"
              placeholder="Search by name, email or job title"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
              className="md:flex-1"
            />
            <Select
              options={roleOptions}
              value={roleFilter}
              onChange={setRoleFilter}
              className="md:w-48"
            />
            <Select
              options={statusOptions}
              value={statusFilter}
              onChange={setStatusFilter}
              className="md:w-48"
            />
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <input
                type="checkbox"
                className="accent-primary h-4 w-4"
                checked={showFormer}
                onChange={(e) => {
                  setShowFormer(e.target.checked);
                  if (!e.target.checked && statusFilter === 'REVOKED') setStatusFilter('');
                }}
              />
              Former members
            </label>
          </div>

          <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white">
            {filtered.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={Users}
                  title={members.length <= 1 ? 'Just you so far' : 'Nobody matches'}
                  description={
                    members.length <= 1
                      ? 'Invite the people you hire with: they get their own sign-in and the access you choose.'
                      : 'Try another name, role or status.'
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {filtered.map((m) => (
                  <MemberRow
                    key={m.id}
                    member={m}
                    actions={actionsFor(m)}
                    open={expanded === m.id}
                    onToggle={() => setExpanded((cur) => (cur === m.id ? null : m.id))}
                  />
                ))}
              </ul>
            )}
          </div>

          {viewer?.canInvite && (
            <p className="text-sm text-[var(--text-muted)]">
              Invitations and requests to join are on{' '}
              <Link href={ROUTES.EMPLOYER.TEAM_REQUESTS} className="text-primary hover:underline">
                Requests
              </Link>
              .
            </p>
          )}
        </>
      )}

      <InviteMembersModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        giver={giver}
        seats={seats}
        companyName={data?.company.companyName}
      />
      <EditAccessModal target={editing} onClose={() => setEditing(null)} giver={giver} />
      <TransferOwnershipModal
        isOpen={handover.open}
        onClose={() => setHandover({ open: false, userId: null })}
        companyName={data?.company.companyName ?? team.context?.company.name ?? ''}
        candidates={handoverCandidates}
        preselectedUserId={handover.userId}
      />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'amber' | 'red' }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white px-4 py-3 text-center sm:min-w-[110px]">
      <p
        className={
          tone === 'red'
            ? 'text-xl font-bold text-red-600'
            : tone === 'amber'
              ? 'text-xl font-bold text-amber-600'
              : 'text-xl font-bold text-[var(--text)]'
        }
      >
        {value}
      </p>
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
    </div>
  );
}

function MemberRow({
  member: m,
  actions,
  open,
  onToggle,
}: {
  member: TeamMemberRow;
  actions: DropdownItem[];
  open: boolean;
  onToggle: () => void;
}) {
  const [first, ...rest] = m.name.split(' ');
  return (
    <li className={m.status === 'REVOKED' ? 'bg-[var(--bg-secondary)]/60' : undefined}>
      <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Avatar src={m.avatar} firstName={first} lastName={rest.join(' ')} size="md" />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text)]">
              <span className="truncate">{m.name}</span>
              {m.isYou && <Badge size="sm">You</Badge>}
              <RoleBadge role={m.role} />
              {m.customized && (
                <span className="rounded-full border border-dashed border-[var(--border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                  Adjusted
                </span>
              )}
            </p>
            <p className="truncate text-sm text-[var(--text-muted)]">
              {m.email}
              {m.title ? ` · ${m.title}` : ''}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {m.isOwner
                ? `Owner since ${fmtDate(m.joinedAt)}`
                : m.status === 'REVOKED'
                  ? `Left the team ${fmtDate(m.revokedAt)}`
                  : `Joined ${fmtDate(m.joinedAt)}${m.source ? ` ${SOURCE_LABEL[m.source] ?? ''}` : ''}${m.invitedBy ? ` · added by ${m.invitedBy.name}` : ''}`}
              {m.lastActiveAt &&
                m.status !== 'REVOKED' &&
                ` · active ${formatRelativeDate(m.lastActiveAt)}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 md:justify-end">
          <StatusBadge member={m} />
          <Button
            variant="ghost"
            size="sm"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={open ? 'Hide permissions' : 'Show permissions'}
          >
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
          {actions.length > 0 && (
            <Dropdown
              align="right"
              items={actions}
              trigger={
                <span
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] hover:bg-[var(--bg-secondary)]"
                  aria-label={`Actions for ${m.name}`}
                  role="button"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </span>
              }
            />
          )}
        </div>
      </div>
      {open && (
        <div className="border-t border-[var(--border)] bg-[var(--bg-secondary)]/50 px-4 py-4 md:pl-[4.25rem]">
          {m.status === 'SUSPENDED' && (
            <p className="mb-3 text-sm text-amber-800">
              Suspended {fmtDate(m.suspendedAt)}
              {m.suspendedByPlatform ? " by Hire Adda's support team" : ''}
              {m.suspendReason ? `: ${m.suspendReason}` : ''}
              {m.suspendedByPlatform &&
                ' Only Hire Adda can lift it: write to support@hireadda.in.'}
            </p>
          )}
          {m.status === 'REVOKED' && m.removeReason && (
            <p className="mb-3 text-sm text-[var(--text-secondary)]">Reason: {m.removeReason}</p>
          )}
          {m.keptOffByPlatform && (
            <p className="mb-3 text-sm text-amber-800">
              Hire Adda&apos;s support team removed them and keeps them off the team: you can&apos;t
              invite them again or approve a request from them. Only Hire Adda can lift this: write
              to support@hireadda.in.
            </p>
          )}
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {TEAM_PERMISSION_GROUPS.map((g) => {
              const held = g.permissions.filter((p) => m.permissions.includes(p.key));
              return (
                <div key={g.group}>
                  <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                    {g.group}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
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
}

function StatusBadge({ member: m }: { member: TeamMemberRow }) {
  if (m.status === 'REVOKED' && m.keptOffByPlatform) {
    return (
      <Badge variant="warning" size="sm">
        Removed by Hire Adda
      </Badge>
    );
  }
  if (m.status === 'REVOKED') return <Badge size="sm">Former member</Badge>;
  if (m.status === 'SUSPENDED')
    return (
      <Badge variant="warning" size="sm">
        {m.suspendedByPlatform ? 'Suspended by Hire Adda' : 'Suspended'}
      </Badge>
    );
  if (m.seatCovered === false) {
    return (
      <Badge variant="error" size="sm">
        Waiting for a seat
      </Badge>
    );
  }
  if (!m.accountActive)
    return (
      <Badge variant="error" size="sm">
        Account inactive
      </Badge>
    );
  return (
    <Badge variant="success" size="sm">
      Active
    </Badge>
  );
}
