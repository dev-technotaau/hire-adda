'use client';

import { useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Copy, Info, Mail, Send, X, XCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import TeamPermissionPicker, {
  whyCantGive,
  type AccessGiver,
} from '@/components/team/TeamPermissionPicker';
import { SeatMeter } from '@/components/team/TeamPageHeader';
import RoleBadge from '@/components/team/RoleBadge';
import { teamService } from '@/services/team.service';
import {
  ASSIGNABLE_ROLES,
  ROLE_LABEL,
  differsFromPreset,
  effectivePermissions,
  type AssignableTeamRole,
  type TeamPermission,
} from '@/constants/team-permissions';
import type { InviteOutcome, InviteResult, InviteWarning, SeatSummary } from '@/types/team';
import type { ApiError } from '@/types/api';

const MAX = 20;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const OUTCOME: Record<InviteOutcome, { label: string; ok: boolean }> = {
  INVITED: { label: 'Invitation sent', ok: true },
  REINVITED: { label: 'Sent again (it was already open)', ok: true },
  ALREADY_MEMBER: { label: 'Already on the team', ok: false },
  IS_OWNER: { label: "That's the company's owner", ok: false },
  INVALID_EMAIL: { label: 'Not a valid email address', ok: false },
  DUPLICATE: { label: 'Listed twice', ok: false },
  NOT_EMPLOYER_ACCOUNT: {
    label:
      "A candidate's account uses this address, so it can't join a team: invite their work email",
    ok: false,
  },
  BLOCKED_BY_HIRE_ADDA: {
    label:
      "Hire Adda's support team removed this person and keeps them off your team: write to support@hireadda.in about it",
    ok: false,
  },
};

const WARNING: Record<InviteWarning, string> = {
  OWNS_COMPANY:
    'They run their own company on Hire Adda: they have to hand it over before they can accept.',
  ON_OTHER_TEAM: "They're on another company's team: they have to leave it before they can accept.",
};

/** Split pasted or typed text into addresses. */
function splitEmails(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim().replace(/^<|>$/g, '').toLowerCase())
    .filter(Boolean);
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast.success('Invitation link copied');
  } catch {
    showToast.error('Couldn’t copy the link', text);
  }
}

/**
 * Invite people to the team: their email addresses, the role (and exact
 * permissions), their job title and a note. Everyone gets the access chosen
 * below unless given a different role one by one (that role's preset); the
 * result says what happened to each address, with the link for anyone the
 * email doesn't reach.
 */
