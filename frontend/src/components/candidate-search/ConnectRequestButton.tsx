'use client';

/**
 * Asking an anonymous candidate to connect (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md EP4, §9.4). Stands where the
 * Unlock button would: nothing is spent when asking; if the candidate
 * accepts, the company sees who they are and their contact is unlocked as
 * usual from its plan. A decline spends nothing, and the company can ask
 * again 30 days after it (backend anonymous-profile.service.ts).
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Handshake, Lock, Undo2, XCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { useTeamContext } from '@/hooks/use-team-context';
import { QUERY_KEYS } from '@/constants/config';
import { employerService } from '@/services/employer.service';
import { jobService } from '@/services/job.service';
import type { ApiError } from '@/types/api';
import type { ConnectStatus } from '@/types/anonymous-profile';

const MESSAGE_MAX = 500;

interface ConnectRequestButtonProps {
  /** The candidate's user id (or profile id) */
  candidateId: string;
  /** The stand-in shown for them ("Senior Data Analyst · 6 years · Pune") */
  label?: string | null;
  /** The company's request so far, from the row (null: none) */
  status?: ConnectStatus | null;
  /** A small inline button for cards and toolbars */
  compact?: boolean;
  className?: string;
  /** The job to suggest in the request */
  defaultJobId?: string | null;
  onChange?: (status: ConnectStatus | null) => void;
}

export default function ConnectRequestButton({
  candidateId,
  label,
  status: initial = null,
  compact = false,
  className = '',
  defaultJobId = null,
  onChange,
}: ConnectRequestButtonProps) {
  // Asking spends the company's unlock when they accept: the Unlock permission
  const canAsk = useTeamContext().can('candidates.unlock');
  const [status, setStatus] = useState<ConnectStatus | null>(initial);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [jobId, setJobId] = useState<string>(defaultJobId ?? '');
  const [busy, setBusy] = useState(false);

  const { data: jobsData } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 'connect-picker'],
    queryFn: () => jobService.getMyJobs(1, 100, 'OPEN'),
    enabled: open,
    staleTime: 60_000,
  });
  // The request shows the company's name, so a confidential job can't go with
  // it (the server leaves one out too)
  const jobs = (jobsData?.data?.items ?? []).filter((j) => !j.isConfidential);

  const settle = (next: ConnectStatus | null) => {
    setStatus(next);
    onChange?.(next);
  };

  async function send() {
    setBusy(true);
    try {
      const res = await employerService.requestConnect(candidateId, {
        message,
        jobId: jobId || undefined,
      });
      settle(res.status);
      setOpen(false);
      setMessage('');
      showToast.success(
        res.status === 'ACCEPTED'
          ? 'They already accepted your company’s request'
          : 'Request sent. We’ll tell you when they answer.',
      );
    } catch (err) {
      const e = err as unknown as ApiError;
      if (e?.code === 'NOT_ANONYMOUS') {
        setOpen(false);
        showToast.info('You can already see this candidate. Refresh to unlock them as usual.');
        return;
      }
      showToast.error(e?.message || 'Couldn’t send the request');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    try {
      await employerService.withdrawConnect(candidateId);
      settle('WITHDRAWN');
      showToast.success('Request withdrawn');
    } catch (err) {
      const e = err as unknown as ApiError;
      showToast.error(e?.message || 'Couldn’t withdraw the request');
    } finally {
      setBusy(false);
    }
  }

  if (!canAsk) {
    return (
      <Tooltip
        inline={compact}
        content="Asking an anonymous candidate to connect uses a CV unlock when they accept, and your role doesn't include unlocking contacts. Ask the company's owner or an admin."
      >
        <span className={className}>
          <Button
            variant="outline"
            size="sm"
            className={compact ? 'whitespace-nowrap' : 'w-full whitespace-nowrap'}
            disabled
          >
            <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" aria-hidden="true" /> Connect not in your
            role
          </Button>
        </span>
      </Tooltip>
    );
  }

  if (status === 'PENDING') {
    return (
      <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
        <Tooltip inline content="They’ll see your company’s name and your message, and decide.">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-amber-800 ring-1 ring-amber-200">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Request sent
          </span>
        </Tooltip>
        <Button
          variant="ghost"
          size="sm"
          className="whitespace-nowrap"
          onClick={() => void withdraw()}
          isLoading={busy}
          disabled={busy}
          tooltip="Take the request back"
        >
          <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Withdraw
        </Button>
      </span>
    );
  }

  if (status === 'ACCEPTED') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-green-900 ${className}`}
      >
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Accepted
      </span>
    );
  }

  const declined = status === 'DECLINED';

  return (
    <span className={compact ? `inline-flex items-center gap-2 ${className}` : className}>
      {declined && (
        <Tooltip
          inline
          content="They declined your company’s request. Nothing was spent. You can ask again 30 days after their answer."
        >
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-[var(--text-secondary)] ring-1 ring-[var(--border)]">
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Declined
          </span>
        </Tooltip>
      )}
      {!(declined && compact) && (
        <Button
          variant={declined ? 'outline' : 'primary'}
          size="sm"
          className={compact ? 'whitespace-nowrap' : 'w-full whitespace-nowrap'}
          onClick={() => setOpen(true)}
          tooltip={
            declined
              ? 'Ask again (30 days after they declined)'
              : 'They’re anonymous: ask to see who they are. Nothing is spent unless they accept.'
          }
        >
          <Handshake className="mr-1.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
          {declined ? 'Ask again' : compact ? 'Ask to connect' : 'Request to connect'}
        </Button>
      )}
      {!compact && !declined && (
        <span className="mt-1.5 block text-center text-xs text-[var(--text-muted)]">
          Free to ask · 1 CV unlock if they accept
        </span>
      )}

      <Modal
        isOpen={open}
        onClose={() => (busy ? undefined : setOpen(false))}
        title="Ask to connect"
        size="md"
        trackForm="employer_connect_request"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void send()} isLoading={busy} disabled={busy}>
              Send request
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            {label ? <strong className="text-[var(--text)]">{label}</strong> : 'This candidate'}{' '}
            keeps their name, photo, current company and contact details private. They’ll see your
            company’s name and your message, and decide.
          </p>
          <ul className="space-y-1 text-sm text-[var(--text-secondary)]">
            <li>• Asking is free.</li>
            <li>
              • If they accept, you see who they are and their contact is unlocked as usual (1 CV
              unlock, or none on an unlimited plan).
            </li>
            <li>• If they decline, nothing is spent and they stay anonymous to you.</li>
          </ul>
          {jobs.length > 0 && (
            <Select
              label="About a job (optional)"
              value={jobId}
              onChange={(v) => setJobId(v)}
              options={[
                { value: '', label: 'No particular job' },
                ...jobs.map((j) => ({ value: j.id, label: j.title })),
              ]}
            />
          )}
          <Textarea
            label="Message (optional)"
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
            maxLength={MESSAGE_MAX}
            showCount
            rows={4}
            placeholder="Why you’d like to talk: the role, the team, what caught your eye."
          />
        </div>
      </Modal>
    </span>
  );
}
