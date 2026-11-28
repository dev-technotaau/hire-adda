'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CheckCircle2, PhoneOff, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import DatePicker from '@/components/ui/DatePicker';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import { showToast } from '@/components/ui/Toast';
import {
  Field,
  Loading,
  Notice,
  errMsg,
  inputCls,
  textareaCls,
} from '@/components/super-admin/external-jobs/ui';
import { cn } from '@/lib/utils';
import {
  assistedHiringService,
  type AssistedCallOutcome,
  type AssistedStaffRequest,
} from '@/services/assisted-hiring.service';
import { SA_STATS_KEY } from '@/hooks/use-assisted-hiring';
import { ROUTES } from '@/constants/routes';
import { fmtDate, fmtDateTime, fmtShort } from '../shared';

/**
 * The workspace's dialogs. Each calls one endpoint, shows the request the
 * server sends back and closes; the service re-checks the state and the
 * permission, so a stale screen gets a clear refusal, not a wrong change.
 */

export interface ModalProps {
  req: AssistedStaffRequest;
  onClose: () => void;
  onDone: (next: AssistedStaffRequest) => void;
}

function useRun({ onClose, onDone }: Pick<ModalProps, 'onClose' | 'onDone'>) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<AssistedStaffRequest>, success: string) => {
    setBusy(true);
    try {
      const next = await fn();
      onDone(next);
      onClose();
      showToast.success(success);
    } catch (e) {
      showToast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function Footer({
  onClose,
  onSubmit,
  busy,
  label,
  disabled,
  destructive,
}: {
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  label: string;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <>
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button
        variant={destructive ? 'destructive' : 'primary'}
        onClick={onSubmit}
        isLoading={busy}
        disabled={disabled}
      >
        {label}
      </Button>
    </>
  );
}

const toPicker = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");

// ── Assign ────────────────────────────────────────────────────────────

const NOBODY = '__nobody__';

export function AssignModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [assignee, setAssignee] = useState(req.assignee?.id ?? '');
  const [note, setNote] = useState('');
  const specialists = useQuery({
    queryKey: [...SA_STATS_KEY, 'specialists'],
    queryFn: () => assistedHiringService.superAdmin.specialists(),
    staleTime: 60_000,
  });
  const options = [
    ...(specialists.data ?? []).map((p) => ({
      value: p.id,
      label: `${p.name} · ${p.openRequests} open`,
    })),
    ...(req.assignee ? [{ value: NOBODY, label: 'Nobody: back to the queue' }] : []),
  ];
  const submit = () => {
    if (!assignee) return showToast.error('Choose who takes it');
    const id = assignee === NOBODY ? null : assignee;
    run(
      () => assistedHiringService.superAdmin.assign(req.id, id, note.trim() || null),
      id ? 'Assigned' : 'Unassigned',
    );
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={req.assignee ? 'Change the specialist' : 'Assign a specialist'}
      footer={
        <Footer
          onClose={onClose}
          onSubmit={submit}
          busy={busy}
          label="Save"
          disabled={!assignee || assignee === req.assignee?.id}
        />
      }
    >
      <div className="space-y-4">
        {specialists.isLoading ? (
          <Loading />
        ) : (
          <Select
            label="Specialist"
            options={options}
            value={assignee}
            onChange={setAssignee}
            placeholder="Choose a person"
            searchable={options.length > 8}
          />
        )}
        <p className="text-xs text-[var(--text-muted)]">
          Only people who can take Assisted Hiring requests are listed. The company sees the new
          specialist&apos;s name; they are emailed and notified.
        </p>
        <Field label="Hand-over note (optional)" hint="Stays with the team.">
          <textarea
            className={textareaCls}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── The brief ─────────────────────────────────────────────────────────

/**
 * The request's own contact details (27 Nov 2026): every request has roles
 * now, each holding its brief (edited from the roles section), so the
 * request keeps only how to reach the company and its budget.
 */
export function ContactModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const b = req.brief;
  const [contactPhone, setContactPhone] = useState(b.contactPhone ?? '');
  const [budgetRange, setBudgetRange] = useState(b.budgetRange ?? '');
  const submit = () =>
    run(
      () =>
        assistedHiringService.superAdmin.updateBrief(req.id, {
          contactPhone: contactPhone.trim() || null,
          budgetRange: budgetRange.trim() || null,
        }),
      'Contact details saved',
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Contact for the call"
      footer={<Footer onClose={onClose} onSubmit={submit} busy={busy} label="Save" />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone for the call">
          <input
            className={inputCls}
            maxLength={20}
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
          />
        </Field>
        <Field label="Budget">
          <input
            className={inputCls}
            maxLength={80}
            value={budgetRange}
            onChange={(e) => setBudgetRange(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

export function BriefModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const b = req.brief;
  const [form, setForm] = useState({
    roleTitle: b.roleTitle,
    requirementText: b.requirementText,
    preferredSkills: b.preferredSkills,
    preferredLocation: b.preferredLocation ?? '',
    budgetRange: b.budgetRange ?? '',
    noticePeriod: b.noticePeriod ?? '',
    contactPhone: b.contactPhone ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const submit = () =>
    run(
      () =>
        assistedHiringService.superAdmin.updateBrief(req.id, {
          roleTitle: form.roleTitle.trim() || null,
          requirementText: form.requirementText.trim() || null,
          preferredSkills: form.preferredSkills,
          preferredLocation: form.preferredLocation.trim() || null,
          budgetRange: form.budgetRange.trim() || null,
          noticePeriod: form.noticePeriod.trim() || null,
          contactPhone: form.contactPhone.trim() || null,
        }),
      'Brief saved',
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit the brief"
      size="lg"
      footer={<Footer onClose={onClose} onSubmit={submit} busy={busy} label="Save brief" />}
    >
      <div className="space-y-4">
        <Notice>
          The company sees the brief and which parts you changed, in its history. Use it for what
          you agreed on the call.
        </Notice>
        <Field label="Role">
          <input
            className={inputCls}
            maxLength={120}
            value={form.roleTitle}
            onChange={(e) => set('roleTitle', e.target.value)}
          />
        </Field>
        <Field label="What to look for">
          <textarea
            className={textareaCls}
            rows={7}
            maxLength={5000}
            value={form.requirementText}
            onChange={(e) => set('requirementText', e.target.value)}
          />
        </Field>
        <ServerAutoSuggest
          label="Skills"
          multiple
          allowCreate
          maxSelections={30}
          category="skill"
          inputSize="sm"
          value={form.preferredSkills}
          onChange={(v) => set('preferredSkills', v as string[])}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location">
            <input
              className={inputCls}
              maxLength={120}
              value={form.preferredLocation}
              onChange={(e) => set('preferredLocation', e.target.value)}
            />
          </Field>
          <Field label="Budget (CTC)">
            <input
              className={inputCls}
              maxLength={80}
              value={form.budgetRange}
              onChange={(e) => set('budgetRange', e.target.value)}
            />
          </Field>
          <Field label="Notice period">
            <input
              className={inputCls}
              maxLength={60}
              value={form.noticePeriod}
              onChange={(e) => set('noticePeriod', e.target.value)}
            />
          </Field>
          <Field label="Phone for the call">
            <input
              className={inputCls}
              maxLength={20}
              value={form.contactPhone}
              onChange={(e) => set('contactPhone', e.target.value)}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

// ── The call ──────────────────────────────────────────────────────────

const DURATIONS = [15, 20, 30, 45, 60, 90].map((m) => ({
  value: String(m),
  label: `${m} minutes`,
}));

export function ScheduleCallModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [now] = useState(() => Date.now());
  const [at, setAt] = useState(req.call && !req.call.outcome ? toPicker(req.call.at) : '');
  const [duration, setDuration] = useState(String(req.call?.durationMinutes ?? 30));
  const [link, setLink] = useState(req.call?.meetingLink ?? '');
  const [note, setNote] = useState('');
  const suggested = req.preferredCallTimes.filter((t) => new Date(t).getTime() > now);

  const submit = () => {
    if (!at) return showToast.error('Choose the date and time');
    if (new Date(at).getTime() < Date.now()) return showToast.error('Choose a time still to come');
    if (link.trim() && !/^https:\/\//i.test(link.trim())) {
      return showToast.error('The meeting link must start with https://');
    }
    run(
      () =>
        assistedHiringService.superAdmin.scheduleCall(req.id, {
          callAt: new Date(at).toISOString(),
          durationMinutes: Number(duration),
          meetingLink: link.trim() || null,
          note: note.trim() || null,
        }),
      req.call ? 'Call moved' : 'Call booked',
    );
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={req.call ? 'Move the call' : 'Book the requirement call'}
      footer={
        <Footer
          onClose={onClose}
          onSubmit={submit}
          busy={busy}
          label={req.call ? 'Move call' : 'Book call'}
        />
      }
    >
      <div className="space-y-4">
        {suggested.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              Times the company suggested
            </p>
            <div className="flex flex-wrap gap-1.5">
              {suggested.map((t) => {
                const value = toPicker(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAt(value)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs',
                      at === value
                        ? 'border-primary bg-primary text-white'
                        : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    {fmtShort(t)}
                  </button>
                );
              })}
            </div>
            {req.callPreferenceNote && (
              <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--text-muted)]">
                “{req.callPreferenceNote}”
              </p>
            )}
          </div>
        )}
        <DatePicker
          label="Date and time"
          mode="datetime"
          value={at}
          onChange={setAt}
          minDate={new Date(now)}
          inputSize="sm"
        />
        <Select
          label="Length"
          size="sm"
          options={DURATIONS}
          value={duration}
          onChange={(v) => setDuration(v || '30')}
          clearable={false}
        />
        <Field
          label="Meeting link (optional)"
          hint="Google Meet, Zoom or Teams. Leave it empty for a phone call."
        >
          <input
            className={inputCls}
            maxLength={500}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://meet.google.com/…"
          />
        </Field>
        <Field label="Note (optional)" hint="Stays with the team.">
          <textarea
            className={textareaCls}
            rows={2}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <p className="text-xs text-[var(--text-muted)]">
          The company&apos;s team gets an email with calendar links and a WhatsApp message, and a
          reminder before the call.
        </p>
      </div>
    </Modal>
  );
}

export function CallOutcomeModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [outcome, setOutcome] = useState<AssistedCallOutcome>('HELD');
  const [summary, setSummary] = useState(req.call?.summary ?? '');
  const choices: Array<{ key: AssistedCallOutcome; label: string; text: string; icon: ReactNode }> =
    [
      {
        key: 'HELD',
        label: 'The call happened',
        text: 'Next, update the brief with what you agreed and start sourcing.',
        icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
      },
      {
        key: 'NO_SHOW',
        label: 'They missed it',
        text: 'The company is told and asked for new times.',
        icon: <PhoneOff className="h-5 w-5 text-amber-600" />,
      },
    ];
  const submit = () =>
    run(
      () => assistedHiringService.superAdmin.callOutcome(req.id, outcome, summary.trim() || null),
      outcome === 'HELD' ? 'Call recorded' : 'No-show recorded',
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="How did the call go?"
      footer={<Footer onClose={onClose} onSubmit={submit} busy={busy} label="Save" />}
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Booked for {fmtDateTime(req.call?.at)}.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setOutcome(c.key)}
              aria-pressed={outcome === c.key}
              className={cn(
                'flex items-start gap-2 rounded-lg border p-3 text-left',
                outcome === c.key
                  ? 'border-primary bg-[var(--info-light)]'
                  : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              {c.icon}
              <span>
                <span className="block text-sm font-medium text-[var(--text)]">{c.label}</span>
                <span className="block text-xs text-[var(--text-muted)]">{c.text}</span>
              </span>
            </button>
          ))}
        </div>
        <Field label="Summary (optional)" hint="Saved as an internal note.">
          <textarea
            className={textareaCls}
            rows={5}
            maxLength={4000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Must-haves, deal-breakers, salary flexibility, interview process…"
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── Closing ───────────────────────────────────────────────────────────

export function CompleteModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [note, setNote] = useState('');
  const submit = () =>
    run(
      () => assistedHiringService.superAdmin.complete(req.id, note.trim() || null),
      'Marked completed',
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Mark completed"
      footer={<Footer onClose={onClose} onSubmit={submit} busy={busy} label="Mark completed" />}
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          The company is emailed that the request is complete and asked to rate the service. Its
          delivered profiles and CVs stay available to them.
        </p>
        {req.counts.undelivered > 0 && (
          <Notice tone="warning">
            {req.counts.undelivered} shortlisted profile
            {req.counts.undelivered === 1 ? ' was' : 's were'} never delivered; they stay with the
            team.
          </Notice>
        )}
        <Field label="Note (optional)" hint="Stays with the team.">
          <textarea
            className={textareaCls}
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

export function CancelModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [reason, setReason] = useState('');
  const submit = () => {
    if (reason.trim().length < 5) return showToast.error('Give the reason (at least 5 characters)');
    run(() => assistedHiringService.superAdmin.cancel(req.id, reason.trim()), 'Request cancelled');
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Cancel this request"
      footer={
        <Footer
          onClose={onClose}
          onSubmit={submit}
          busy={busy}
          label="Cancel request"
          destructive
        />
      }
    >
      <div className="space-y-4">
        <Notice tone="warning">
          The company is emailed and sees this reason. Cancelling does not refund the order
          {req.order ? ` (${req.order.receiptNumber})` : ''}: refunds go through Billing → Refund
          requests, and a full refund cancels the request by itself.
          {req.order && req.order.pendingRefundRequests > 0 && (
            <>
              {' '}
              The company has {req.order.pendingRefundRequests} refund request
              {req.order.pendingRefundRequests === 1 ? '' : 's'} waiting.
            </>
          )}
        </Notice>
        <Field label="Reason (shown to the company)">
          <textarea
            className={textareaCls}
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

export function ExtendModal({ req, onClose, onDone }: ModalProps) {
  const { busy, run } = useRun({ onClose, onDone });
  const [now] = useState(() => Date.now());
  const [days, setDays] = useState('3');
  const [reason, setReason] = useState('');
  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= req.limits.maxExtensionDays;
  const base = Math.max(now, req.expiresAt ? new Date(req.expiresAt).getTime() : 0);
  const submit = () => {
    if (!valid) return showToast.error(`Extend by 1 to ${req.limits.maxExtensionDays} days`);
    if (reason.trim().length < 5) return showToast.error('Give the reason (at least 5 characters)');
    run(
      () => assistedHiringService.superAdmin.extend(req.id, n, reason.trim()),
      'Validity extended',
    );
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Extend the validity"
      footer={<Footer onClose={onClose} onSubmit={submit} busy={busy} label="Extend" />}
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          {req.expiresAt
            ? `${req.expired ? 'Ended' : 'Ends'} ${fmtDate(req.expiresAt)}.`
            : 'No end date yet.'}{' '}
          Days are added to the later of today and the current end.
        </p>
        <Field label={`Days (1 to ${req.limits.maxExtensionDays})`}>
          <input
            className={inputCls}
            type="number"
            min={1}
            max={req.limits.maxExtensionDays}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </Field>
        {valid && (
          <p className="text-sm text-[var(--text)]">
            New end: <strong>{fmtDate(new Date(base + n * 86_400_000).toISOString())}</strong>
          </p>
        )}
        <Field label="Reason (shown to the company)">
          <textarea
            className={textareaCls}
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. More time to source senior candidates in Pune"
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── The job post ──────────────────────────────────────────────────────

export function LinkJobModal({
  req,
  onClose,
  onDone,
  canPostJobs,
}: ModalProps & { canPostJobs: boolean }) {
  const { busy, run } = useRun({ onClose, onDone });
  // The role it is for (27 Nov 2026): one of several, or the request's only one
  const several = req.roles.length > 1;
  const [roleId, setRoleId] = useState(req.roles[0]?.id ?? '');
  const role = req.roles.find((r) => r.id === roleId);
  const current = several ? (role?.jobPost?.id ?? '') : (req.jobPost?.id ?? '');
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? current;
  const setChosen = setPicked;
  const jobs = useQuery({
    queryKey: ['super-admin', 'assisted-hiring', 'jobs', req.id],
    queryFn: () => assistedHiringService.superAdmin.jobs(req.id),
  });
  const list = jobs.data ?? [];
  const roleName = (id: string) => req.roles.find((r) => r.id === id)?.title || 'a role';
  const link = () => {
    if (!chosen) return showToast.error('Choose a job');
    run(
      () => assistedHiringService.superAdmin.linkJob(req.id, chosen, several ? roleId : undefined),
      several ? `Job linked to ${role?.title || 'the role'}` : 'Job linked',
    );
  };
  const unlink = () =>
    run(
      () => assistedHiringService.superAdmin.linkJob(req.id, null, several ? roleId : undefined),
      'Job unlinked',
    );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Link a job post"
      size="lg"
      footer={
        <>
          {current && (
            <Button variant="ghost" onClick={unlink} disabled={busy}>
              Unlink
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={link} isLoading={busy} disabled={!chosen || chosen === current}>
            Link job
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          The company&apos;s jobs. Linking tells the company the job is set up for this request. A
          job post is never needed: it only brings in applicants beside the shortlist.
        </p>
        {several && (
          <div className="max-w-md">
            <Select
              label="For the role"
              value={roleId}
              onChange={(v) => {
                setRoleId(v);
                setPicked(null);
              }}
              clearable={false}
              options={req.roles.map((r) => ({
                value: r.id,
                label: `${r.title || 'Role'}${r.jobPost ? ` · linked: ${r.jobPost.title}` : ''}`,
              }))}
            />
          </div>
        )}
        {jobs.isLoading && <Loading />}
        {jobs.error && <Notice tone="error">{errMsg(jobs.error)}</Notice>}
        {!jobs.isLoading && list.length === 0 && (
          <p className="py-4 text-center text-sm text-[var(--text-muted)]">
            This company has no jobs yet.
          </p>
        )}
        {list.length > 0 && (
          <ul
            className="max-h-80 divide-y divide-[var(--border)] overflow-auto rounded-lg border border-[var(--border)]"
            data-lenis-prevent
          >
            {list.map((j) => (
              <li key={j.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[var(--bg-secondary)]">
                  <input
                    type="radio"
                    name="job"
                    checked={chosen === j.id}
                    onChange={() => setChosen(j.id)}
                    className="accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--text)]">
                      {j.title}
                      {j.linked && (
                        <span className="ml-2 text-xs font-normal text-emerald-700">
                          {several && j.linkedRoleIds?.length
                            ? `linked to ${j.linkedRoleIds.map(roleName).join(', ')}`
                            : 'linked'}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-[var(--text-muted)]">
                      {j.status.toLowerCase().replace(/_/g, ' ')} · {j.applications} applicant
                      {j.applications === 1 ? '' : 's'} · posted {fmtDate(j.createdAt)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {canPostJobs && (
          <Link
            href={`${ROUTES.SUPER_ADMIN.JOB_NEW}?assistedHiring=${encodeURIComponent(req.id)}${roleId ? `&role=${encodeURIComponent(roleId)}` : ''}`}
            className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
          >
            <Plus className="h-4 w-4" /> Post a new job for{' '}
            {several ? (role?.title ?? 'this role') : 'them'}
          </Link>
        )}
      </div>
    </Modal>
  );
}
