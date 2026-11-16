'use client';

import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Check,
  Clock,
  Copy,
  Inbox,
  Mail,
  MailX,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import ScrollArrows from '@/components/ui/ScrollArrows';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import TeamPageHeader, { SeatMeter } from '@/components/team/TeamPageHeader';
import { TeamGuard } from '@/components/team/TeamAccessNotice';
import RoleBadge from '@/components/team/RoleBadge';
import InviteMembersModal from '@/components/team/InviteMembersModal';
import EditAccessModal, { type AccessTarget } from '@/components/team/EditAccessModal';
import JoinDecisionModal, { type JoinDecision } from '@/components/team/JoinDecisionModal';
import type { AccessGiver } from '@/components/team/TeamPermissionPicker';
import { useSidewaysScroll } from '@/hooks/use-sideways-scroll';
import { useTeamContext, TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import { useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { teamService } from '@/services/team.service';
import { cn, formatRelativeDate } from '@/lib/utils';
import type {
  IncomingTeamJoinRequest,
  InvitationState,
  JoinRequestStatus,
  TeamInvitation,
} from '@/types/team';
import type { ApiError } from '@/types/api';

type Tab = 'invitations' | 'join-requests' | 'blocked';

const fmt = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

const INVITE_STATE: Record<
  InvitationState,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' | 'info' }
> = {
  PENDING: { label: 'Waiting', variant: 'warning' },
  ACCEPTED: { label: 'Accepted', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
  REVOKED: { label: 'Withdrawn', variant: 'neutral' },
};
const INVITE_FILTERS = ['', ...Object.keys(INVITE_STATE)] as Array<InvitationState | ''>;

const JOIN_STATE: Record<
  JoinRequestStatus,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' }
> = {
  PENDING: { label: 'Waiting for you', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  CANCELLED: { label: 'Withdrawn by them', variant: 'neutral' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
};

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast.success('New invitation link copied', 'The earlier link no longer works.');
  } catch {
    showToast.error('Couldn’t copy the link', text);
  }
}

export default function TeamRequestsPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <TeamGuard permission="team.invite" what="invitations and requests to join">
        <Suspense
          fallback={
            <div className="flex justify-center py-16">
              <Spinner size="lg" />
            </div>
          }
        >
          <RequestsView />
        </Suspense>
      </TeamGuard>
    </DashboardLayout>
  );
}

function RequestsView() {
  const router = useRouter();
  const params = useSearchParams();
  const tabParam = params.get('tab');
  const tab: Tab =
    tabParam === 'join-requests' || tabParam === 'blocked' ? tabParam : 'invitations';
  const team = useTeamContext();
  const upgrade = useUpgradeModal();
  const [inviteOpen, setInviteOpen] = useState(false);
  // The tab row scrolls sideways on narrow screens: wheel and arrows for a mouse
  // (destructured: see useSidewaysScroll)
  const {
    ref: tabRowRef,
    edges: tabEdges,
    scrollPage: scrollTabs,
  } = useSidewaysScroll<HTMLDivElement>();

  const invitations = useQuery({
    queryKey: ['employer', 'team', 'invitations'],
    queryFn: () => teamService.invitations(),
  });
  const joinRequests = useQuery({
    queryKey: ['employer', 'team', 'join-requests'],
    queryFn: () => teamService.joinRequests(),
  });
  const blocks = useQuery({
    queryKey: ['employer', 'team', 'blocks'],
    queryFn: () => teamService.blocks(),
    enabled: tab === 'blocked',
  });

  const giver = {
    isOwner: team.isOwner || !team.context,
    permissions: team.context?.permissions ?? [],
  };
  const seats = invitations.data?.seats ?? team.data?.seats ?? null;
  const waitingJoins = (joinRequests.data ?? []).filter((r) => r.status === 'PENDING').length;
  const waitingInvites = invitations.data?.counts.PENDING ?? 0;

  const setTab = (next: Tab) => {
    router.replace(next === 'invitations' ? '?' : `?tab=${next}`, { scroll: false });
  };

  const tabs: Array<{ key: Tab; label: string; count?: number }> = [
    { key: 'invitations', label: 'Invitations sent', count: waitingInvites },
    { key: 'join-requests', label: 'Requests to join', count: waitingJoins },
    { key: 'blocked', label: 'Blocked' },
  ];

  return (
    <div className="space-y-6">
      <TeamPageHeader
        title="Requests"
        description="Invitations your company sent, and people asking to join it. Every change is kept in the team's activity."
        actions={
          <Button
            onClick={() =>
              seats && !seats.multiSeat
                ? upgrade.open({ feature: 'feature.multi_seat' })
                : setInviteOpen(true)
            }
          >
            <UserPlus className="mr-1.5 h-4 w-4" /> Invite people
          </Button>
        }
      />
      {upgrade.modal}

      {/* Shrinks with the row from sm up, as the row itself did, so the arrows sit on its ends */}
      <div className="relative max-w-full sm:inline-block">
        <div
          ref={tabRowRef}
          role="tablist"
          className="scrollbar-hide flex gap-1 overflow-x-auto rounded-lg bg-[var(--bg-tertiary)] p-1 sm:inline-flex"
        >
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-all sm:flex-none',
                tab === t.key
                  ? 'bg-white text-[var(--text)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]',
              )}
            >
              {t.label}
              {Boolean(t.count) && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
        <ScrollArrows edges={tabEdges} onScroll={scrollTabs} />
      </div>

      {tab === 'invitations' && (
        <InvitationsTab
          loading={invitations.isLoading}
          error={invitations.error as unknown as ApiError | null}
          data={invitations.data}
          giver={giver}
          onInvite={() => setInviteOpen(true)}
        />
      )}
      {tab === 'join-requests' && (
        <JoinRequestsTab
          loading={joinRequests.isLoading}
          error={joinRequests.error as unknown as ApiError | null}
          rows={joinRequests.data ?? []}
          giver={giver}
          multiSeat={seats?.multiSeat ?? true}
          onUpgrade={() => upgrade.open({ feature: 'feature.multi_seat' })}
        />
      )}
      {tab === 'blocked' && <BlockedTab loading={blocks.isLoading} rows={blocks.data ?? []} />}

      <InviteMembersModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        giver={giver}
        seats={seats}
        companyName={team.context?.company.name}
      />
    </div>
  );
}

