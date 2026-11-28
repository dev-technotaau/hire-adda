'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Headphones, Loader2, Search, XCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  assistedHiringService,
  type AssistedHiringStatus,
  type AssistedQueueItem,
} from '@/services/assisted-hiring.service';
import type { ApiError } from '@/types/api';
import type { DeskRow } from '@/types/candidate-data';

/** Requests a shortlist can still grow on (backend LIVE_STATUSES) */
const LIVE: AssistedHiringStatus[] = ['PENDING', 'CALL_SCHEDULED', 'IN_PROGRESS', 'DELIVERED'];

const STATUS_LABEL: Record<AssistedHiringStatus, string> = {
  PENDING: 'Waiting for the call',
  CALL_SCHEDULED: 'Call booked',
  IN_PROGRESS: 'Sourcing',
  DELIVERED: 'Delivered',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

type Outcome = { name: string; ok: boolean; note: string };

/** What a refused addition means, from the shortlist's own rules. */
function refusal(err: unknown): { note: string; stop: boolean } {
  const e = err as Partial<ApiError> | undefined;
  switch (e?.code) {
    case 'ALREADY_ADDED':
      return { note: 'Already on the shortlist', stop: false };
    case 'CANDIDATE_BLOCKED_COMPANY':
      return { note: 'Has asked not to be shown to this company', stop: false };
    case 'PROFILE_CAP_REACHED':
      return { note: e.message ?? 'The shortlist is full', stop: true };
    default:
      if (e?.statusCode === 404)
        return { note: 'Not available (account closed or suspended)', stop: false };
      if (e?.statusCode === 403) return { note: 'You can’t add to shortlists', stop: true };
      return { note: e?.message ?? 'Couldn’t be added', stop: false };
  }
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  candidates: DeskRow[];
  /** The candidates now on the shortlist (to untick them) */
  onAdded: (userIds: string[]) => void;
}

/**
 * Hand ticked candidates to an Assisted Hiring request: each is added to its
 * shortlist (as Hire Adda candidates, through the request's own rules: the
 * cap, duplicates, companies a candidate blocked), on one of its roles (27
 * Nov 2026: a request hires for one or more; the API needs the role when
 * there are several). The employer sees them only when the specialist
 * delivers.
 */
export default function AssistedHiringModal({ isOpen, onClose, candidates, onAdded }: Props) {
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<AssistedQueueItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['candidate-data', 'assisted-requests', q.trim()],
    queryFn: () =>
      assistedHiringService.superAdmin.list({
        view: 'all',
        q: q.trim() || undefined,
        sort: 'newest',
        limit: 50,
      }),
    enabled: isOpen,
    staleTime: 30_000,
  });
  const requests = (data?.items ?? []).filter((r) => LIVE.includes(r.status));

  // The chosen request's roles, with how full each is
  const { data: detail, isLoading: rolesLoading } = useQuery({
    queryKey: ['candidate-data', 'assisted-request', chosen?.id],
    queryFn: () => assistedHiringService.superAdmin.detail(chosen!.id),
    enabled: isOpen && Boolean(chosen),
    staleTime: 30_000,
  });
  const roles = detail?.roles ?? [];
  const [pickedRole, setPickedRole] = useState('');
  const roomOf = (r: (typeof roles)[number]) =>
    r.progress.cap - r.progress.delivered - r.progress.waiting;
  // The role picked, else the first with room
  const roleId =
    roles.find((r) => r.id === pickedRole)?.id ??
    roles.find((r) => roomOf(r) > 0)?.id ??
    roles[0]?.id ??
    '';
  const role = roles.find((r) => r.id === roleId);

  const close = () => {
    setChosen(null);
    setPickedRole('');
    setOutcomes(null);
    setQ('');
    onClose();
  };

  const add = async () => {
    if (!chosen) return;
    setAdding(true);
    const results: Outcome[] = [];
    const added: string[] = [];
    try {
      for (const c of candidates) {
        const name = c.name ?? 'Candidate';
        try {
          await assistedHiringService.superAdmin.addProfile(chosen.id, {
            candidateUserId: c.userId,
            ...(roleId ? { roleId } : {}),
          });
          results.push({ name, ok: true, note: 'Added' });
          added.push(c.userId);
        } catch (err) {
          const { note, stop } = refusal(err);
          results.push({ name, ok: false, note });
          if (stop) {
            const rest = candidates.slice(candidates.indexOf(c) + 1);
            for (const r of rest) {
              results.push({ name: r.name ?? 'Candidate', ok: false, note: 'Not tried: ' + note });
            }
            break;
          }
        }
      }
    } finally {
      setAdding(false);
    }
    setOutcomes(results);
    if (added.length) {
      onAdded(added);
      showToast.success(
        `${added.length} candidate${added.length === 1 ? '' : 's'} added to ${chosen.reference ?? 'the request'}’s shortlist${role && roles.length > 1 ? ` for ${role.title || 'the role'}` : ''}.`,
      );
    } else {
      showToast.error('No candidate was added. See why in the list.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Add to an Assisted Hiring shortlist"
      size="lg"
      footer={
        outcomes ? (
          <div className="flex w-full items-center justify-between gap-2">
            {chosen && (
              <Link
                href={`/super-admin/assisted-hiring/${chosen.id}`}
                target="_blank"
                className="text-primary text-sm hover:underline"
              >
                Open the request
              </Link>
            )}
            <Button onClick={close}>Done</Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close} disabled={adding}>
              Cancel
            </Button>
            <Button
              onClick={() => void add()}
              isLoading={adding}
              disabled={
                !chosen ||
                adding ||
                !candidates.length ||
                rolesLoading ||
                (roles.length > 1 && !roleId)
              }
              leftIcon={<Headphones className="h-4 w-4" />}
            >
              Add {candidates.length} candidate{candidates.length === 1 ? '' : 's'}
            </Button>
          </div>
        )
      }
    >
      {outcomes ? (
        <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
          {outcomes.map((o, i) => (
            <li key={`${o.name}-${i}`} className="flex items-start gap-2">
              {o.ok ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 flex-none text-green-600"
                  aria-hidden="true"
                />
              ) : (
                <XCircle
                  className="mt-0.5 h-4 w-4 flex-none text-[var(--text-muted)]"
                  aria-hidden="true"
                />
              )}
              <span>
                <span className="font-medium text-[var(--text)]">{o.name}</span>
                <span className="text-[var(--text-muted)]"> · {o.note}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text-muted)]">
            The {candidates.length} ticked candidate{candidates.length === 1 ? '' : 's'} go on the
            request’s shortlist. The employer sees them only when the shortlist is delivered.
          </p>
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a request: reference, role or company"
            leftIcon={<Search className="h-4 w-4" />}
            aria-label="Find a request"
          />
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {isLoading ? (
              <p className="flex items-center gap-2 py-6 text-sm text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading requests…
              </p>
            ) : isError ? (
              <p className="py-6 text-sm text-[var(--error)]">The requests couldn’t be loaded.</p>
            ) : requests.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                No open request{q.trim() ? ' matches' : ' at the moment'}.
              </p>
            ) : (
              requests.map((r) => (
                <label
                  key={r.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                    chosen?.id === r.id
                      ? 'border-[var(--primary)] bg-blue-50/50'
                      : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="assisted-request"
                    checked={chosen?.id === r.id}
                    onChange={() => {
                      setChosen(r);
                      setPickedRole('');
                    }}
                    className="mt-1"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {r.roleTitle ?? 'Role to be confirmed'}
                      </span>
                      <Badge variant="neutral" size="sm">
                        {STATUS_LABEL[r.status]}
                      </Badge>
                    </span>
                    <span className="block text-xs text-[var(--text-muted)]">
                      {[
                        r.reference,
                        r.company?.name,
                        (r.rolesCount ?? 1) > 1 ? `${r.rolesCount} roles` : null,
                        `${r.matchedCount} on the shortlist`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </label>
              ))
            )}
          </div>
          {chosen && roles.length > 1 && (
            <div className="max-w-md">
              <Select
                label="For the role"
                value={roleId}
                onChange={(v) => setPickedRole(v)}
                clearable={false}
                options={roles.map((x) => ({
                  value: x.id,
                  label: `${x.title || 'Role'} · ${x.progress.delivered + x.progress.waiting} of ${x.progress.cap}`,
                }))}
              />
              {role && roomOf(role) < candidates.length && (
                <p className="mt-1 text-xs text-amber-700">
                  {role.title || 'This role'} has room for {Math.max(0, roomOf(role))} more: the
                  rest won’t be added.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
