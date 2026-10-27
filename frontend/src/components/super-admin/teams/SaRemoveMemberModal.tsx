'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, UserMinus, UserPlus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Avatar from '@/components/ui/Avatar';
import { showToast } from '@/components/ui/Toast';
import RoleBadge from '@/components/team/RoleBadge';
import { superAdminTeamsService, type SaTeamMember } from '@/services/super-admin-teams.service';
import { cn } from '@/lib/utils';
import type { ApiError } from '@/types/api';

/**
 * Hire Adda's support team takes someone off a company's team and chooses
 * whether the company may add them again. Kept off (the default), the
 * company can't invite them, they can't ask to join, and nothing they had
 * waiting goes through, until the support team lifts it (Blocked tab).
 * Needs a reason; the member and the owner are told.
 */
export default function SaRemoveMemberModal({
  companyName,
  member,
  onClose,
}: {
  companyName: string;
  member: SaTeamMember | null;
  onClose: () => void;
}) {
  if (!member) return null;
  return (
    <RemoveDialog key={member.id} companyName={companyName} member={member} onClose={onClose} />
  );
}

function RemoveDialog({
  companyName,
  member,
  onClose,
}: {
  companyName: string;
  member: SaTeamMember;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [keepOff, setKeepOff] = useState(true);
  const [reason, setReason] = useState('');
  const choices: Array<{ keepOff: boolean; icon: LucideIcon; title: string; body: string }> = [
    {
      keepOff: true,
      icon: Ban,
      title: 'Keep them off this team',
      body: `${companyName} can't invite them again, and their requests to join are refused, until Hire Adda lifts this on the Blocked tab.`,
    },
    {
      keepOff: false,
      icon: UserPlus,
      title: 'The company may add them again',
      body: 'Only this seat ends: the company can invite them again later.',
    },
  ];

  const remove = useMutation({
    mutationFn: () => superAdminTeamsService.forceRevoke(member.id, reason.trim(), keepOff),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['super-admin', 'teams'] });
      showToast.success(
        `${member.name} was removed from the team`,
        keepOff
          ? `They're kept off ${companyName}'s team. They and the owner were told.`
          : 'The company can invite them again. They and the owner were told.',
      );
      onClose();
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not removed'),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Remove ${member.name} from ${companyName}'s team`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={reason.trim().length < 5}
            isLoading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            <UserMinus className="mr-1.5 h-4 w-4" /> Remove
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-secondary)] p-3">
          <Avatar
            src={member.avatar}
            firstName={member.name.split(' ')[0]}
            lastName={member.name.split(' ').slice(1).join(' ')}
            size="sm"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-[var(--text)]">
              {member.name}
            </span>
            <span className="block truncate text-xs text-[var(--text-muted)]">
              {member.email}
              {member.title ? ` · ${member.title}` : ''}
            </span>
          </span>
          <RoleBadge role={member.role} size="xs" />
        </div>

        <p className="text-sm text-[var(--text-secondary)]">
          They lose access to {companyName} at once. Their account stays theirs and the jobs they
          posted stay with the company.
        </p>

        <div>
          <p className="mb-2 text-sm font-medium text-[var(--text)]">Afterwards</p>
          <div className="space-y-2" role="radiogroup" aria-label="Afterwards">
            {choices.map((c) => {
              const Icon = c.icon;
              const picked = c.keepOff === keepOff;
              return (
                <button
                  key={c.title}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  onClick={() => setKeepOff(c.keepOff)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                    picked
                      ? 'border-primary bg-primary/5 ring-primary/20 ring-2'
                      : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon
                    className={cn(
                      'mt-0.5 h-4 w-4 shrink-0',
                      picked ? 'text-primary' : 'text-[var(--text-muted)]',
                    )}
                  />
                  <span>
                    <span className="block text-sm font-medium text-[var(--text)]">{c.title}</span>
                    <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{c.body}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Textarea
          label="Reason (they and the company's owner see it)"
          placeholder="e.g. Contacted candidates outside Hire Adda after a warning (SUP-4821)."
          value={reason}
          maxLength={500}
          showCount
          rows={3}
          onChange={(e) => setReason(e.target.value)}
          error={reason && reason.trim().length < 5 ? 'At least 5 characters' : undefined}
        />
      </div>
    </Modal>
  );
}
