'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import TeamPermissionPicker from '@/components/team/TeamPermissionPicker';
import { superAdminTeamsService } from '@/services/super-admin-teams.service';
import {
  ALL_TEAM_PERMISSIONS,
  differsFromPreset,
  permissionLabel,
  type AssignableTeamRole,
  type TeamPermission,
  type TeamRole,
} from '@/constants/team-permissions';
import type { ApiError } from '@/types/api';

export interface SaAccessTarget {
  id: string;
  kind: 'member' | 'invitation';
  name: string;
  email: string;
  role: TeamRole;
  permissions: TeamPermission[];
  title: string | null;
}

/** Hire Adda's support team holds the owner's reach over members (never the owner's seat). */
const PLATFORM_GIVER = { isOwner: true, permissions: ALL_TEAM_PERMISSIONS };

/**
 * Change a member's (or an open invitation's) role, permissions or title as
 * Hire Adda's support team. The reason is required: it goes in the team's
 * history and the audit log, and the company's owner is told.
 */
export default function SaMemberAccessModal({
  companyId,
  target,
  onClose,
}: {
  companyId: string;
  target: SaAccessTarget | null;
  onClose: () => void;
}) {
  if (!target) return null;
  return (
    <AccessDialog
      key={`${target.kind}:${target.id}`}
      companyId={companyId}
      target={target}
      onClose={onClose}
    />
  );
}

function AccessDialog({
  companyId,
  target,
  onClose,
}: {
  companyId: string;
  target: SaAccessTarget;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const startRole: AssignableTeamRole =
    target.role === 'OWNER' ? 'ADMIN' : (target.role as AssignableTeamRole);
  const [role, setRole] = useState<AssignableTeamRole>(startRole);
  const [permissions, setPermissions] = useState<TeamPermission[]>(target.permissions);
  const [title, setTitle] = useState(target.title ?? '');
  const [reason, setReason] = useState('');

  const added = permissions.filter((p) => !target.permissions.includes(p));
  const removed = target.permissions.filter((p) => !permissions.includes(p));
  const changed =
    role !== target.role ||
    added.length > 0 ||
    removed.length > 0 ||
    (title.trim() || null) !== (target.title ?? null);

  const save = useMutation({
    mutationFn: () =>
      superAdminTeamsService.updateMember(target.id, {
        role,
        permissions: differsFromPreset(role, permissions) ? permissions : null,
        title: title.trim() || null,
        reason: reason.trim(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['super-admin', 'teams', companyId] });
      showToast.success('Access changed', "The member and the company's owner were told.");
      onClose();
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not changed'),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${target.kind === 'invitation' ? 'Invitation for' : 'Access for'} ${target.name}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => save.mutate()}
            disabled={!changed || reason.trim().length < 5}
            isLoading={save.isPending}
          >
            Save as Hire Adda support
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-[var(--text-secondary)]">{target.email}</p>
        <TeamPermissionPicker
          role={role}
          permissions={permissions}
          previous={target.permissions}
          giver={PLATFORM_GIVER}
          defaultExpanded
          onChange={(next) => {
            setRole(next.role);
            setPermissions(next.permissions);
          }}
        />
        <Input
          label="Job title"
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
        />
        {(added.length > 0 || removed.length > 0) && (
          <div className="rounded-lg bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-secondary)]">
            {added.length > 0 && (
              <p>
                <span className="font-medium text-emerald-700">Gets:</span>{' '}
                {added.map(permissionLabel).join(', ')}
              </p>
            )}
            {removed.length > 0 && (
              <p className="mt-1">
                <span className="font-medium text-red-700">Loses:</span>{' '}
                {removed.map(permissionLabel).join(', ')}
              </p>
            )}
          </div>
        )}
        <Textarea
          label="Reason (the company's owner sees it)"
          placeholder="e.g. Requested by the owner on ticket SUP-1234"
          value={reason}
          maxLength={500}
          showCount
          rows={2}
          required
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </Modal>
  );
}