// ── Invitations ─────────────────────────────────────────────────────────

function InvitationsTab({
  loading,
  error,
  data,
  giver,
  onInvite,
}: {
  loading: boolean;
  error: ApiError | null;
  data: Awaited<ReturnType<typeof teamService.invitations>> | undefined;
  giver: AccessGiver;
  onInvite: () => void;
}) {
  const qc = useQueryClient();
  // Kept in the address (the search after a pause); switching the tab starts
  // the next one clean
  const [status, setStatus] = useUrlParam<InvitationState | ''>('status', '', INVITE_FILTERS);
  const [query, setQuery] = useUrlSearch('q');
  const [editing, setEditing] = useState<AccessTarget | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['employer', 'team'] });
    qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
  };
  const resend = useMutation({
    mutationFn: (id: string) => teamService.resendInvitation(id),
    onSuccess: (res) => {
      refresh();
      showToast.success('Invitation sent again', 'It is open for another 7 days.');
      void copy(res.inviteUrl);
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not sent'),
  });
  const revoke = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      teamService.revokeInvitation(id, reason),
    onSuccess: () => {
      refresh();
      showToast.success('Invitation withdrawn', 'The link no longer works.');
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not withdrawn'),
  });

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) => (!status || i.status === status) && (!q || i.email.toLowerCase().includes(q)),
    );
  }, [data?.items, status, query]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error.message || 'The invitations could not be loaded.'}
      </div>
    );
  }
  const counts = data?.counts;
  const chips: Array<{ key: InvitationState | ''; label: string; n: number }> = [
    { key: '', label: 'All', n: data?.items.length ?? 0 },
    { key: 'PENDING', label: 'Waiting', n: counts?.PENDING ?? 0 },
    { key: 'ACCEPTED', label: 'Accepted', n: counts?.ACCEPTED ?? 0 },
    { key: 'DECLINED', label: 'Declined', n: counts?.DECLINED ?? 0 },
    { key: 'EXPIRED', label: 'Expired', n: counts?.EXPIRED ?? 0 },
    { key: 'REVOKED', label: 'Withdrawn', n: counts?.REVOKED ?? 0 },
  ];

  const actionsFor = (i: TeamInvitation): DropdownItem[] => {
    const out: DropdownItem[] = [];
    if (i.can.resend) {
      out.push({
        label: 'Send again (new link)',
        icon: RotateCcw,
        onClick: () => resend.mutate(i.id),
      });
    }
    if (i.can.edit) {
      out.push({
        label: 'Change role or permissions',
        icon: Pencil,
        onClick: () =>
          setEditing({
            id: i.id,
            kind: 'invitation',
            name: i.email,
            email: i.email,
            role: i.role,
            permissions: i.permissions,
            title: i.title,
          }),
      });
    }
    if (i.can.revoke) {
      out.push({
        label: 'Withdraw',
        icon: MailX,
        destructive: true,
        onClick: async () => {
          const reason = await promptDialog({
            title: `Withdraw the invitation to ${i.email}?`,
            message: "The link stops working and they're told by email.",
            label: 'Reason (kept by your team)',
            multiline: true,
            confirmLabel: 'Withdraw',
          });
          if (reason === null) return;
          revoke.mutate({ id: i.id, reason: reason.trim() || undefined });
        },
      });
    }
    return out;
  };

  return (
    <div className="space-y-4">
      {data?.seats && <SeatMeter seats={data.seats} />}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c.key || 'all'}
              type="button"
              onClick={() => setStatus(c.key)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                status === c.key
                  ? 'border-primary bg-primary text-white'
                  : 'border-[var(--border)] bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              {c.label} {c.n > 0 && <span className="opacity-80">({c.n})</span>}
            </button>
          ))}
        </div>
        <Input
          type="search"
          placeholder="Search by email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
          className="md:w-72"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white">
        {items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={Mail}
              title={data?.items.length ? 'Nothing here' : 'No invitations yet'}
              description={
                data?.items.length
                  ? 'Try another status or address.'
                  : 'Invite the people you hire with. Each invitation is open for 7 days.'
              }
              action={
                !data?.items.length ? (
                  <Button onClick={onInvite}>
                    <UserPlus className="mr-1.5 h-4 w-4" /> Invite people
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {items.map((i) => {
              const state = INVITE_STATE[i.status];
              const actions = actionsFor(i);
              return (
                <li key={i.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--text-muted)]">
                      <Mail className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-[var(--text)]">
                        <span className="truncate">{i.email}</span>
                        <RoleBadge role={i.role} size="xs" />
                        {i.customized && (
                          <span className="rounded-full border border-dashed border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                            Adjusted
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {i.title ? `${i.title} · ` : ''}Invited {fmt(i.invitedAt)}
                        {i.invitedBy ? ` by ${i.invitedBy.name}` : ''}
                        {i.sendCount > 1 ? ` · sent ${i.sendCount} times` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {i.status === 'PENDING' && i.expiresAt && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Open until {fmt(i.expiresAt)}
                          </span>
                        )}
                        {i.status === 'ACCEPTED' &&
                          `Joined ${fmt(i.respondedAt)}${i.member ? ` as ${i.member.name}` : ''}`}
                        {i.status === 'DECLINED' &&
                          `Declined ${fmt(i.respondedAt)}${i.declineReason ? `: “${i.declineReason}”` : ''}`}
                        {i.status === 'EXPIRED' && 'Not answered within 7 days'}
                        {i.status === 'REVOKED' &&
                          `Withdrawn ${fmt(i.revokedAt)}${i.revokedBy ? ` by ${i.revokedBy}` : ''}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 md:justify-end">
                    <Badge variant={state.variant} size="sm">
                      {state.label}
                    </Badge>
                    {actions.length > 0 && (
                      <Dropdown
                        align="right"
                        items={actions}
                        trigger={
                          <span
                            role="button"
                            aria-label={`Actions for ${i.email}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] hover:bg-[var(--bg-secondary)]"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </span>
                        }
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Copy className="h-3 w-3" /> Links are shown once, when an invitation is sent. Sending it
        again makes a new link (and copies it); earlier links stop working.
      </p>
      <EditAccessModal target={editing} onClose={() => setEditing(null)} giver={giver} />
    </div>
  );
}

// ── Requests to join ────────────────────────────────────────────────────

function JoinRequestsTab({
  loading,
  error,
  rows,
  giver,
  multiSeat,
  onUpgrade,
}: {
  loading: boolean;
  error: ApiError | null;
  rows: IncomingTeamJoinRequest[];
  giver: AccessGiver;
  multiSeat: boolean;
  onUpgrade: () => void;
}) {
  const [deciding, setDeciding] = useState<{
    request: IncomingTeamJoinRequest;
    decision: JoinDecision;
  } | null>(null);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error.message || 'The requests could not be loaded.'}
      </div>
    );
  }
  const pending = rows.filter((r) => r.status === 'PENDING');
  const decided = rows.filter((r) => r.status !== 'PENDING');

  return (
    <div className="space-y-6">
      <p className="text-sm text-[var(--text-secondary)]">
        People who said they work at your company and asked to be added, instead of setting up a
        second company profile. Approve only people you know: they work in your jobs, applicants and
        plan with the access you give.
      </p>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-white p-5 sm:p-8">
          <EmptyState
            icon={Inbox}
            title="No requests to join"
            description="When a colleague signs up and finds your company already here, their request appears here."
          />
        </div>
      ) : (
        <>
          {pending.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Waiting for an answer ({pending.length})
              </h2>
              {pending.map((r) => (
                <JoinRequestCard
                  key={r.id}
                  request={r}
                  onDecide={(decision) =>
                    decision === 'APPROVE' && !multiSeat
                      ? onUpgrade()
                      : setDeciding({ request: r, decision })
                  }
                />
              ))}
            </section>
          )}
          {decided.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text)]">Answered</h2>
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-white">
                {decided.map((r) => {
                  const name = personName(r);
                  const state = JOIN_STATE[r.status];
                  return (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]">
                          {name}
                          {r.role && r.status === 'APPROVED' && (
                            <RoleBadge role={r.role} size="xs" />
                          )}
                          {r.blocked && (
                            <Badge variant="error" size="sm">
                              Blocked
                            </Badge>
                          )}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {r.requester.email} · asked {fmt(r.createdAt)}
                          {r.decidedAt ? ` · answered ${fmt(r.decidedAt)}` : ''}
                          {r.decidedByName ? ` by ${r.decidedByName}` : ''}
                          {r.decisionNote ? ` · “${r.decisionNote}”` : ''}
                        </p>
                      </div>
                      <Badge variant={state.variant} size="sm">
                        {state.label}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
      <JoinDecisionModal
        request={deciding?.request ?? null}
        decision={deciding?.decision ?? 'APPROVE'}
        onClose={() => setDeciding(null)}
        giver={giver}
      />
    </div>
  );
}

function personName(r: IncomingTeamJoinRequest) {
  return `${r.requester.firstName ?? ''} ${r.requester.lastName ?? ''}`.trim() || r.requester.email;
}

function JoinRequestCard({
  request: r,
  onDecide,
}: {
  request: IncomingTeamJoinRequest;
  onDecide: (decision: JoinDecision) => void;
}) {
  const name = personName(r);
  const [first, ...rest] = name.split(' ');
  return (
    <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar src={r.requester.avatar} firstName={first} lastName={rest.join(' ')} size="md" />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--text)]">{name}</p>
            <p className="text-sm text-[var(--text-muted)]">{r.requester.email}</p>
            {r.title && (
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Says they&apos;re: {r.title}
              </p>
            )}
            {r.message && (
              <p className="mt-2 rounded-lg bg-[var(--bg-secondary)] p-2 text-sm text-[var(--text-secondary)] italic">
                “{r.message}”
              </p>
            )}
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Asked {formatRelativeDate(r.createdAt)} · account created {fmt(r.requester.createdAt)}{' '}
              · open until {fmt(r.expiresAt)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button size="sm" onClick={() => onDecide('APPROVE')}>
            <Check className="mr-1.5 h-4 w-4" /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDecide('DECLINE')}>
            <X className="mr-1.5 h-4 w-4" /> Decline
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDecide('BLOCK')}>
            <Ban className="mr-1.5 h-4 w-4" /> Block
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Blocked ─────────────────────────────────────────────────────────────

function BlockedTab({
  loading,
  rows,
}: {
  loading: boolean;
  rows: Awaited<ReturnType<typeof teamService.blocks>>;
}) {
  const qc = useQueryClient();
  const [blockEmail, setBlockEmail] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const unblock = useMutation({
    mutationFn: (id: string) => teamService.unblock(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      showToast.success('Block lifted', 'They can ask to join again.');
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not lifted'),
  });
  // Block someone before they ever ask (a former employee, say)
  const block = useMutation({
    mutationFn: () => teamService.block(blockEmail.trim(), blockReason.trim() || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      showToast.success('Blocked', `${blockEmail.trim()} can't ask to join your company.`);
      setBlockEmail('');
      setBlockReason('');
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not blocked'),
  });
  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text-secondary)]">
        People whose requests to join are refused. They aren&apos;t told they&apos;re blocked.
      </p>
      <form
        className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-white p-4 md:flex-row md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (blockEmail.trim()) block.mutate();
        }}
      >
        <Input
          label="Block someone"
          type="email"
          placeholder="name@example.com"
          value={blockEmail}
          onChange={(e) => setBlockEmail(e.target.value)}
          className="md:flex-1"
        />
        <Input
          label="Reason (kept by your team)"
          placeholder="Optional"
          value={blockReason}
          maxLength={500}
          onChange={(e) => setBlockReason(e.target.value)}
          className="md:flex-1"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!blockEmail.trim()}
          isLoading={block.isPending}
        >
          <Ban className="mr-1.5 h-4 w-4" /> Block
        </Button>
      </form>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-white p-5 sm:p-8">
          <EmptyState
            icon={Ban}
            title="Nobody is blocked"
            description="Blocked requesters show here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-white">
          {rows.map((b) => {
            const others = b.name ? b.emails : b.emails.filter((e) => e !== b.email);
            return (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]">
                    {b.name ?? b.email}
                    {b.byPlatform && (
                      <Badge variant="warning" size="sm">
                        Blocked by Hire Adda
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {others.length ? `${others.join(', ')} · ` : ''}
                    {b.byPlatform ? 'removed from the team' : 'blocked'} {fmt(b.createdAt)}
                    {b.createdBy ? ` by ${b.createdBy}` : ''}
                    {b.reason ? ` · “${b.reason}”` : ''}
                  </p>
                  {b.byPlatform && (
                    <p className="mt-1 text-xs text-amber-800">
                      They&apos;re kept off your team: you can&apos;t invite them or approve a
                      request from them. Only Hire Adda can lift this: write to support@hireadda.in.
                    </p>
                  )}
                </div>
                {!b.byPlatform && (
                  <Button
                    size="sm"
                    variant="outline"
                    isLoading={unblock.isPending && unblock.variables === b.id}
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: `Lift the block on ${b.email}?`,
                        message: 'They can ask to join your company again.',
                        confirmLabel: 'Lift the block',
                      });
                      if (ok) unblock.mutate(b.id);
                    }}
                  >
                    <Undo2 className="mr-1.5 h-4 w-4" /> Lift block
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
