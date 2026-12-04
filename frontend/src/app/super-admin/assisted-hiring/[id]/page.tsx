'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Pencil,
  Phone,
  Play,
  Plus,
  Send,
  StickyNote,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Tag from '@/components/ui/Tag';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, type ConfirmOptions } from '@/components/ui/dialog-service';
import {
  CountTabs,
  ErrorBox,
  KV,
  Loading,
  Notice,
  Section,
  XjPage,
  errMsg,
  jobHref,
  textareaCls,
} from '@/components/super-admin/external-jobs/ui';
import EventFeed from '@/components/assisted-hiring/EventFeed';
import {
  AssistedStatusBadge,
  FeedbackBadge,
  ProgressSteps,
  StarRating,
  fmtDate,
  fmtDateTime,
  hoursText,
} from '@/components/assisted-hiring/shared';
import {
  AssignModal,
  BriefModal,
  ContactModal,
  CallOutcomeModal,
  CancelModal,
  CompleteModal,
  ExtendModal,
  LinkJobModal,
  ScheduleCallModal,
} from '@/components/assisted-hiring/staff/ActionModals';
import {
  AddProfileModal,
  EditProfileModal,
} from '@/components/assisted-hiring/staff/ProfileModals';
import DeliverModal from '@/components/assisted-hiring/staff/DeliverModal';
import { RolesSection } from '@/components/assisted-hiring/staff/RolesSection';
import {
  HIRING_TIMELINE_LABEL,
  SCREENING_STEPS,
  SCREENING_STEP_LABEL,
} from '@/constants/assisted-hiring-roles';
import {
  assistedHiringService,
  openBlob,
  type AssistedStaffProfile,
  type AssistedStaffRequest,
} from '@/services/assisted-hiring.service';
import { SA_QUEUE_KEY, SA_STATS_KEY, saRequestKey } from '@/hooks/use-assisted-hiring';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { useUrlParam } from '@/hooks/use-url-state';
import { cn, formatCurrency } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';

/**
 * One Assisted Hiring request, worked end to end: the company, its roles
 * (27 Nov 2026: one or more, each with its vacancies, level, the candidates
 * promised and its brief), what else the company said on its quote (30 Nov
 * 2026), the call, the shortlist by role and its deliveries, the
 * conversation and internal notes, the validity, the job post and the order.
 * Buttons and links show by permission and state; the API checks both again.
 */

type ModalKind =
  | 'assign'
  | 'brief'
  | 'contact'
  | 'schedule'
  | 'outcome'
  | 'complete'
  | 'cancel'
  | 'extend'
  | 'job'
  | 'add'
  | 'deliver';

type FeedFilter = 'all' | 'messages' | 'notes' | 'history';
const FEED_FILTERS: readonly FeedFilter[] = ['all', 'messages', 'notes', 'history'];

export default function AssistedHiringWorkspacePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const qc = useQueryClient();
  const { can } = usePermissions();
  const key = saRequestKey(id);
  const {
    data: req,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => assistedHiringService.superAdmin.detail(id),
    enabled: Boolean(id),
    refetchInterval: 60_000,
  });
  const [modal, setModal] = useState<ModalKind | null>(null);
  const [editing, setEditing] = useState<AssistedStaffProfile | null>(null);
  // The role "Add" was opened for (27 Nov 2026)
  const [addFor, setAddFor] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);

  const refreshLists = () => {
    void qc.invalidateQueries({ queryKey: SA_QUEUE_KEY });
    void qc.invalidateQueries({ queryKey: SA_STATS_KEY });
  };
  /** Show the request the server sent back. */
  const apply = (next: AssistedStaffRequest) => {
    qc.setQueryData(key, next);
    refreshLists();
  };
  /** Fetch it again (after a change that doesn't return it). */
  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    refreshLists();
  };

  const act = async (
    name: string,
    fn: () => Promise<AssistedStaffRequest | void>,
    success: string,
    confirm?: ConfirmOptions,
  ) => {
    if (confirm && !(await confirmDialog(confirm))) return;
    setBusy(name);
    try {
      const next = await fn();
      if (next) apply(next);
      else reload();
      showToast.success(success);
    } catch (e) {
      showToast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const downloadCv = async (p: AssistedStaffProfile) => {
    // A CV held elsewhere: there is no file to stream
    if (p.cvSource === 'LINK' && p.resumeUrl) {
      window.open(p.resumeUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setBusy(`cv:${p.id}`);
    try {
      const blob = await assistedHiringService.superAdmin.downloadCv(p.id);
      openBlob(blob, p.resumeFileName ?? `${p.candidateName} CV.pdf`);
    } catch (e) {
      showToast.error(errMsg(e, 'The CV could not be opened'));
    } finally {
      setBusy(null);
    }
  };

  if (isLoading || error || !req) {
    return (
      <XjPage
        title="Assisted Hiring request"
        permission={PERM.ASSISTED_HIRING_VIEW}
        back={{ href: ROUTES.SUPER_ADMIN.ASSISTED_HIRING, label: 'Assisted Hiring' }}
      >
        {isLoading ? <Loading /> : <ErrorBox error={error} onRetry={() => refetch()} />}
      </XjPage>
    );
  }

  const s = req.state;
  const P = {
    claim: can(PERM.ASSISTED_HIRING_CLAIM),
    assign: can(PERM.ASSISTED_HIRING_ASSIGN),
    edit: can(PERM.ASSISTED_HIRING_EDIT),
    call: can(PERM.ASSISTED_HIRING_SCHEDULE_CALL),
    start: can(PERM.ASSISTED_HIRING_START),
    deliver: can(PERM.ASSISTED_HIRING_DELIVER),
    complete: can(PERM.ASSISTED_HIRING_COMPLETE),
    cancel: can(PERM.ASSISTED_HIRING_CANCEL),
    extend: can(PERM.ASSISTED_HIRING_EXTEND),
    add: can(PERM.ASSISTED_HIRING_PROFILES_ADD),
    editProfile: can(PERM.ASSISTED_HIRING_PROFILES_EDIT),
    remove: can(PERM.ASSISTED_HIRING_PROFILES_REMOVE),
    notes: can(PERM.ASSISTED_HIRING_NOTES),
    messages: can(PERM.ASSISTED_HIRING_MESSAGES),
    job: can(PERM.ASSISTED_HIRING_JOB_POST),
    library: can(PERM.RESUME_WATERMARK_OFF_PLATFORM_VIEW),
    postJobs: can(PERM.JOBS_AUTHOR_CREATE),
    teams: can(PERM.TEAMS_VIEW),
    orders: can(PERM.BILLING_ORDERS_VIEW),
    quotes: can(PERM.BILLING_QUOTES_VIEW),
    refunds: can(PERM.BILLING_REFUNDS_VIEW),
  };
  const live = req.status !== 'COMPLETED' && req.status !== 'CANCELLED';
  const modalProps = { req, onClose: () => setModal(null), onDone: apply };

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-lg text-[var(--text-secondary)]">
            {req.reference ?? req.id.slice(0, 8)}
          </span>
          <span>{req.brief.roleTitle || 'Role not given yet'}</span>
          <AssistedStatusBadge status={req.status} />
        </span>
      }
      description={
        <>
          {req.company?.name ?? 'No company'} · opened {fmtDateTime(req.createdAt)}
          {req.source === 'MANUAL' && ' · opened by hand'}
        </>
      }
      permission={PERM.ASSISTED_HIRING_VIEW}
      back={{ href: ROUTES.SUPER_ADMIN.ASSISTED_HIRING, label: 'Assisted Hiring' }}
      actions={
        <>
          {s.canClaim && P.claim && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<UserCheck className="h-4 w-4" />}
              isLoading={busy === 'claim'}
              onClick={() =>
                act('claim', () => assistedHiringService.superAdmin.claim(req.id), 'It is yours')
              }
            >
              Take it
            </Button>
          )}
          {s.canSchedule && P.call && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Phone className="h-4 w-4" />}
              onClick={() => setModal('schedule')}
            >
              {req.call && !req.call.outcome ? 'Move call' : 'Book call'}
            </Button>
          )}
          {s.canStart && P.start && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Play className="h-4 w-4" />}
              isLoading={busy === 'start'}
              onClick={() =>
                act(
                  'start',
                  () => assistedHiringService.superAdmin.start(req.id),
                  'Sourcing started',
                  {
                    title: 'Start sourcing?',
                    message:
                      req.call?.outcome === 'HELD'
                        ? 'The company is told you are finding candidates.'
                        : 'The call has not been held. The company is told you are finding candidates.',
                    confirmLabel: 'Start sourcing',
                  },
                )
              }
            >
              Start sourcing
            </Button>
          )}
          {s.canDeliver && P.deliver && (
            <Button
              size="sm"
              leftIcon={<Send className="h-4 w-4" />}
              onClick={() => setModal('deliver')}
            >
              Deliver
            </Button>
          )}
          {s.canComplete && P.complete && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => setModal('complete')}
            >
              Mark completed
            </Button>
          )}
        </>
      }
    >
      <SlaNotices req={req} />

      <Section>
        <ProgressSteps
          audience="staff"
          input={{
            status: req.status,
            createdAt: req.createdAt,
            briefAt: req.brief.submittedAt,
            call: req.call,
            sourcingStartedAt: req.sourcingStartedAt,
            deliveredAt: req.deliveredAt,
            completedAt: req.completedAt,
            cancelledAt: req.cancelledAt,
            cancelReason: req.cancelReason,
          }}
        />
      </Section>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <RolesSection
            req={req}
            canEdit={P.edit && s.canEditRoles}
            canAdd={P.add && s.canAddProfiles}
            onAddFor={(roleId) => {
              setAddFor(roleId);
              setModal('add');
            }}
            onDone={apply}
          />
          <QuoteSaidSection req={req} />
          <ShortlistSection
            req={req}
            P={P}
            busy={busy}
            onAdd={(roleId) => {
              setAddFor(roleId);
              setModal('add');
            }}
            onDeliver={() => setModal('deliver')}
            onEdit={setEditing}
            onDownload={downloadCv}
            onMove={(ids) =>
              act(
                'reorder',
                () => assistedHiringService.superAdmin.reorder(req.id, ids),
                'Order saved',
              )
            }
            onRemove={(p) =>
              act(
                `remove:${p.id}`,
                () => assistedHiringService.superAdmin.removeProfile(p.id),
                `${p.candidateName} removed`,
                {
                  title: 'Remove from the shortlist?',
                  message: `${p.candidateName} comes off the shortlist${p.cvSource === 'UPLOAD' ? ' and the uploaded CV is deleted' : ''}. The company never saw this profile.`,
                  confirmLabel: 'Remove',
                  variant: 'danger',
                },
              )
            }
          />
          <BriefSection
            req={req}
            canEdit={P.edit && s.canEditBrief}
            onEdit={() => setModal(req.roles.length > 0 ? 'contact' : 'brief')}
          />
          <ActivitySection
            req={req}
            canMessage={P.messages && s.canMessage}
            canNote={P.notes}
            onDone={apply}
          />
        </div>

        <div className="space-y-5">
          <CompanySection req={req} canTeams={P.teams} />
          <Section
            title="Specialist"
            actions={
              <>
                {s.canClaim && P.claim && (
                  <Button
                    size="sm"
                    variant="outline"
                    isLoading={busy === 'claim'}
                    onClick={() =>
                      act(
                        'claim',
                        () => assistedHiringService.superAdmin.claim(req.id),
                        'It is yours',
                      )
                    }
                  >
                    Take it
                  </Button>
                )}
                {live && P.assign && (
                  <Button size="sm" variant="ghost" onClick={() => setModal('assign')}>
                    {req.assignee ? 'Change' : 'Assign'}
                  </Button>
                )}
              </>
            }
          >
            {req.assignee ? (
              <div className="text-sm">
                <p className="font-medium text-[var(--text)]">{req.assignee.name}</p>
                <p className="text-[var(--text-secondary)]">{req.assignee.email}</p>
                {req.claimedAt && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Since {fmtDateTime(req.claimedAt)}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-amber-700">Nobody has taken this request yet.</p>
            )}
          </Section>
          <CallSection
            req={req}
            canBook={P.call && s.canSchedule}
            canOutcome={P.call && s.canRecordOutcome}
            onBook={() => setModal('schedule')}
            onOutcome={() => setModal('outcome')}
          />
          <ValiditySection
            req={req}
            canExtend={P.extend && s.canExtend}
            canCancel={P.cancel && s.canCancel}
            onExtend={() => setModal('extend')}
            onCancel={() => setModal('cancel')}
          />
          <JobSection
            req={req}
            canLink={P.job}
            canPost={P.job && P.postJobs && Boolean(req.company)}
            onLink={() => setModal('job')}
          />
          <OrderSection
            req={req}
            canOrders={P.orders}
            canQuotes={P.quotes}
            canRefunds={P.refunds}
          />
          {(req.rating || req.hireConfirmedAt) && (
            <Section title="Outcome">
              {req.hireConfirmedAt && (
                <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                  <BadgeCheck className="h-4 w-4" /> Hire confirmed {fmtDate(req.hireConfirmedAt)}
                </p>
              )}
              {req.rating && (
                <div className={cn(req.hireConfirmedAt && 'mt-3')}>
                  <StarRating value={req.rating.value} size="sm" />
                  <span className="ml-2 text-xs text-[var(--text-muted)]">
                    {fmtDate(req.rating.at)}
                  </span>
                  {req.rating.feedback && (
                    <p className="mt-1 text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
                      {req.rating.feedback}
                    </p>
                  )}
                </div>
              )}
            </Section>
          )}
        </div>
      </div>

      {modal === 'assign' && <AssignModal {...modalProps} />}
      {modal === 'brief' && <BriefModal {...modalProps} />}
      {modal === 'contact' && <ContactModal {...modalProps} />}
      {modal === 'schedule' && <ScheduleCallModal {...modalProps} />}
      {modal === 'outcome' && <CallOutcomeModal {...modalProps} />}
      {modal === 'complete' && <CompleteModal {...modalProps} />}
      {modal === 'cancel' && <CancelModal {...modalProps} />}
      {modal === 'extend' && <ExtendModal {...modalProps} />}
      {modal === 'job' && <LinkJobModal {...modalProps} canPostJobs={P.postJobs} />}
      {modal === 'deliver' && <DeliverModal {...modalProps} />}
      {modal === 'add' && (
        <AddProfileModal
          req={req}
          roleId={addFor}
          onClose={() => {
            setModal(null);
            setAddFor(undefined);
          }}
          onAdded={reload}
          canLibrary={P.library}
        />
      )}
      {editing && (
        <EditProfileModal
          profile={editing}
          roles={req.roles}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}
    </XjPage>
  );
}

