'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import TeamPermissionPicker, { type AccessGiver } from '@/components/team/TeamPermissionPicker';
import { teamService } from '@/services/team.service';
import { TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import {
  differsFromPreset,
  permissionLabel,
  type AssignableTeamRole,
  type TeamPermission,
  type TeamRole,
} from '@/constants/team-permissions';
import type { ApiError } from '@/types/api';

export interface AccessTarget {
  /** The seat's id */
  id: string;
  kind: 'member' | 'invitation';
  name: string;
  email: string;
  role: TeamRole;
  permissions: TeamPermission[];
  title: string | null;
}

/**
 * Change what someone on the team (or an open invitation) may do: their
 * role, the exact permissions and their job title. They're told by email
 * and in the app when their access changes.
 */
export default function EditAccessModal({
  target,
  onClose,
  giver,
}: {
  target: AccessTarget | null;
  onClose: () => void;
  giver: AccessGiver;
}) {
  if (!target) return null;
  // A fresh form for each person
  return (
    <EditAccessDialog
      key={`${target.kind}:${target.id}`}
      target={target}
      onClose={onClose}
      giver={giver}
    />
  );
}

function EditAccessDialog({
  target,
  onClose,
  giver,
}: {
  target: AccessTarget;
  onClose: () => void;
  giver: AccessGiver;
}) {
  const qc = useQueryClient();
  const startRole: AssignableTeamRole =
    target.role !== 'OWNER' ? (target.role as AssignableTeamRole) : 'ADMIN';
  const [role, setRole] = useState<AssignableTeamRole>(startRole);
  const [permissions, setPermissions] = useState<TeamPermission[]>(target.permissions);
  const [title, setTitle] = useState(target.title ?? '');

  const before = target.permissions;
  const added = permissions.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !permissions.includes(p));
  const roleChanged = role !== target.role;
  const titleChanged = (title.trim() || null) !== (target.title ?? null);
  const changed = roleChanged || added.length > 0 || removed.length > 0 || titleChanged;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        role,
        permissions: differsFromPreset(role, permissions) ? permissions : null,
        title: title.trim() || null,
      };
      return target.kind === 'invitation'
        ? teamService.updateInvitation(target.id, body)
        : teamService.updateMember(target.id, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      showToast.success(
        target.kind === 'invitation' ? 'Invitation updated' : 'Access updated',
        target.kind === 'member' && (roleChanged || added.length || removed.length)
          ? `${target.name} was told by email.`
          : undefined,
      );
      onClose();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'The change was not saved');
    },
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${target.kind === 'invitation' ? 'Invitation for' : 'Access for'} ${target.name}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-muted)]">
            {changed
              ? [
                  roleChanged ? 'New role' : null,
                  added.length
                    ? `+${added.length} permission${added.length === 1 ? '' : 's'}`
                    : null,
                  removed.length
                    ? `−${removed.length} permission${removed.length === 1 ? '' : 's'}`
                    : null,
                  titleChanged ? 'new title' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'No changes yet'}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} disabled={!changed} isLoading={save.isPending}>
              Save changes
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-[var(--text-secondary)]">{target.email}</p>
        <TeamPermissionPicker
          role={role}
          permissions={permissions}
          previous={before}
          giver={giver}
          defaultExpanded={differsFromPreset(startRole, target.permissions)}
          onChange={(next) => {
            setRole(next.role);
            setPermissions(next.permissions);
          }}
        />
        <Input
          label="Job title"
          placeholder="e.g. HR Manager"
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
      </div>
    </Modal>
  );
}
