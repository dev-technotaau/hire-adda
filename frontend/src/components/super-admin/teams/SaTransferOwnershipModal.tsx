'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Crown, KeyRound } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import Avatar from '@/components/ui/Avatar';
import { showToast } from '@/components/ui/Toast';
import RoleBadge from '@/components/team/RoleBadge';
import { superAdminTeamsService, type SaTeamMember } from '@/services/super-admin-teams.service';
import { cn } from '@/lib/utils';
import type { ApiError } from '@/types/api';

/**
 * Hire Adda's support team moves a company to another active member: its
 * owner left or can't be reached, and the company asked. Everything about
 * the company goes with it (plan, credits, orders, invoices, billing
 * details); autopay on the previous owner's card stops. The previous owner
 * stays as an Admin or leaves the team. Needs the reason and the company's
 * name typed again.
 */
export default function SaTransferOwnershipModal({
  isOpen,
  onClose,
  companyId,
  companyName,
  ownerName,
  members,
}: {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  companyName: string;
  ownerName: string;
  members: SaTeamMember[];
}) {
  if (!isOpen) return null;
  return (
    <TransferDialog
      onClose={onClose}
      companyId={companyId}
      companyName={companyName}
      ownerName={ownerName}
      members={members}
    />
  );
}

function TransferDialog({
  onClose,
  companyId,
  companyName,
  ownerName,
  members,
}: {
  onClose: () => void;
  companyId: string;
  companyName: string;
  ownerName: string;
  members: SaTeamMember[];
}) {
  const qc = useQueryClient();
  // Only an active member with a confirmed email and a working account can own it
  const candidates = members.filter(
    (m) =>
      !m.isOwner &&
      m.userId &&
      m.status === 'ACTIVE' &&
      m.account?.active &&
      m.account.emailVerified,
  );
  const [targetId, setTargetId] = useState<string | null>(
    candidates.length === 1 ? candidates[0].userId : null,
  );
  const [reason, setReason] = useState('');
  const [keepPrevious, setKeepPrevious] = useState(true);
  const [confirm, setConfirm] = useState('');
  const target = candidates.find((c) => c.userId === targetId) ?? null;
  const typedRight = confirm.trim().toLowerCase() === companyName.trim().toLowerCase();

  const transfer = useMutation({
    mutationFn: () =>
      superAdminTeamsService.transferOwnership(companyId, {
        targetUserId: targetId!,
        reason: reason.trim(),
        keepPreviousOwner: keepPrevious,
        confirmCompanyName: confirm.trim(),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['super-admin', 'teams'] });
      showToast.success(
        `${target?.name ?? 'The member'} now owns ${companyName}`,
        res.autopayStopped
          ? "Autopay on the previous owner's payment method was switched off."
          : undefined,
      );
      onClose();
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not transferred'),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Change the owner of ${companyName}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!target || !typedRight || reason.trim().length < 10}
            isLoading={transfer.isPending}
            onClick={() => transfer.mutate()}
          >
            <KeyRound className="mr-1.5 h-4 w-4" /> Change the owner
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> Only at the company&apos;s request
          </p>
          <p className="mt-1">
            Use this when {ownerName} has left the company or can&apos;t be reached, and the company
            asked in writing. The plan, credits, orders, invoices, billing details and quotes move
            to the new owner; autopay on {ownerName}&apos;s payment method is switched off. Both are
            emailed, and the change is in the team&apos;s history and the audit log.
          </p>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-[var(--text)]">New owner</p>
          {candidates.length === 0 ? (
            <p className="rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
              No active member with a confirmed email and a working account. The company has to
              invite one first.
            </p>
          ) : (
            <ul className="max-h-64 space-y-2 overflow-y-auto" role="radiogroup">
              {candidates.map((c) => (
                <li key={c.id}>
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

        <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 h-4 w-4"
            checked={keepPrevious}
            onChange={(e) => setKeepPrevious(e.target.checked)}
          />
          <span>
            Keep {ownerName} on the team as an Admin. Untick if they&apos;ve left the company: they
            then lose access at once.
          </span>
        </label>

        <Textarea
          label="Reason (both people see it)"
          placeholder="e.g. The previous owner left Acme in September; the directors asked for Priya to take over (SUP-4821)."
          value={reason}
          maxLength={500}
          showCount
          rows={3}
          onChange={(e) => setReason(e.target.value)}
          error={reason && reason.trim().length < 10 ? 'At least 10 characters' : undefined}
        />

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
