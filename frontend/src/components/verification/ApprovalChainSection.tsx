'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Plus, Trash2, Users } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { promptDialog } from '@/components/ui/dialog-service';
import { verificationService } from '@/services/verification.service';
import IntegrityApprovalOptions, {
  type IntegrityApproval,
} from '@/components/verification/IntegrityApprovalOptions';
import { useAuthStore } from '@/store/auth.store';
import { formatDate } from '@/lib/utils';
import { REGISTRY_FLAG_CODES } from '@/types/company-integrity';
import type { VerificationDetail } from '@/types/verification';
import type { ApiError } from '@/types/api';

const MAX_LEVELS = 5;

const personName = (p: { firstName: string | null; lastName: string | null; email: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email;

/**
 * A request's approval chain: approval by several admins in turn instead of
 * one reviewer. While a chain is open the request can only be approved level
 * by level (it can still be rejected or returned for changes by anyone).
 */
export default function ApprovalChainSection({
  detail,
  canDecide,
  onChanged,
}: {
  detail: VerificationDetail;
  canDecide: boolean;
  onChanged: () => void;
}) {
  const viewer = useAuthStore((s) => s.user);
  const request = detail.request;
  const steps = [...detail.chain].sort((a, b) => a.level - b.level);
  const pending = request.status === 'PENDING';
  const current = steps.find((s) => !s.approvedAt);
  const inProgress = steps.some((s) => s.approvedAt);
  // Once a level has approved, only a super-admin may change or remove the chain
  const canEditChain = pending && canDecide && (!inProgress || viewer?.role === 'SUPER_ADMIN');

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);

  const approversQuery = useQuery({
    queryKey: ['verifications', 'approvers', request.id],
    queryFn: () => verificationService.getEligibleApprovers(request.id),
    enabled: editing,
  });
  const approvers = approversQuery.data?.data?.approvers ?? [];

  const fail = (err: unknown, fallback: string) =>
    showToast.error((err as ApiError)?.message || fallback);

  const saveMutation = useMutation({
    mutationFn: () =>
      verificationService.setApprovalChain(
        request.id,
        draft.map((approverId, i) => ({ level: i + 1, approverId })),
      ),
    onSuccess: () => {
      showToast.success('Approval chain saved');
      setEditing(false);
      onChanged();
    },
    onError: (err) => fail(err, 'Failed to save the approval chain'),
  });

  const clearMutation = useMutation({
    mutationFn: () => verificationService.clearApprovalChain(request.id),
    onSuccess: () => {
      showToast.success('Approval chain removed');
      onChanged();
    },
    onError: (err) => fail(err, 'Failed to remove the approval chain'),
  });

  // The last level verifies the company: company integrity applies to it
  const [integrity, setIntegrity] = useState<IntegrityApproval | null>(null);
  // The API refused the approval over a GST registry red flag (its message)
  const [registryFlag, setRegistryFlag] = useState<string | null>(null);
  const approveMutation = useMutation({
    mutationFn: (comments?: string) =>
      verificationService.approveAtLevel(
        request.id,
        comments,
        integrity
          ? {
              integrityConfirmed: integrity.integrityConfirmed,
              mergeUnclaimedIds: integrity.mergeUnclaimedIds,
              ...(integrity.registryOverride
                ? {
                    registryOverride: true,
                    registryOverrideNote: integrity.registryOverrideNote,
                  }
                : {}),
            }
          : {},
      ),
    onSuccess: () => {
      showToast.success(
        steps.length > 0 && current && current.level === steps[steps.length - 1].level
          ? 'Approved: the last level is done'
          : 'Your level is approved',
      );
      onChanged();
    },
    onError: (err) => {
      const code = (err as unknown as ApiError).code;
      if (code && REGISTRY_FLAG_CODES.includes(code)) {
        setRegistryFlag((err as unknown as ApiError).message);
      }
      fail(err, 'Failed to approve this level');
    },
  });

  const startEditing = () => {
    setDraft(steps.length > 0 ? steps.map((s) => s.approverId) : ['', '']);
    setEditing(true);
  };

  const draftValid =
    draft.length > 0 && draft.every(Boolean) && new Set(draft).size === draft.length;

  if (!pending && steps.length === 0) return null;

  if (editing) {
    return (
      <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Each level approves in turn; the last approval decides the request. Choose a different
          admin for each level.
        </p>
        {approversQuery.isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading admins…</p>
        ) : (
          draft.map((approverId, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <Select
                  label={`Level ${i + 1}`}
                  options={[
                    { value: '', label: 'Choose an approver' },
                    ...approvers.map((a) => ({
                      value: a.id,
                      label: `${personName(a)}${a.role === 'SUPER_ADMIN' ? ' (super-admin)' : ''}`,
                    })),
                  ]}
                  value={approverId}
                  onChange={(val) => setDraft((d) => d.map((v, j) => (j === i ? val : v)))}
                />
              </div>
              {draft.length > 1 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove level ${i + 1}`}
                  tooltip="Remove this level"
                  onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))
        )}
        {draft.length > 0 &&
          new Set(draft.filter(Boolean)).size !== draft.filter(Boolean).length && (
            <p className="text-sm text-[var(--error)]">Each level needs a different approver.</p>
          )}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            disabled={draft.length >= MAX_LEVELS}
            onClick={() => setDraft((d) => [...d, ''])}
            tooltip="Add another approval level"
          >
            Add level
          </Button>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              isLoading={saveMutation.isPending}
              disabled={!draftValid}
              onClick={() => saveMutation.mutate()}
              tooltip="Save the approval chain"
            >
              Save chain
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (steps.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-muted)]">
          One reviewer decides this request. Add an approval chain to require several admins to
          approve it in turn.
        </p>
        {canEditChain && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Users className="h-3.5 w-3.5" />}
            onClick={startEditing}
            tooltip="Require several admins to approve"
          >
            Add approval chain
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {steps.map((step) => {
          const isCurrent = pending && current?.level === step.level;
          return (
            <li
              key={step.level}
              className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--border)] p-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-[var(--text)]">
                  Level {step.level}: {step.approver ? personName(step.approver) : 'Unknown admin'}
                </p>
                {step.approvedAt && (
                  <p className="text-xs text-[var(--text-muted)]">
                    Approved {formatDate(step.approvedAt, 'MMM dd, yyyy, h:mm a')}
                  </p>
                )}
                {step.comments && (
                  <p className="mt-1 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                    {step.comments}
                  </p>
                )}
              </div>
              {step.approvedAt ? (
                <Badge variant="success" size="sm">
                  <CheckCircle2 className="mr-1 h-3 w-3" /> Approved
                </Badge>
              ) : isCurrent ? (
                <Badge variant="warning" size="sm">
                  <Clock className="mr-1 h-3 w-3" /> Waiting
                </Badge>
              ) : (
                <Badge variant="neutral" size="sm">
                  {pending ? 'Next' : 'Not reached'}
                </Badge>
              )}
            </li>
          );
        })}
      </ol>
      {pending &&
        current &&
        current.approverId === viewer?.id &&
        canDecide &&
        current.level === steps[steps.length - 1].level &&
        detail.user.role === 'EMPLOYER' && (
          <IntegrityApprovalOptions
            requestId={request.id}
            serverRegistryFlag={registryFlag}
            onChange={setIntegrity}
          />
        )}
      {pending && (
        <div className="flex flex-wrap gap-2">
          {current && current.approverId === viewer?.id && canDecide && (
            <Button
              size="sm"
              isLoading={approveMutation.isPending}
              disabled={Boolean(
                current.level === steps[steps.length - 1].level &&
                (integrity?.blocked ||
                  integrity?.needsConfirmation ||
                  integrity?.needsRegistryOverride),
              )}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              tooltip="Approve your level of the chain"
              onClick={async () => {
                const comments = await promptDialog({
                  title: `Approve level ${current.level}`,
                  label: 'Comments (optional):',
                });
                // null: the dialog was cancelled
                if (comments !== null) approveMutation.mutate(comments.trim() || undefined);
              }}
            >
              Approve level {current.level}
            </Button>
          )}
          {canEditChain && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={startEditing}
                tooltip="Change the levels"
              >
                Change chain
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isLoading={clearMutation.isPending}
                onClick={() => clearMutation.mutate()}
                tooltip="Go back to a single reviewer deciding"
              >
                Remove chain
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
