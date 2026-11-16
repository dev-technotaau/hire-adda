'use client';

/**
 * One hiring enquiry: the employer's details, the company behind them, the
 * pipeline (stage, owner, follow-up), and the activity timeline with notes,
 * logged calls and emails sent from here (replies come back to the agent).
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  ExternalLink,
  Link2,
  Mail,
  MapPinned,
  MessageSquareText,
  PhoneCall,
  Send,
  StickyNote,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import Avatar from '@/components/ui/Avatar';
import RichTextEditor from '@/components/ui/RichTextEditor';
import ScrollArrows from '@/components/ui/ScrollArrows';
import { showToast } from '@/components/ui/Toast';
import { useSidewaysScroll } from '@/hooks/use-sideways-scroll';
import { promptDialog } from '@/components/ui/dialog-service';
import { CompanyCard } from '@/components/admin/tickets/TicketInsightCards';
import { hiringEnquiryService } from '@/services/hiring-enquiry.service';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { surfaceLabel } from '@/constants/support-categories';
import { isRichTextEmpty } from '@/lib/rich-text';
import { cn, formatDate, formatRelativeDate } from '@/lib/utils';
import {
  ENQUIRY_STATUS_COLORS,
  ENQUIRY_STATUS_LABELS,
  type HiringEnquiryDetail,
  type HiringEnquiryStatus,
} from '@/types/hiring-enquiry';
import type { CompanyCard as CompanyCardData } from '@/types/ticket';
import type { ApiError } from '@/types/api';
import { useListHref } from '@/hooks/use-url-state';
import DatePicker from '@/components/ui/DatePicker';

const STATUS_OPTIONS = Object.entries(ENQUIRY_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

const ACTIVITY_ICON: Record<string, typeof StickyNote> = {
  NOTE: StickyNote,
  CALL: PhoneCall,
  EMAIL_SENT: Mail,
  FOLLOW_UP_SET: CalendarClock,
  LINKED: Link2,
};

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div>
      <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-[var(--text)]">{children}</dd>
    </div>
  );
}

function companyFromEnquiry(e: HiringEnquiryDetail): CompanyCardData | null {
  const c = e.companyProfile;
  if (!c) return null;
  return {
    source: 'HIRE_ADDA',
    id: c.id,
    userId: c.userId ?? null,
    slug: c.slug ?? null,
    companyName: c.companyName,
    logo: c.logo ?? null,
    isVerified: !!c.isVerified,
    industry: c.industry ?? null,
    companySize: c.companySize ?? null,
    website: c.website ?? null,
    city: c.city ?? null,
    state: c.state ?? null,
    origin: c.origin ?? 'NATIVE',
    claimStatus: c.claimStatus ?? 'OWNED',
    primaryDomain: c.primaryDomain ?? null,
    createdAt: c.createdAt ?? e.createdAt,
    _count: { jobs: c._count?.jobs ?? 0, teamMembers: c._count?.teamMembers ?? 0 },
  };
}

export default function HiringEnquiryDetailPage() {
  // "Back to …" returns to the list as it was left
  const listHref = useListHref(ROUTES.SUPER_ADMIN.HIRING_ENQUIRIES);
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.SUPPORT_ENQUIRIES_MANAGE);
  const [tab, setTab] = useState<'NOTE' | 'CALL' | 'EMAIL'>('NOTE');
  // The Note / call / email row scrolls sideways on narrow screens: wheel and arrows for a mouse
  // (destructured: see useSidewaysScroll)
  const {
    ref: tabRowRef,
    edges: tabEdges,
    scrollPage: scrollTabs,
  } = useSidewaysScroll<HTMLDivElement>();
  const [note, setNote] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailKey, setEmailKey] = useState(0);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});

  const key = QUERY_KEYS.HIRING_ENQUIRIES.DETAIL(id);
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => hiringEnquiryService.get(id),
    enabled: !!id,
  });
  const e = data?.data;

  const { data: teamData } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.TEAM,
    queryFn: () => hiringEnquiryService.team(),
    staleTime: 5 * 60 * 1000,
  });
  const ownerOptions = [
    { value: '', label: 'Unassigned' },
    ...(teamData?.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
    })),
  ];

  const applied = (res: { data: HiringEnquiryDetail }) => {
    queryClient.setQueryData(key, res);
    queryClient.invalidateQueries({ queryKey: ['hiring-enquiries', 'list'] });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.HIRING_ENQUIRIES.STATS });
  };
  const fail = (fallback: string) => (err: unknown) =>
    showToast.error((err as unknown as ApiError)?.message || fallback);

  const status = useMutation({
    mutationFn: ({ s, reason }: { s: HiringEnquiryStatus; reason?: string }) =>
      hiringEnquiryService.setStatus(id, s, reason),
    onSuccess: (res) => {
      applied(res);
      showToast.success('Stage updated');
    },
    onError: fail("The stage couldn't be changed"),
  });
  const assign = useMutation({
    mutationFn: (owner: string) => hiringEnquiryService.assign(id, owner || null),
    onSuccess: (res) => {
      applied(res);
      showToast.success('Owner updated');
    },
    onError: fail("The owner couldn't be changed"),
  });
  const follow = useMutation({
    mutationFn: (at: string | null) =>
      hiringEnquiryService.setFollowUp(id, at ? new Date(at).toISOString() : null),
    onSuccess: (res) => {
      applied(res);
      setFollowUp(null);
      showToast.success('Follow-up saved');
    },
    onError: fail("The follow-up couldn't be saved"),
  });
  const addNote = useMutation({
    mutationFn: (kind: 'NOTE' | 'CALL') => hiringEnquiryService.addNote(id, kind, note.trim()),
    onSuccess: (res) => {
      applied(res);
      setNote('');
      showToast.success(tab === 'CALL' ? 'Call logged' : 'Note added');
    },
    onError: fail("That couldn't be saved"),
  });
  const sendEmail = useMutation({
    mutationFn: () => hiringEnquiryService.sendEmail(id, emailSubject.trim(), emailBody),
    onSuccess: (res) => {
      applied(res);
      setEmailSubject('');
      setEmailBody('');
      setEmailKey((k) => k + 1);
      showToast.success('Email sent');
    },
    onError: fail("The email couldn't be sent"),
  });
  const details = useMutation({
    mutationFn: () =>
      hiringEnquiryService.updateDetails(id, {
        ...(draft.companyName !== undefined && { companyName: draft.companyName }),
        ...(draft.hiringFor !== undefined && { hiringFor: draft.hiringFor }),
        ...(draft.positions !== undefined && {
          positions: draft.positions ? Number(draft.positions) : null,
        }),
        ...(draft.estimatedValue !== undefined && {
          estimatedValue: draft.estimatedValue ? Number(draft.estimatedValue) : null,
        }),
        ...(draft.budgetRange !== undefined && { budgetRange: draft.budgetRange || null }),
        ...(draft.companyWebsite !== undefined && { companyWebsite: draft.companyWebsite || null }),
      }),
    onSuccess: (res) => {
      applied(res);
      setEditing(false);
      setDraft({});
      showToast.success('Details saved');
    },
    onError: fail("The details couldn't be saved"),
  });
  const link = useMutation({
    mutationFn: (userId: string | null) => hiringEnquiryService.linkAccount(id, userId),
    onSuccess: (res) => {
      applied(res);
      showToast.success('Account linked');
    },
    onError: fail("The account couldn't be linked"),
  });

  const company = useMemo(
    () =>
      e
        ? e.companyProfile
          ? {
              company: companyFromEnquiry(e),
              web: null,
              emailKind: e.insight?.emailKind ?? 'work',
              domain: e.emailDomain,
            }
          : e.insight
        : null,
    [e],
  );

  if (isLoading || !e) {
    return (
      <DashboardLayout
        requiredRole={['ADMIN', 'SUPER_ADMIN']}
        requiredPermission={PERM.SUPPORT_ENQUIRIES_VIEW}
      >
        <div className="flex justify-center py-20">
          {isLoading ? (
            <Spinner size="lg" />
          ) : (
            <p className="text-[var(--text-muted)]">Enquiry not found.</p>
          )}
        </div>
      </DashboardLayout>
    );
  }

  const account = e.user ?? null;
  const overdue = e.followUpAt && new Date(e.followUpAt).getTime() < Date.now();

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUPPORT_ENQUIRIES_VIEW}
    >
      <div className="space-y-6">
        <div>
          <Link
            href={listHref}
            className="hover:text-primary mb-3 inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]"
          >
            <ArrowLeft className="h-4 w-4" /> All enquiries
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-[var(--text)]">{e.companyName}</h1>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${ENQUIRY_STATUS_COLORS[e.status]}`}
            >
              {ENQUIRY_STATUS_LABELS[e.status]}
            </span>
            <span className="rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-xs font-semibold text-[var(--text-secondary)]">
              Score {e.leadScore}
            </span>
          </div>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            <span className="font-mono">{e.enquiryNumber}</span> · received{' '}
            {formatRelativeDate(e.createdAt)}
            {e.convertedFromTicketId && (
              <>
                {' '}
                · from{' '}
                <Link
                  href={ROUTES.ADMIN.TICKET_DETAIL(e.convertedFromTicketId)}
                  className="text-primary hover:underline"
                >
                  a support ticket
                </Link>
              </>
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text)]">What they need</h2>
                {canManage && !editing && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="text-primary text-xs hover:underline"
                  >
                    Edit details
                  </button>
                )}
              </div>
              {editing ? (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Company"
                      defaultValue={e.companyName}
                      onChange={(ev) => setDraft((d) => ({ ...d, companyName: ev.target.value }))}
                    />
                    <Input
                      label="Website"
                      defaultValue={e.companyWebsite ?? ''}
                      onChange={(ev) =>
                        setDraft((d) => ({ ...d, companyWebsite: ev.target.value }))
                      }
                    />
                    <Input
                      label="Openings"
                      type="number"
                      defaultValue={e.positions ?? ''}
                      onChange={(ev) => setDraft((d) => ({ ...d, positions: ev.target.value }))}
                    />
                    <Input
                      label="Budget range"
                      defaultValue={e.budgetRange ?? ''}
                      onChange={(ev) => setDraft((d) => ({ ...d, budgetRange: ev.target.value }))}
                    />
                    <Input
                      label="Expected deal value (₹)"
                      type="number"
                      defaultValue={e.estimatedValue ?? ''}
                      onChange={(ev) =>
                        setDraft((d) => ({ ...d, estimatedValue: ev.target.value }))
                      }
                    />
                  </div>
                  <Textarea
                    label="Hiring for"
                    rows={2}
                    defaultValue={e.hiringFor}
                    onChange={(ev) => setDraft((d) => ({ ...d, hiringFor: ev.target.value }))}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditing(false);
                        setDraft({});
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => details.mutate()}
                      isLoading={details.isPending}
                      disabled={!Object.keys(draft).length}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <dl className="grid gap-4 sm:grid-cols-2">
                  <Field label="Hiring for">{e.hiringFor}</Field>
                  <Field label="Openings">{e.positions ?? undefined}</Field>
                  <Field label="When">{e.labels.timeline ?? undefined}</Field>
                  <Field label="Locations">
                    {e.locations.length ? e.locations.join(', ') : undefined}
                  </Field>
                  <Field label="Interested in">
                    {e.labels.services.length ? e.labels.services.join(', ') : undefined}
                  </Field>
                  <Field label="Company size">{e.companySize ?? undefined}</Field>
                  <Field label="Budget">{e.budgetRange ?? undefined}</Field>
                  <Field label="Expected deal value">
                    {e.estimatedValue != null
                      ? `₹${e.estimatedValue.toLocaleString('en-IN')}`
                      : undefined}
                  </Field>
                  {e.message && (
                    <div className="sm:col-span-2">
                      <Field label="Their message">
                        <span className="whitespace-pre-line">{e.message}</span>
                      </Field>
                    </div>
                  )}
                </dl>
              )}
            </Card>

            {canManage && (
              <Card>
                <div className="relative">
                  <div
                    ref={tabRowRef}
                    className="scrollbar-hide mb-3 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--border)]"
                  >
                    {(
                      [
                        { k: 'NOTE', label: 'Note', icon: StickyNote },
                        { k: 'CALL', label: 'Log a call', icon: PhoneCall },
                        { k: 'EMAIL', label: 'Email them', icon: Mail },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.k}
                        type="button"
                        onClick={() => setTab(t.k)}
                        className={cn(
                          '-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
                          tab === t.k
                            ? 'border-primary text-primary'
                            : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]',
                        )}
                      >
                        <t.icon className="h-4 w-4" /> {t.label}
                      </button>
                    ))}
                  </div>
                  <ScrollArrows edges={tabEdges} onScroll={scrollTabs} />
                </div>
                {tab === 'EMAIL' ? (
                  <div className="space-y-3">
                    <Input
                      label="Subject"
                      value={emailSubject}
                      onChange={(ev) => setEmailSubject(ev.target.value)}
                      maxLength={200}
                    />
                    <RichTextEditor
                      key={emailKey}
                      value={emailBody}
                      onChange={setEmailBody}
                      placeholder={`Write to ${e.contactName}…`}
                    />
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-[var(--text-muted)]">
                        Sent to {e.email}; their reply comes to your inbox.
                      </p>
                      <Button
                        leftIcon={<Send className="h-4 w-4" />}
                        onClick={() => sendEmail.mutate()}
                        isLoading={sendEmail.isPending}
                        disabled={emailSubject.trim().length < 3 || isRichTextEmpty(emailBody)}
                      >
                        Send email
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Textarea
                      rows={3}
                      value={note}
                      onChange={(ev) => setNote(ev.target.value)}
                      placeholder={
                        tab === 'CALL'
                          ? 'What was discussed, and what happens next?'
                          : 'A note for the team (not sent to them)'
                      }
                      maxLength={5000}
                    />
                    <div className="flex justify-end">
                      <Button
                        onClick={() => addNote.mutate(tab as 'NOTE' | 'CALL')}
                        isLoading={addNote.isPending}
                        disabled={!note.trim()}
                      >
                        {tab === 'CALL' ? 'Log call' : 'Add note'}
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            )}

            <Card>
              <h2 className="mb-4 text-sm font-semibold text-[var(--text)]">Activity</h2>
              <ol className="space-y-4">
                {e.activities.map((a) => {
                  const Icon = ACTIVITY_ICON[a.type] ?? MessageSquareText;
                  const who = a.actor
                    ? `${a.actor.firstName ?? ''} ${a.actor.lastName ?? ''}`.trim()
                    : 'System';
                  return (
                    <li key={a.id} className="flex gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)]">
                        <Icon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-[var(--text-muted)]">
                          <span className="font-medium text-[var(--text-secondary)]">{who}</span> ·{' '}
                          {a.type.replace(/_/g, ' ').toLowerCase()} ·{' '}
                          {formatDate(a.createdAt, 'MMM dd, yyyy HH:mm')}
                        </p>
                        {a.body && (
                          <p className="mt-1 text-sm whitespace-pre-line text-[var(--text)]">
                            {a.body}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Contact</h3>
              <p className="text-sm font-medium text-[var(--text)]">{e.contactName}</p>
              {e.designation && <p className="text-xs text-[var(--text-muted)]">{e.designation}</p>}
              <div className="mt-2 space-y-1 text-sm">
                <a
                  href={`mailto:${e.email}`}
                  className="hover:text-primary flex items-center gap-1.5 text-[var(--text-secondary)]"
                >
                  <Mail className="h-3.5 w-3.5" /> {e.email}
                </a>
                {e.phone && (
                  <a
                    href={`tel:${e.phone.replace(/\s+/g, '')}`}
                    className="hover:text-primary flex items-center gap-1.5 text-[var(--text-secondary)]"
                  >
                    <PhoneCall className="h-3.5 w-3.5" /> {e.phone}
                    {e.labels.callbackWindow && (
                      <span className="text-xs text-[var(--text-muted)]">
                        · {e.labels.callbackWindow.toLowerCase()}
                      </span>
                    )}
                  </a>
                )}
                {e.companyWebsite && (
                  <a
                    href={e.companyWebsite}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-primary flex items-center gap-1.5 text-xs hover:underline"
                  >
                    {e.companyWebsite} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </Card>

            <Card>
              <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Pipeline</h3>
              <div className="space-y-3">
                <Select
                  label="Stage"
                  options={STATUS_OPTIONS}
                  value={e.status}
                  disabled={!canManage || status.isPending}
                  clearable={false}
                  onChange={async (v) => {
                    if (!v || v === e.status) return;
                    if (v === 'LOST') {
                      const reason = await promptDialog({
                        title: 'Why was it lost?',
                        label: 'Reason',
                        defaultValue: '',
                      });
                      if (!reason?.trim()) return;
                      status.mutate({ s: 'LOST', reason: reason.trim() });
                    } else status.mutate({ s: v as HiringEnquiryStatus });
                  }}
                />
                {e.lostReason && (
                  <p className="text-xs text-[var(--text-muted)]">Lost: {e.lostReason}</p>
                )}
                <Select
                  label="Owner"
                  options={ownerOptions}
                  value={e.assignedToId ?? ''}
                  onChange={(v) => v !== (e.assignedToId ?? '') && assign.mutate(v)}
                  disabled={!canManage || assign.isPending}
                  searchable
                />
                <div>
                  <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Follow up
                  </span>
                  <div className="flex gap-2">
                    <DatePicker
                      mode="datetime"
                      value={followUp ?? toLocalInput(e.followUpAt)}
                      onChange={setFollowUp}
                      clearable
                      disabled={!canManage}
                      ariaLabel="Follow up"
                      placeholder="No follow-up"
                      inputSize="sm"
                      className={cn('h-9', overdue && 'border-[var(--error)]')}
                      containerClassName="min-w-0 flex-1"
                    />
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={followUp === null || follow.isPending}
                        onClick={() => follow.mutate(followUp || null)}
                      >
                        Save
                      </Button>
                    )}
                  </div>
                  {e.followUpAt && canManage && (
                    <button
                      type="button"
                      onClick={() => follow.mutate(null)}
                      className="mt-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Clear follow-up
                    </button>
                  )}
                </div>
                <div className="space-y-1 text-xs text-[var(--text-muted)]">
                  <p>
                    First contact due:{' '}
                    {e.firstContactDueAt ? formatDate(e.firstContactDueAt, 'MMM dd, HH:mm') : '—'}
                  </p>
                  <p>
                    First contacted:{' '}
                    {e.firstContactedAt
                      ? formatDate(e.firstContactedAt, 'MMM dd, HH:mm')
                      : 'Not yet'}
                  </p>
                  {e.lastContactedAt && (
                    <p>Last contact: {formatRelativeDate(e.lastContactedAt)}</p>
                  )}
                </div>
              </div>
            </Card>

            <CompanyCard insights={company} loading={false} />

            <Card>
              <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">
                Hire Adda account
              </h3>
              {account ? (
                <div className="flex items-center gap-3">
                  <Avatar
                    src={account.avatar}
                    firstName={account.firstName}
                    lastName={account.lastName}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {[account.firstName, account.lastName].filter(Boolean).join(' ') ||
                        account.email}
                    </p>
                    <p className="truncate text-xs text-[var(--text-muted)]">{account.email}</p>
                  </div>
                  <Link
                    href={ROUTES.SUPER_ADMIN.USER_DETAIL(account.id)}
                    className="text-primary text-xs hover:underline"
                  >
                    Open
                  </Link>
                </div>
              ) : e.accountByEmail ? (
                <div className="space-y-2">
                  <p className="text-xs text-[var(--text-secondary)]">
                    {e.accountByEmail.email} has a {e.accountByEmail.role.toLowerCase()} account.
                  </p>
                  {canManage && e.accountByEmail.role === 'EMPLOYER' && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Link2 className="h-4 w-4" />}
                      onClick={() => link.mutate(e.accountByEmail!.id)}
                      isLoading={link.isPending}
                    >
                      Link this account
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Not signed up yet.</p>
              )}
            </Card>

            {(e.related.quotes.length > 0 ||
              e.related.assistedHiring.length > 0 ||
              e.related.tickets.length > 0 ||
              e.related.enquiries.length > 0) && (
              <Card>
                <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Related</h3>
                <ul className="space-y-1.5 text-xs">
                  {e.related.enquiries.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(r.id)}
                        className="text-primary hover:underline"
                      >
                        Enquiry {r.enquiryNumber}
                      </Link>{' '}
                      · {ENQUIRY_STATUS_LABELS[r.status]} · {formatRelativeDate(r.createdAt)}
                    </li>
                  ))}
                  {e.related.tickets.map((t) => (
                    <li key={t.id}>
                      <Link
                        href={ROUTES.ADMIN.TICKET_DETAIL(t.id)}
                        className="text-primary hover:underline"
                      >
                        Ticket {t.ticketNumber}
                      </Link>{' '}
                      · {t.subject}
                    </li>
                  ))}
                  {e.related.quotes.map((q) => (
                    <li key={q.id} className="text-[var(--text-secondary)]">
                      Quote request · {q.status.toLowerCase()} · {formatRelativeDate(q.createdAt)}
                    </li>
                  ))}
                  {e.related.assistedHiring.map((a) => (
                    <li key={a.id} className="text-[var(--text-secondary)]">
                      Assisted hiring: {a.roleTitle} · {a.status.toLowerCase()}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {(e.sourceSurface || e.sourceUrl) && (
              <Card>
                <div className="mb-3 flex items-center gap-2">
                  <MapPinned className="h-4 w-4 text-[var(--text-muted)]" />
                  <h3 className="text-sm font-medium text-[var(--text-secondary)]">
                    Where it came from
                  </h3>
                </div>
                <div className="space-y-1.5 text-xs">
                  <p className="text-[var(--text)]">
                    {surfaceLabel(e.sourceSurface, e.sourceContext)}
                  </p>
                  {e.sourceUrl && (
                    <a
                      href={e.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary block truncate hover:underline"
                    >
                      {e.sourceUrl}
                    </a>
                  )}
                  {e.previousUrl && (
                    <p className="truncate text-[var(--text-muted)]">Came from {e.previousUrl}</p>
                  )}
                  {e.clientMeta?.browser && (
                    <p className="text-[var(--text-muted)]">{e.clientMeta.browser}</p>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