// ── Service levels ────────────────────────────────────────────────────

function SlaNotices({ req }: { req: AssistedStaffRequest }) {
  const out: Array<{ tone: 'error' | 'warning' | 'info' | 'success'; text: string }> = [];
  const left = req.sla.hoursLeft;
  if (req.sla.overdue && left !== null) {
    out.push({
      tone: 'error',
      text:
        req.deliveryCount > 0
          ? `The validity ended ${hoursText(left)} ago before the extra profiles the company asked for were delivered. Deliver them, extend the validity with a reason the company will see, or mark it completed.`
          : `The validity ended ${hoursText(left)} ago and nothing has been delivered. Deliver, or extend the validity with a reason the company will see.`,
    });
  } else if (req.sla.dueSoon && left !== null) {
    out.push({ tone: 'warning', text: `The validity ends in ${hoursText(left)}.` });
  }
  if (req.sla.unclaimedTooLong) {
    out.push({ tone: 'warning', text: 'Nobody has taken this request within the target time.' });
  }
  if (req.sla.callNotBooked) {
    out.push({ tone: 'warning', text: 'The requirement call is not booked yet.' });
  }
  if (req.moreRequestedAt && req.status === 'IN_PROGRESS') {
    out.push({
      tone: 'info',
      text: `The company asked for more profiles on ${fmtDate(req.moreRequestedAt)}${req.moreRequestNote ? `: “${req.moreRequestNote}”` : '.'}`,
    });
  }
  if (out.length === 0) return null;
  return (
    <div className="space-y-2">
      {out.map((n) => (
        <Notice key={n.text} tone={n.tone}>
          {n.text}
        </Notice>
      ))}
    </div>
  );
}

// ── What the quote said ───────────────────────────────────────────────

/**
 * What the company told us on its quote besides the roles, whose briefs
 * started from it (30 Nov 2026): when it needs people, who asked, what the
 * company is and its note. Specialists can't open the quote itself.
 */
