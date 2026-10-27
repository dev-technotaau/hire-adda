'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, UserPlus, X } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { companyIdentityService } from '@/services/company-integrity.service';
import type { ApiError } from '@/types/api';
import type { IncomingJoinRequest, JoinRequestStatus } from '@/types/company-integrity';

/**
 * Requests to join this company's team (company integrity): people whose
 * company is already here asked to be added instead of creating a second
 * profile. The owner or an admin approves (a seat on the team) or declines.
 */

const STATUS: Record<
  JoinRequestStatus,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' }
> = {
  PENDING: { label: 'Waiting', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  CANCELLED: { label: 'Withdrawn', variant: 'neutral' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
};

const fmt = (v: string) =>
  new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function JoinRequestsPanel() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['company-identity', 'join-requests', 'incoming'],
    queryFn: () => companyIdentityService.incomingJoinRequests(),
    retry: false,
  });
  const [deciding, setDeciding] = useState<{
    request: IncomingJoinRequest;
    decision: 'APPROVE' | 'DECLINE';
  } | null>(null);

  // Team members without the right to decide see nothing here
  if (error || isLoading || !data) return null;
  const pending = data.filter((r) => r.status === 'PENDING');
  const decided = data.filter((r) => r.status !== 'PENDING').slice(0, 10);
  if (data.length === 0) return null;

  return (
    <section
      id="requests"
      className="rounded-xl border border-[var(--border)] bg-white p-5"
      aria-labelledby="join-requests-heading"
    >
      <div className="mb-3 flex items-center gap-2">
        <UserPlus className="text-primary h-5 w-5" />
        <h2 id="join-requests-heading" className="text-base font-semibold text-[var(--text)]">
          Requests to join your team
        </h2>
        {pending.length > 0 && (
          <Badge variant="warning" size="sm">
            {pending.length} waiting
          </Badge>
        )}
      </div>
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        These people said they work at your company and asked to be added instead of creating a
        second company profile. Approve only people you know.
      </p>
      <ul className="divide-y divide-[var(--border)]">
        {[...pending, ...decided].map((r) => {
          const name =
            `${r.requester.firstName ?? ''} ${r.requester.lastName ?? ''}`.trim() ||
            r.requester.email;
          const status = STATUS[r.status];
          return (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="font-medium text-[var(--text)]">{name}</div>
                <div className="text-sm text-[var(--text-secondary)]">{r.requester.email}</div>
                {r.message && (
                  <p className="mt-1 text-sm whitespace-pre-line text-[var(--text-secondary)] italic">
                    “{r.message}”
                  </p>
                )}
                <div className="mt-1 text-xs text-[var(--text-muted)]">
                  Asked {fmt(r.createdAt)}
                  {r.status === 'PENDING' ? ` · open until ${fmt(r.expiresAt)}` : ''}
                  {r.decisionNote ? ` · ${r.decisionNote}` : ''}
                </div>
              </div>
              {r.status === 'PENDING' ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    leftIcon={<Check className="h-4 w-4" />}
                    onClick={() => setDeciding({ request: r, decision: 'APPROVE' })}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<X className="h-4 w-4" />}
                    onClick={() => setDeciding({ request: r, decision: 'DECLINE' })}
                  >
                    Decline
                  </Button>
                </div>
              ) : (
                <Badge variant={status.variant} size="sm">
                  {status.label}
                </Badge>
              )}
            </li>
          );
        })}
      </ul>
      {deciding && (
        <DecideModal
          request={deciding.request}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
          onDone={async () => {
            setDeciding(null);
            await qc.invalidateQueries({ queryKey: ['company-identity'] });
            await qc.invalidateQueries({ queryKey: ['team'] });
          }}
        />
      )}
    </section>
  );
}

function DecideModal({
  request,
  decision,
  onClose,
  onDone,
}: {
  request: IncomingJoinRequest;
  decision: 'APPROVE' | 'DECLINE';
  onClose: () => void;
  onDone: () => void;
}) {
  const [role, setRole] = useState<'RECRUITER' | 'ADMIN'>('RECRUITER');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const approve = decision === 'APPROVE';
  const name =
    `${request.requester.firstName ?? ''} ${request.requester.lastName ?? ''}`.trim() ||
    request.requester.email;
  const submit = async () => {
    setBusy(true);
    try {
      await companyIdentityService.decideJoinRequest(request.id, {
        decision,
        ...(approve ? { role } : {}),
        note: note.trim() || undefined,
      });
      showToast.success(approve ? `${name} joined your team` : 'Request declined');
      onDone();
    } catch (err) {
      showToast.error((err as ApiError).message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={approve ? `Add ${name} to your team` : `Decline ${name}'s request`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={approve ? 'primary' : 'destructive'} isLoading={busy} onClick={submit}>
            {approve ? 'Approve' : 'Decline'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {approve && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-[var(--text)]">Their role</legend>
            {(['RECRUITER', 'ADMIN'] as const).map((r) => (
              <label key={r} className="mb-2 flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="join-role"
                  className="accent-primary mt-0.5"
                  checked={role === r}
                  onChange={() => setRole(r)}
                />
                <span>
                  <span className="font-medium text-[var(--text)]">
                    {r === 'RECRUITER' ? 'Recruiter' : 'Admin'}
                  </span>
                  <span className="block text-[var(--text-secondary)]">
                    {r === 'RECRUITER'
                      ? 'Works with your company’s plan: jobs, candidates and applications.'
                      : 'Also adds and removes team members, and answers requests like this one.'}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <Textarea
          label={approve ? 'Note (optional)' : 'Tell them why (optional)'}
          value={note}
          maxLength={500}
          showCount
          onChange={(e) => setNote(e.target.value)}
          rows={3}
        />
      </div>
    </Modal>
  );
}
