'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import TeamPermissionPicker, { type AccessGiver } from '@/components/team/TeamPermissionPicker';
import { teamService } from '@/services/team.service';
import { TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import {
  differsFromPreset,
  effectivePermissions,
  type AssignableTeamRole,
  type TeamPermission,
} from '@/constants/team-permissions';
import type { IncomingTeamJoinRequest } from '@/types/team';
import type { ApiError } from '@/types/api';

export type JoinDecision = 'APPROVE' | 'DECLINE' | 'BLOCK';

const COPY: Record<JoinDecision, { title: string; button: string; done: string }> = {
  APPROVE: { title: 'Add to the team', button: 'Approve and add', done: 'Added to the team' },
  DECLINE: { title: 'Decline the request', button: 'Decline', done: 'Request declined' },
  BLOCK: {
    title: 'Decline and block',
    button: 'Decline and block',
    done: 'Declined; their requests are blocked',
  },
};

/**
 * Answer a request to join the team: approve with a role, permissions and
 * job title (a seat on the team), decline with a note they see, or decline
 * and block their requests from now on (they aren't told it's a block).
 */
export default function JoinDecisionModal({
  request,
  decision,
  onClose,
  giver,
}: {
  request: IncomingTeamJoinRequest | null;
  decision: JoinDecision;
  onClose: () => void;
  giver: AccessGiver;
}) {
  if (!request) return null;
  return (
    <DecisionDialog
      key={`${request.id}:${decision}`}
      request={request}
      decision={decision}
      onClose={onClose}
      giver={giver}
    />
  );
}

function DecisionDialog({
  request,
  decision,
  onClose,
  giver,
}: {
  request: IncomingTeamJoinRequest;
  decision: JoinDecision;
  onClose: () => void;
  giver: AccessGiver;
}) {
  const qc = useQueryClient();
  const [role, setRole] = useState<AssignableTeamRole>('RECRUITER');
  const [permissions, setPermissions] = useState<TeamPermission[]>(
    effectivePermissions('RECRUITER'),
  );
  const [title, setTitle] = useState(request.title ?? '');
  const [note, setNote] = useState('');
  const name =
    `${request.requester.firstName ?? ''} ${request.requester.lastName ?? ''}`.trim() ||
    request.requester.email;
  const copy = COPY[decision];

  const decide = useMutation({
    mutationFn: () =>
      teamService.decideJoinRequest(request.id, {
        decision,
        ...(decision === 'APPROVE'
          ? {
              role,
              permissions: differsFromPreset(role, permissions) ? permissions : null,
              title: title.trim() || null,
            }
          : {}),
        note: note.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employer', 'team'] });
      qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      qc.invalidateQueries({ queryKey: ['company-identity'] });
      showToast.success(
        copy.done,
        decision === 'APPROVE' ? `${name} can sign in and start now.` : undefined,
      );
      onClose();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'The request was not answered');
    },
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size={decision === 'APPROVE' ? 'lg' : 'md'}
      title={`${copy.title}: ${name}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={decision === 'APPROVE' ? 'primary' : 'destructive'}
            isLoading={decide.isPending}
            onClick={() => decide.mutate()}
          >
            {decision === 'APPROVE' ? (
              <Check className="mr-1.5 h-4 w-4" />
            ) : decision === 'BLOCK' ? (
              <Ban className="mr-1.5 h-4 w-4" />
            ) : (
              <X className="mr-1.5 h-4 w-4" />
            )}
            {copy.button}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
          <p className="font-medium text-[var(--text)]">{name}</p>
          <p className="text-[var(--text-muted)]">{request.requester.email}</p>
          {request.title && (
            <p className="mt-1 text-[var(--text-secondary)]">Says they&apos;re: {request.title}</p>
          )}
          {request.message && (
            <p className="mt-2 text-[var(--text-secondary)] italic">“{request.message}”</p>
          )}
        </div>
        {decision === 'APPROVE' && (
          <>
            <p className="text-sm text-[var(--text-secondary)]">
              Approve only people you know work with you: they&apos;ll work in the company&apos;s
              jobs, applicants and plan with the access you pick.
            </p>
            <TeamPermissionPicker
              role={role}
              permissions={permissions}
              giver={giver}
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
          </>
        )}
        {decision === 'BLOCK' && (
          <p className="text-sm text-[var(--text-secondary)]">
            They&apos;re told the request was declined, not that they&apos;re blocked. Their future
            requests to join are refused until someone lifts the block (Requests → Blocked).
          </p>
        )}
        <Textarea
          label={
            decision === 'BLOCK' ? 'Why (kept by your team, not sent)' : 'Note to them (optional)'
          }
          placeholder={
            decision === 'DECLINE' ? "e.g. We don't have anyone by this name in HR." : undefined
          }
          value={note}
          maxLength={500}
          showCount
          rows={2}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Modal>
  );
}