function QuoteSaidSection({ req }: { req: AssistedStaffRequest }) {
  const said = req.fromQuote;
  if (!said) return null;
  const { contact, company } = said;
  const items: Array<[string, React.ReactNode]> = [
    ['Needs people', said.hiringTimeline ? HIRING_TIMELINE_LABEL[said.hiringTimeline] : null],
    ['Asked by', [contact.name, contact.designation].filter(Boolean).join(', ')],
    [
      'Email',
      <a key="email" href={`mailto:${contact.email}`} className="text-primary hover:underline">
        {contact.email}
      </a>,
    ],
    [
      'Phone',
      <a key="phone" href={`tel:${contact.phone}`} className="text-primary hover:underline">
        {contact.phone}
      </a>,
    ],
    ['Company size', company.size ? `${company.size} employees` : null],
    ['Industry', company.industry],
    ['City', company.city],
    ['Website', company.website],
  ];
  return (
    <Section
      title="What they told us on the quote"
      description={`Sent ${fmtDateTime(said.sentAt)}, besides the roles above`}
    >
      <KV cols={3} items={items.filter(([, value]) => Boolean(value))} />
      {said.note && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-xs text-[var(--text-secondary)]">Anything else they told us</p>
          <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-[var(--text)]">
            {said.note}
          </p>
        </div>
      )}
    </Section>
  );
}

// ── The shortlist ─────────────────────────────────────────────────────

interface Perms {
  add: boolean;
  deliver: boolean;
  editProfile: boolean;
  remove: boolean;
}