export default function InviteMembersModal({
  isOpen,
  onClose,
  giver,
  seats,
  companyName,
}: {
  isOpen: boolean;
  onClose: () => void;
  giver: AccessGiver;
  seats?: SeatSummary | null;
  companyName?: string;
}) {
  const qc = useQueryClient();
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [role, setRole] = useState<AssignableTeamRole>('RECRUITER');
  const [permissions, setPermissions] = useState<TeamPermission[]>(
    effectivePermissions('RECRUITER'),
  );
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<InviteResult | null>(null);
  // A different role for some people (that role's preset)
  const [perPerson, setPerPerson] = useState<Record<string, AssignableTeamRole>>({});
  const [showPerPerson, setShowPerPerson] = useState(false);
  // Roles this person may give as a preset
  const givableRoles = ASSIGNABLE_ROLES.filter(
    (r) => !whyCantGive(giver, r, effectivePermissions(r)),
  );

  const reset = () => {
    setEmails([]);
    setDraft('');
    setRole('RECRUITER');
    setPermissions(effectivePermissions('RECRUITER'));
    setTitle('');
    setMessage('');
    setResult(null);
    setPerPerson({});
    setShowPerPerson(false);
  };
  const close = () => {
    reset();
    onClose();
  };

  const add = (text: string) => {
    const found = splitEmails(text);
    if (!found.length) return;
    setEmails((cur) => {
      const next = [...cur];
      for (const e of found) if (!next.includes(e) && next.length < MAX) next.push(e);
      if (cur.length + found.length > MAX) {
        showToast.warning(`Invite at most ${MAX} people at a time`);
      }
      return next;
    });
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['Enter', ',', ';', ' ', 'Tab'].includes(e.key) && draft.trim()) {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && !draft && emails.length) {
      setEmails((cur) => cur.slice(0, -1));
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (/[\s,;]/.test(text.trim())) {
      e.preventDefault();
      add(text);
    }
  };

  const invalid = emails.filter((e) => !EMAIL.test(e));
  const free =
    seats && seats.multiSeat && seats.limit !== null
      ? Math.max(0, seats.limit - seats.used - seats.pendingInvites)
      : null;
  const overSeats = free !== null && emails.length > free;

  const pending = useMemo(() => {
    const all = draft.trim() ? [...emails, ...splitEmails(draft)] : emails;
    return [...new Set(all)];
  }, [emails, draft]);

  const send = useMutation({
    mutationFn: () =>
      teamService.inviteMany(
        pending.map((email) => {
          const own = perPerson[email];
          return own && own !== role
            ? { email, role: own, permissions: null, title: title.trim() || null }
            : {
                email,
                role,
                permissions: differsFromPreset(role, permissions) ? permissions : null,
                title: title.trim() || null,
              };
        }),
        message.trim() || null,
      ),
    onSuccess: (res) => {
      setResult(res);
      setDraft('');
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      const sent = res.results.filter((r) => OUTCOME[r.outcome].ok).length;
      if (sent > 0) {
        showToast.success(sent === 1 ? 'Invitation sent' : `${sent} invitations sent`);
      } else {
        showToast.warning('No invitations were sent', 'See the list for why.');
      }
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'The invitations could not be sent');
    },
  });

  const canSend = pending.length > 0 && invalid.length === 0 && !send.isPending;

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      size="lg"
      title={result ? 'Invitations' : `Invite people${companyName ? ` to ${companyName}` : ''}`}
      footer={
        result ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setResult(null)}>
              Invite more people
            </Button>
            <Button onClick={close}>Done</Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button onClick={() => send.mutate()} disabled={!canSend} isLoading={send.isPending}>
              <Send className="mr-1.5 h-4 w-4" />
              {pending.length > 1 ? `Send ${pending.length} invitations` : 'Send invitation'}
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {result.results.map((r) => {
            const o = OUTCOME[r.outcome];
            return (
              <li key={r.email} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex min-w-0 items-center gap-2">
                  {o.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text)]">{r.email}</p>
                    <p className="text-xs text-[var(--text-muted)]">{o.label}</p>
                    {r.warning && (
                      <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-700">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        {WARNING[r.warning]}
                      </p>
                    )}
                  </div>
                </div>
                {r.inviteUrl && (
                  <Button size="sm" variant="outline" onClick={() => copy(r.inviteUrl!)}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy link
                  </Button>
                )}
              </li>
            );
          })}
          <li className="flex items-start gap-2 bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-muted)]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Each link works once, for the address it was sent to, for 7 days. Only share it with
            that person.
          </li>
        </ul>
      ) : (
        <div className="space-y-5">
          {seats && <SeatMeter seats={seats} />}
          <div>
            <label
              htmlFor="invite-emails"
              className="mb-1.5 block text-sm font-medium text-[var(--text)]"
            >
              Email addresses <span className="text-[var(--error)]">*</span>
            </label>
            <div className="focus-within:border-primary focus-within:ring-primary/20 flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 focus-within:ring-2">
              {emails.map((e) => (
                <span
                  key={e}
                  className={
                    EMAIL.test(e)
                      ? 'inline-flex items-center gap-1 rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-xs text-[var(--text)]'
                      : 'inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800'
                  }
                >
                  <Mail className="h-3 w-3" />
                  {e}
                  <button
                    type="button"
                    onClick={() => setEmails((cur) => cur.filter((x) => x !== e))}
                    aria-label={`Remove ${e}`}
                    className="rounded-full p-0.5 hover:bg-black/10"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                id="invite-emails"
                type="email"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBlur={() => draft.trim() && add(draft)}
                placeholder={emails.length ? 'Add another…' : 'name@yourcompany.com, …'}
                className="min-w-[180px] flex-1 border-0 bg-transparent px-1 py-1 text-sm outline-none"
                autoComplete="off"
              />
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Paste a list or press Enter after each address. Up to {MAX} at a time; everyone gets
              the access below unless you give someone a different role.
            </p>
            {invalid.length > 0 && (
              <p className="mt-1 text-xs text-[var(--error)]">
                Fix or remove: {invalid.join(', ')}
              </p>
            )}
            {overSeats && (
              <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {free === 0
                  ? "All seats on the company's plan are taken (open invitations count)."
                  : `Only ${free} seat${free === 1 ? '' : 's'} left on the company's plan (open invitations count).`}{' '}
                Withdraw an invitation, remove a member or add seats to the plan.
              </p>
            )}
          </div>

          <TeamPermissionPicker
            role={role}
            permissions={permissions}
            giver={giver}
            onChange={(next) => {
              setRole(next.role);
              setPermissions(next.permissions);
            }}
          />

          {pending.length > 1 && (
            <div className="rounded-xl border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowPerPerson((v) => !v)}
                aria-expanded={showPerPerson}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm"
              >
                <span className="font-medium text-[var(--text)]">A different role for someone</span>
                <span className="text-xs text-[var(--text-muted)]">
                  {Object.keys(perPerson).filter(
                    (e) => pending.includes(e) && perPerson[e] !== role,
                  ).length || 'None'}{' '}
                  changed
                </span>
              </button>
              {showPerPerson && (
                <ul className="space-y-2 border-t border-[var(--border)] px-4 py-3">
                  {pending.map((email) => (
                    <li key={email} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm text-[var(--text)]">{email}</span>
                      <select
                        aria-label={`Role for ${email}`}
                        value={perPerson[email] ?? role}
                        onChange={(e) =>
                          setPerPerson((cur) => ({
                            ...cur,
                            [email]: e.target.value as AssignableTeamRole,
                          }))
                        }
                        className="focus:border-primary rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 text-sm"
                      >
                        {givableRoles.map((r) => (
                          <option key={r} value={r}>
                            {r === role
                              ? `${ROLE_LABEL[r]} (as above${differsFromPreset(role, permissions) ? ', adjusted' : ''})`
                              : ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    </li>
                  ))}
                  <li className="text-xs text-[var(--text-muted)]">
                    A different role comes with its preset permissions; adjust them on the team page
                    once they join.
                  </li>
                </ul>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Job title (optional)"
              placeholder="e.g. Talent Acquisition Lead"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              helperText="Shown on the team page and in the invitation."
            />
            <div className="flex items-end">
              <p className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                They join as <RoleBadge role={role} size="xs" />
                {differsFromPreset(role, permissions) && '(adjusted)'}
              </p>
            </div>
          </div>
          <Textarea
            label="Note in the invitation (optional)"
            placeholder="e.g. Welcome aboard! You'll be running our Pune hiring from here."
            value={message}
            maxLength={1000}
            showCount
            rows={3}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
      )}
    </Modal>
  );
}
