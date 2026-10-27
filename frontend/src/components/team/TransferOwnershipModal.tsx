'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Crown, KeyRound } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Avatar from '@/components/ui/Avatar';
import { showToast } from '@/components/ui/Toast';
import RoleBadge from '@/components/team/RoleBadge';
import { teamService } from '@/services/team.service';
import { TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import { cn } from '@/lib/utils';
import type { TeamRole } from '@/constants/team-permissions';
import type { ApiError } from '@/types/api';

export interface HandoverCandidate {
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  role: TeamRole;
  title: string | null;
}

/**
 * The owner hands the company to an active member: everything about the
 * company goes with it (its plan, credits, orders, invoices and billing
 * details); the owner stays on the team as an Admin. Confirmed by typing
 * the company's name.
 */
export default function TransferOwnershipModal({
  isOpen,
  onClose,
  companyName,
  candidates,
  preselectedUserId,
}: {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  candidates: HandoverCandidate[];
  preselectedUserId?: string | null;
}) {
  if (!isOpen) return null;
  return (
    <TransferDialog
      key={preselectedUserId ?? 'any'}
      onClose={onClose}
      companyName={companyName}
      candidates={candidates}
      preselectedUserId={preselectedUserId}
    />
  );
}

function TransferDialog({
  onClose,
  companyName,
  candidates,
  preselectedUserId,
}: {
  onClose: () => void;
  companyName: string;
  candidates: HandoverCandidate[];
  preselectedUserId?: string | null;
}) {
  const qc = useQueryClient();
  const [targetId, setTargetId] = useState<string | null>(
    preselectedUserId ?? (candidates.length === 1 ? candidates[0].userId : null),
  );
  const [confirm, setConfirm] = useState('');
  const target = candidates.find((c) => c.userId === targetId) ?? null;
  const typedRight = confirm.trim().toLowerCase() === companyName.trim().toLowerCase();

  const transfer = useMutation({
    mutationFn: () => teamService.transferOwnership(targetId!, confirm.trim()),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      qc.invalidateQueries({ queryKey: ['billing'] });
      qc.invalidateQueries({ queryKey: ['employers'] });
      showToast.success(
        `${target?.name ?? 'They'} now own${target ? 's' : ''} ${companyName}`,
        res.autopayStopped
          ? 'Autopay on your payment method was switched off. You stay on the team as an Admin.'
          : 'You stay on the team as an Admin.',
      );
      onClose();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'The company was not handed over');
    },
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Hand ${companyName} over`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!target || !typedRight}
            isLoading={transfer.isPending}
            onClick={() => transfer.mutate()}
          >
            <KeyRound className="mr-1.5 h-4 w-4" />
            Hand over the company
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> What happens
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              The new owner holds every permission, including the team, billing and handing the
              company on.
            </li>
            <li>
              The company&apos;s plan, credits, orders, invoices, billing details and quotes move to
              their account.
            </li>
            <li>
              Autopay set up with your payment method is switched off (your saved cards stay yours);
              the new owner renews or sets up their own.
            </li>
            <li>You stay on the team as an Admin. Only the new owner can hand the company back.</li>
          </ul>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-[var(--text)]">New owner</p>
          {candidates.length === 0 ? (
            <p className="rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
              Only an active member with a confirmed email can own the company. Invite someone
              first.
            </p>
          ) : (
            <ul className="max-h-64 space-y-2 overflow-y-auto" role="radiogroup">
              {candidates.map((c) => (
                <li key={c.userId}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={c.userId === targetId}
                    onClick={() => setTargetId(c.userId)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                      c.userId === targetId
                        ? 'border-primary bg-primary/5 ring-primary/20 ring-2'
                        : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    <Avatar
                      src={c.avatar}
                      firstName={c.name.split(' ')[0]}
                      lastName={c.name.split(' ').slice(1).join(' ')}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[var(--text)]">
                        {c.name}
                      </span>
                      <span className="block truncate text-xs text-[var(--text-muted)]">
                        {c.email}
                        {c.title ? ` · ${c.title}` : ''}
                      </span>
                    </span>
                    <RoleBadge role={c.role} size="xs" />
                    {c.userId === targetId && <Crown className="h-4 w-4 text-amber-500" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Input
          label={`Type ${companyName} to confirm`}
          placeholder={companyName}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
          error={confirm && !typedRight ? "That's not the company's name as shown" : undefined}
        />
      </div>
    </Modal>
  );
}