function ShortlistSection({
  req,
  P,
  busy,
  onAdd,
  onDeliver,
  onEdit,
  onDownload,
  onMove,
  onRemove,
}: {
  req: AssistedStaffRequest;
  P: Perms;
  busy: string | null;
  /** Add for a role (none: the modal picks one with room) */
  onAdd: (roleId?: string) => void;
  onDeliver: () => void;
  onEdit: (p: AssistedStaffProfile) => void;
  onDownload: (p: AssistedStaffProfile) => void;
  onMove: (ids: string[]) => void;
  onRemove: (p: AssistedStaffProfile) => void;
}) {
  const live = req.status !== 'COMPLETED' && req.status !== 'CANCELLED';
  // By role (27 Nov 2026), each with its not-sent list and its batches
  const several = req.roles.length > 1;
  const firstRole = req.roles[0]?.id ?? null;
  const groups = several
    ? req.roles.map((role) => ({
        role,
        profiles: req.profiles.filter((p) => (p.roleId ?? firstRole) === role.id),
      }))
    : [{ role: req.roles[0] ?? null, profiles: req.profiles }];

  return (
    <Section
      title={`Shortlist (${req.counts.total} of ${req.limits.maxProfiles})`}
      description={`${req.counts.delivered} delivered · ${req.counts.undelivered} not sent yet`}
      actions={
        <>
          {P.add && req.state.canAddProfiles && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => onAdd()}
            >
              Add
            </Button>
          )}
          {P.deliver && req.state.canDeliver && (
            <Button size="sm" leftIcon={<Send className="h-4 w-4" />} onClick={onDeliver}>
              Deliver
            </Button>
          )}
        </>
      }
    >
      {req.profiles.length === 0 && (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">
          Nothing shortlisted yet.
          {req.status === 'PENDING' || req.status === 'CALL_SCHEDULED'
            ? ' Start sourcing once the brief is clear.'
            : ''}
        </p>
      )}

      {groups.map(({ role, profiles }) => {
        if (profiles.length === 0) return null;
        const pending = profiles.filter((p) => !p.deliveredAt);
        const delivered = profiles.filter((p) => p.deliveredAt);
        const batches = new Map<number, AssistedStaffProfile[]>();
        for (const p of delivered) {
          const b = p.deliveryBatch ?? 1;
          batches.set(b, [...(batches.get(b) ?? []), p]);
        }
        const move = (i: number, dir: -1 | 1) => {
          const ids = pending.map((p) => p.id);
          const j = i + dir;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          onMove(ids);
        };
        return (
          <div key={role?.id ?? 'all'} className={cn(several && 'mb-6 last:mb-0')}>
            {several && role && (
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1.5">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {role.title || 'Not named yet'}{' '}
                  <span className="font-normal text-[var(--text-muted)]">
                    · {role.progress.delivered} of {role.profilesCommitted} delivered ·{' '}
                    {role.progress.waiting} waiting
                  </span>
                </h3>
                {P.add &&
                  live &&
                  role.progress.delivered + role.progress.waiting < role.progress.cap && (
                    <button
                      type="button"
                      className="text-primary text-xs font-medium hover:underline"
                      onClick={() => onAdd(role.id)}
                    >
                      Add for this role
                    </button>
                  )}
              </div>
            )}
            {pending.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                  Not sent yet
                </h3>
                <ol className="space-y-2">
                  {pending.map((p, i) => (
                    <li
                      key={p.id}
                      className={cn(
                        'rounded-lg border p-3',
                        p.blocksCompany || p.hiddenFromEmployers
                          ? 'border-red-200 bg-red-50'
                          : 'border-[var(--border)]',
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <ProfileSummary p={p} index={i + 1} />
                        <div className="flex shrink-0 items-center gap-1">
                          {P.editProfile && live && pending.length > 1 && (
                            <>
                              <IconButton
                                label="Move up"
                                disabled={i === 0 || busy !== null}
                                onClick={() => move(i, -1)}
                              >
                                <ArrowUp className="h-4 w-4" />
                              </IconButton>
                              <IconButton
                                label="Move down"
                                disabled={i === pending.length - 1 || busy !== null}
                                onClick={() => move(i, 1)}
                              >
                                <ArrowDown className="h-4 w-4" />
                              </IconButton>
                            </>
                          )}
                          {p.cvSource && (
                            <IconButton
                              label="Open the CV"
                              disabled={busy === `cv:${p.id}`}
                              onClick={() => onDownload(p)}
                            >
                              <Download className="h-4 w-4" />
                            </IconButton>
                          )}
                          {P.editProfile && live && (
                            <IconButton label="Edit" onClick={() => onEdit(p)}>
                              <Pencil className="h-4 w-4" />
                            </IconButton>
                          )}
                          {P.remove && live && (
                            <IconButton
                              label="Remove"
                              danger
                              disabled={busy !== null}
                              onClick={() => onRemove(p)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </IconButton>
                          )}
                        </div>
                      </div>
                      {p.blocksCompany && (
                        <p className="mt-2 text-xs font-medium text-red-700">
                          Asked not to be shown to this company. Remove them; they can&apos;t be
                          delivered.
                        </p>
                      )}
                      {p.hiddenFromEmployers && !p.blocksCompany && (
                        <p className="mt-2 text-xs font-medium text-red-700">
                          Hid their profile from employers since (private, or resume search off).
                          Remove them; they can&apos;t be delivered.
                        </p>
                      )}
                      {p.missing.length > 0 && !p.blocksCompany && !p.hiddenFromEmployers && (
                        <p className="mt-2 text-xs font-medium text-amber-700">
                          Needs before delivery: {p.missing.join(', ')}.
                        </p>
                      )}
                      {!p.notes && !p.blocksCompany && !p.hiddenFromEmployers && (
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          No note on why they fit yet.
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {[...batches.entries()]
              .sort((a, b) => a[0] - b[0])
              .map(([batch, list]) => (
                <div key={batch} className={cn((pending.length > 0 || batch > 1) && 'mt-5')}>
                  <h3 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                    Batch {batch} · delivered {fmtDate(list[0]?.deliveredAt)}
                  </h3>
                  <ol className="space-y-2">
                    {list.map((p) => (
                      <li key={p.id} className="rounded-lg border border-[var(--border)] p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <ProfileSummary p={p} />
                          <div className="flex shrink-0 items-center gap-2">
                            <FeedbackBadge status={p.employerStatus} />
                            {p.cvSource && (
                              <IconButton
                                label="Open the CV"
                                disabled={busy === `cv:${p.id}`}
                                onClick={() => onDownload(p)}
                              >
                                <Download className="h-4 w-4" />
                              </IconButton>
                            )}
                          </div>
                        </div>
                        {p.employerNote && (
                          <p className="mt-2 rounded bg-[var(--bg-secondary)] px-2 py-1 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
                            Company&apos;s note: {p.employerNote}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
          </div>
        );
      })}
    </Section>
  );
}

function ProfileSummary({ p, index }: { p: AssistedStaffProfile; index?: number }) {
  const facts = [
    p.candidateExperience,
    p.candidateLocation,
    p.currentCompany,
    p.qualification,
    p.currentCtc && `Earns ${p.currentCtc}`,
    p.expectedCtc && `Expects ${p.expectedCtc}`,
    p.noticePeriod && `Notice: ${p.noticePeriod}`,
  ].filter(Boolean);
  const source = p.candidateUserId
    ? 'Hire Adda'
    : p.offPlatformCandidateId
      ? 'CV library'
      : 'By hand';
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium text-[var(--text)]">
        {index !== undefined && <span className="mr-1.5 text-[var(--text-muted)]">{index}.</span>}
        {p.candidateUserId ? (
          <Link
            href={ROUTES.SUPER_ADMIN.USER_DETAIL(p.candidateUserId)}
            className="hover:underline"
          >
            {p.candidateName}
          </Link>
        ) : (
          p.candidateName
        )}
        {p.candidateHeadline && (
          <span className="font-normal text-[var(--text-secondary)]"> · {p.candidateHeadline}</span>
        )}
      </p>
      <p className="text-xs text-[var(--text-muted)]">
        {source}
        {facts.length > 0 && ` · ${facts.join(' · ')}`}
        {' · '}
        {p.cvSource ? (
          p.cvSource === 'UPLOAD' ? (
            (p.resumeFileName ?? 'CV uploaded')
          ) : (
            'CV ready'
          )
        ) : (
          <span className="text-amber-700">no CV</span>
        )}
      </p>
      {(p.candidateEmail || p.candidatePhone) && (
        <p className="text-xs text-[var(--text-muted)]">
          {[p.candidateEmail, p.candidatePhone].filter(Boolean).join(' · ')}
        </p>
      )}
      {p.candidateSkills.length > 0 && (
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          {p.candidateSkills.join(', ')}
        </p>
      )}
      {p.screeningSteps.length > 0 && (
        <p className="mt-0.5 text-xs text-emerald-700">
          Screened:{' '}
          {SCREENING_STEPS.filter((s) => p.screeningSteps.includes(s))
            .map((s) => SCREENING_STEP_LABEL[s].toLowerCase())
            .join(', ')}
        </p>
      )}
      {p.notes && (
        <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
          <span className="font-medium">Why they fit:</span> {p.notes}
        </p>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip content={label} inline>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={cn(
          'rounded p-1.5 text-[var(--text-muted)] transition-colors disabled:opacity-40',
          danger
            ? 'hover:bg-red-50 hover:text-red-600'
            : 'hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

// ── The brief ─────────────────────────────────────────────────────────

function BriefSection({
  req,
  canEdit,
  onEdit,
}: {
  req: AssistedStaffRequest;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const b = req.brief;
  // Requests have roles (27 Nov 2026): each holds its own brief above; the
  // request keeps how to reach the company
  if (req.roles.length > 0) {
    return (
      <Section
        title="Contact for the call"
        actions={
          canEdit && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Pencil className="h-4 w-4" />}
              onClick={onEdit}
            >
              Edit
            </Button>
          )
        }
      >
        <KV
          cols={3}
          items={[
            ['Contact email', b.contactEmail],
            ['Contact phone', b.contactPhone],
            ['Budget', b.budgetRange],
          ]}
        />
        {!b.submittedAt && (
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            The briefs are in once every role&apos;s is.
          </p>
        )}
      </Section>
    );
  }
  return (
    <Section
      title="Brief"
      description={
        b.submittedAt ? `Sent ${fmtDateTime(b.submittedAt)}` : 'Not sent by the company yet'
      }
      actions={
        canEdit && (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Pencil className="h-4 w-4" />}
            onClick={onEdit}
          >
            Edit
          </Button>
        )
      }
    >
      {!b.submittedAt && (
        <div className="mb-3">
          <Notice tone="info">
            The company hasn&apos;t filled in the brief. They get a reminder; you can also fill it
            in from the call.
          </Notice>
        </div>
      )}
      <KV
        cols={3}
        items={[
          ['Role', b.roleTitle || '—'],
          ['Location', b.preferredLocation],
          ['Budget', b.budgetRange],
          ['Notice period', b.noticePeriod],
          ['Contact email', b.contactEmail],
          ['Contact phone', b.contactPhone],
        ]}
      />
      <div className="mt-3">
        <p className="text-xs text-[var(--text-secondary)]">Skills</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {b.preferredSkills.length ? (
            b.preferredSkills.map((sk) => <Tag key={sk} label={sk} size="sm" />)
          ) : (
            <span className="text-sm text-[var(--text-muted)]">—</span>
          )}
        </div>
      </div>
      <div className="mt-3">
        <p className="text-xs text-[var(--text-secondary)]">What to look for</p>
        <p className="mt-1 text-sm whitespace-pre-wrap text-[var(--text)]">
          {b.requirementText || '—'}
        </p>
      </div>
    </Section>
  );
}

// ── Activity ──────────────────────────────────────────────────────────

function ActivitySection({
  req,
  canMessage,
  canNote,
  onDone,
}: {
  req: AssistedStaffRequest;
  canMessage: boolean;
  canNote: boolean;
  onDone: (next: AssistedStaffRequest) => void;
}) {
  const [filter, setFilter] = useUrlParam<FeedFilter>('feed', 'all', FEED_FILTERS);
  const [mode, setMode] = useState<'message' | 'note'>(canMessage ? 'message' : 'note');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const effectiveMode = mode === 'message' && !canMessage ? 'note' : mode;

  const events = req.events.filter((e) =>
    filter === 'messages'
      ? e.action === 'MESSAGE'
      : filter === 'notes'
        ? e.action === 'NOTE'
        : filter === 'history'
          ? e.action !== 'MESSAGE' && e.action !== 'NOTE'
          : true,
  );

  const send = async () => {
    const text = body.trim();
    if (!text) return;
    setSending(true);
    try {
      const next =
        effectiveMode === 'message'
          ? await assistedHiringService.superAdmin.sendMessage(req.id, text)
          : await assistedHiringService.superAdmin.addNote(req.id, text);
      onDone(next);
      setBody('');
      showToast.success(effectiveMode === 'message' ? 'Message sent' : 'Note added');
    } catch (e) {
      showToast.error(errMsg(e, 'Not sent'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Section
      title="Activity"
      description="Messages with the company, internal notes and everything that happened."
    >
      <CountTabs
        value={filter}
        onChange={setFilter}
        tabs={[
          { key: 'all', label: 'All', count: req.events.length },
          {
            key: 'messages',
            label: 'Messages',
            count: req.events.filter((e) => e.action === 'MESSAGE').length,
          },
          {
            key: 'notes',
            label: 'Notes',
            count: req.events.filter((e) => e.action === 'NOTE').length,
          },
          { key: 'history', label: 'History' },
        ]}
      />
      {req.legacyNotes && filter !== 'messages' && filter !== 'history' && (
        <div className="mt-3">
          <Notice tone="warning">
            <span className="font-medium">Notes from before the history was kept:</span>{' '}
            <span className="whitespace-pre-wrap">{req.legacyNotes}</span>
          </Notice>
        </div>
      )}
      <div className="mt-4">
        <EventFeed events={events} audience="staff" emptyText="Nothing here yet." />
      </div>

      {(canMessage || canNote) && (
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          <div className="mb-2 flex flex-wrap gap-1">
            {canMessage && (
              <ModeButton active={effectiveMode === 'message'} onClick={() => setMode('message')}>
                <Send className="h-3.5 w-3.5" /> Message to the company
              </ModeButton>
            )}
            {canNote && (
              <ModeButton active={effectiveMode === 'note'} onClick={() => setMode('note')}>
                <StickyNote className="h-3.5 w-3.5" /> Internal note
              </ModeButton>
            )}
          </div>
          <textarea
            className={cn(textareaCls, effectiveMode === 'note' && 'border-amber-300 bg-amber-50')}
            rows={3}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              effectiveMode === 'message'
                ? 'The company sees this on its request page and gets an email (replies come to you).'
                : 'Only the team sees this.'
            }
          />
          <div className="mt-2 flex justify-end">
            <Button size="sm" onClick={send} isLoading={sending} disabled={!body.trim()}>
              {effectiveMode === 'message' ? 'Send message' : 'Add note'}
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium',
        active
          ? 'bg-[var(--bg-tertiary)] text-[var(--text)]'
          : 'text-[var(--text-secondary)] hover:text-[var(--text)]',
      )}
    >
      {children}
    </button>
  );
}

// ── Side panels ───────────────────────────────────────────────────────

function CompanySection({ req, canTeams }: { req: AssistedStaffRequest; canTeams: boolean }) {
  const c = req.company;
  const e = req.employer;
  const sameAsOwner = c?.owner?.id === e.id;
  return (
    <Section title="Company">
      {c ? (
        <div className="text-sm">
          <p className="font-medium text-[var(--text)]">
            {canTeams ? (
              <Link href={`/super-admin/teams/${c.id}`} className="hover:underline">
                {c.name}
              </Link>
            ) : (
              c.name
            )}
            {c.verified && (
              <BadgeCheck
                className="ml-1 inline h-3.5 w-3.5 text-emerald-600"
                aria-label="Verified"
              />
            )}
          </p>
          {c.owner && (
            <p className="mt-1 text-[var(--text-secondary)]">
              Owner: {c.owner.name}
              <br />
              <a href={`mailto:${c.owner.email}`} className="text-primary hover:underline">
                {c.owner.email}
              </a>
              {c.owner.phone && ` · ${c.owner.phone}`}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-[var(--text-muted)]">Bought before the account had a company.</p>
      )}
      {!sameAsOwner && (
        <div className="mt-3 border-t border-[var(--border)] pt-3 text-sm">
          <p className="text-xs text-[var(--text-secondary)]">
            {req.source === 'ORDER' ? 'Bought by' : 'Opened for'}
          </p>
          <p className="text-[var(--text)]">{e.name}</p>
          <a href={`mailto:${e.email}`} className="text-primary hover:underline">
            {e.email}
          </a>
        </div>
      )}
      {(e.phone || e.whatsapp) && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          {e.phone && `Phone ${e.phone}`}
          {e.phone && e.whatsapp && ' · '}
          {e.whatsapp && `WhatsApp ${e.whatsapp}`}
        </p>
      )}
      {req.brief.contactPhone && (
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Phone for the call: {req.brief.contactPhone}
        </p>
      )}
    </Section>
  );
}

function CallSection({
  req,
  canBook,
  canOutcome,
  onBook,
  onOutcome,
}: {
  req: AssistedStaffRequest;
  canBook: boolean;
  canOutcome: boolean;
  onBook: () => void;
  onOutcome: () => void;
}) {
  const call = req.call;
  return (
    <Section
      title="Requirement call"
      actions={
        <>
          {canOutcome && call && (
            <Button size="sm" variant="ghost" onClick={onOutcome}>
              {call.outcome ? 'Change outcome' : 'How did it go?'}
            </Button>
          )}
          {canBook && (
            <Button size="sm" variant="ghost" onClick={onBook}>
              {call && !call.outcome ? 'Move' : 'Book'}
            </Button>
          )}
        </>
      }
    >
      {call ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium text-[var(--text)]">{fmtDateTime(call.at)}</p>
          <p className="text-xs text-[var(--text-muted)]">
            {call.durationMinutes ?? 30} minutes
            {call.reminderSentAt && ` · reminder sent ${fmtDateTime(call.reminderSentAt)}`}
          </p>
          {call.meetingLink && (
            <a
              href={call.meetingLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Meeting link
            </a>
          )}
          {call.outcome === 'HELD' && (
            <p className="text-xs font-medium text-emerald-700">Held {fmtDateTime(call.heldAt)}</p>
          )}
          {call.outcome === 'NO_SHOW' && (
            <p className="text-xs font-medium text-amber-700">Missed: book another time</p>
          )}
          {call.summary && (
            <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs whitespace-pre-wrap text-amber-900">
              {call.summary}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-[var(--text-muted)]">Not booked.</p>
      )}
      {req.preferredCallTimes.length > 0 && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-xs text-[var(--text-secondary)]">The company suggested</p>
          <ul className="mt-1 space-y-0.5 text-sm text-[var(--text)]">
            {req.preferredCallTimes.map((t) => (
              <li key={t}>{fmtDateTime(t)}</li>
            ))}
          </ul>
          {req.callPreferenceNote && (
            <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--text-muted)]">
              “{req.callPreferenceNote}”
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

function ValiditySection({
  req,
  canExtend,
  canCancel,
  onExtend,
  onCancel,
}: {
  req: AssistedStaffRequest;
  canExtend: boolean;
  canCancel: boolean;
  onExtend: () => void;
  onCancel: () => void;
}) {
  const left = req.sla.hoursLeft;
  return (
    <Section
      title="Dates"
      actions={
        <>
          {canExtend && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<CalendarClock className="h-4 w-4" />}
              onClick={onExtend}
            >
              Extend
            </Button>
          )}
          {canCancel && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<XCircle className="h-4 w-4 text-red-600" />}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
        </>
      }
    >
      <KV
        cols={2}
        items={[
          ['Opened', fmtDateTime(req.createdAt)],
          [
            'Valid until',
            req.expiresAt ? (
              <span className={req.sla.overdue ? 'font-medium text-red-700' : undefined}>
                {fmtDateTime(req.expiresAt)}
                {req.sla.open && left !== null && (
                  <span className="block text-xs text-[var(--text-muted)]">
                    {left < 0 ? `ended ${hoursText(left)} ago` : `${hoursText(left)} left`}
                  </span>
                )}
              </span>
            ) : (
              '—'
            ),
          ],
          ['Sourcing started', req.sourcingStartedAt ? fmtDateTime(req.sourcingStartedAt) : '—'],
          [
            'Last delivery',
            req.deliveredAt
              ? `${fmtDateTime(req.deliveredAt)}${req.deliveryCount > 1 ? ` (${req.deliveryCount} batches)` : ''}`
              : '—',
          ],
          ...(req.completedAt
            ? ([
                [
                  'Completed',
                  `${fmtDateTime(req.completedAt)}${req.completedBy ? ` by ${req.completedBy}` : ' automatically'}`,
                ],
              ] as Array<[string, string]>)
            : []),
          ...(req.cancelledAt
            ? ([
                [
                  'Cancelled',
                  `${fmtDateTime(req.cancelledAt)}${req.cancelledBy ? ` by ${req.cancelledBy}` : ''}`,
                ],
              ] as Array<[string, string]>)
            : []),
        ]}
      />
      {req.cancelReason && (
        <p className="mt-2 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
          Reason: {req.cancelReason}
        </p>
      )}
    </Section>
  );
}

function JobSection({
  req,
  canLink,
  canPost,
  onLink,
}: {
  req: AssistedStaffRequest;
  canLink: boolean;
  canPost: boolean;
  onLink: () => void;
}) {
  const job = req.jobPost;
  // Several roles (27 Nov 2026): each may have its own job post
  if (req.roles.length > 1) {
    const linked = req.roles.filter((r) => r.jobPost);
    return (
      <Section
        title="Job posts"
        actions={
          canLink && (
            <Button size="sm" variant="ghost" onClick={onLink}>
              {linked.length ? 'Change' : 'Link'}
            </Button>
          )
        }
      >
        {linked.length ? (
          <ul className="space-y-2 text-sm">
            {linked.map((r) => (
              <li key={r.id}>
                <span className="block text-xs text-[var(--text-muted)]">{r.title || 'Role'}</span>
                <Link
                  href={ROUTES.SUPER_ADMIN.JOB_EDIT(r.jobPost!.id)}
                  className="text-primary font-medium hover:underline"
                >
                  {r.jobPost!.title}
                </Link>
                <span className="ml-1 text-xs text-[var(--text-muted)]">
                  · {r.jobPost!.status.toLowerCase().replace(/_/g, ' ')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">
            No job linked. A job post is never needed; link or post one per role.
          </p>
        )}
      </Section>
    );
  }
  return (
    <Section
      title="Job post"
      actions={
        canLink && (
          <Button size="sm" variant="ghost" onClick={onLink}>
            {job ? 'Change' : 'Link'}
          </Button>
        )
      }
    >
      {job ? (
        <div className="text-sm">
          <Link
            href={ROUTES.SUPER_ADMIN.JOB_EDIT(job.id)}
            className="text-primary font-medium hover:underline"
          >
            {job.title}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {job.status.toLowerCase().replace(/_/g, ' ')} · {job.applications} applicant
            {job.applications === 1 ? '' : 's'}
          </p>
          <a
            href={jobHref(job.slug, job.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Public page
          </a>
        </div>
      ) : (
        <div className="text-sm text-[var(--text-muted)]">
          No job linked.
          {canPost && (
            <Link
              href={`${ROUTES.SUPER_ADMIN.JOB_NEW}?assistedHiring=${encodeURIComponent(req.id)}`}
              className="text-primary mt-1 flex items-center gap-1 font-medium hover:underline"
            >
              <Plus className="h-4 w-4" /> Post a job for them
            </Link>
          )}
        </div>
      )}
    </Section>
  );
}

function OrderSection({
  req,
  canOrders,
  canQuotes,
  canRefunds,
}: {
  req: AssistedStaffRequest;
  canOrders: boolean;
  canQuotes: boolean;
  canRefunds: boolean;
}) {
  const o = req.order;
  return (
    <Section title={o ? 'Order' : 'Source'}>
      {o ? (
        <>
          <KV
            cols={2}
            items={[
              [
                'Receipt',
                canOrders ? (
                  <Link
                    href={`/super-admin/billing/orders/${o.id}`}
                    className="text-primary hover:underline"
                  >
                    {o.receiptNumber}
                  </Link>
                ) : (
                  o.receiptNumber
                ),
              ],
              ['Plan', o.planName],
              ['Amount', formatCurrency(o.totalPaise / 100, o.currency)],
              ['Status', o.status.toLowerCase().replace(/_/g, ' ')],
              ['Paid', o.paidAt ? fmtDate(o.paidAt) : '—'],
              ['Refunded', o.refundedAt ? fmtDate(o.refundedAt) : '—'],
            ]}
          />
          {/* The quote and offer it was bought on (27 Nov 2026), for whoever can
              open quotes: specialists can't, and read what it said above */}
          {req.quoteRequestId && canQuotes && (
            <Link
              href={`/super-admin/billing/quotes/${req.quoteRequestId}`}
              className="text-primary mt-2 inline-flex items-center gap-1 text-sm hover:underline"
            >
              The quote and its offer <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
          {o.pendingRefundRequests > 0 && (
            <div className="mt-3">
              <Notice tone="warning">
                {o.pendingRefundRequests} refund request{o.pendingRefundRequests === 1 ? '' : 's'}{' '}
                waiting.{' '}
                {canRefunds && (
                  <Link
                    href="/super-admin/billing/refund-requests"
                    className="font-medium underline"
                  >
                    Review
                  </Link>
                )}
              </Notice>
            </div>
          )}
        </>
      ) : (
        <div className="text-sm">
          <p className="text-[var(--text)]">
            Opened by hand{req.createdBy ? ` by ${req.createdBy}` : ''}.
          </p>
          {req.sourceNote && (
            <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
              {req.sourceNote}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
