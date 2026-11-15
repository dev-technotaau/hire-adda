'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { agentNameById, useWaAgents } from '@/components/super-admin/whatsapp/wa-agents';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaCampaign } from '@/types/whatsapp';

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

/**
 * Approval of a large broadcast: a campaign that reaches more people than the
 * setting allows goes out only once someone other than the person who asked
 * approves it (a scheduled one waits at its time).
 */
export default function CampaignApprovalCard({ campaign }: { campaign: WaCampaign }) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canApprove = can(PERM.WA_CAMPAIGNS_APPROVE);
  const canRequest = can(PERM.WA_CAMPAIGNS_EDIT);
  const { agents } = useWaAgents();
  const nameOf = (id: string | null | undefined) =>
    (id ? agentNameById(agents, id) : null) ?? 'a colleague';
  const [note, setNote] = useState('');

  const needQ = useQuery({
    queryKey: ['wa-campaign-approval', campaign.id, campaign.approvalStatus ?? 'none'],
    queryFn: async () => (await svc.getCampaignApproval(campaign.id)).data,
  });
  const done = () => {
    setNote('');
    void qc.invalidateQueries({ queryKey: ['wa-campaign', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['wa-campaign-approval', campaign.id] });
  };
  const requestM = useMutation({
    mutationFn: () => svc.requestCampaignApproval(campaign.id, note.trim() || null),
    onSuccess: () => {
      showToast.success('Sent for approval');
      done();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not send it for approval')),
  });
  const decideM = useMutation({
    mutationFn: (approve: boolean) =>
      svc.decideCampaignApproval(campaign.id, approve, note.trim() || null),
    onSuccess: (_r, approve) => {
      showToast.success(approve ? 'Approved' : 'Turned down');
      done();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not record the decision')),
  });

  const need = needQ.data;
  const status = campaign.approvalStatus ?? null;
  const notLaunched = campaign.status === 'DRAFT' || campaign.status === 'SCHEDULED';
  if (!status && (!need || !need.needed)) return null;

  const tone =
    status === 'approved'
      ? 'border-emerald-300 bg-emerald-50'
      : status === 'rejected'
        ? 'border-red-300 bg-red-50'
        : 'border-amber-300 bg-amber-50';

  return (
    <div className={cn('space-y-2 rounded-xl border p-4 text-sm', tone)}>
      <p className="flex items-center gap-2 font-semibold text-[var(--text)]">
        <ShieldCheck className="h-4 w-4" aria-hidden /> Approval
      </p>
      {status === 'approved' ? (
        <p className="text-[var(--text)]">
          Approved by {nameOf(campaign.approvedBy)} {when(campaign.approvedAt)}.
          {campaign.approvalNote ? ` “${campaign.approvalNote}”` : ''}
        </p>
      ) : status === 'pending' ? (
        <p className="text-[var(--text)]">
          Waiting for approval: asked by {nameOf(campaign.approvalRequestedBy)}{' '}
          {when(campaign.approvalRequestedAt)}
          {campaign.approvalAudience
            ? `, for ${campaign.approvalAudience.toLocaleString('en-IN')} people`
            : ''}
          .{campaign.approvalNote ? ` “${campaign.approvalNote}”` : ''}
        </p>
      ) : status === 'rejected' ? (
        <p className="text-[var(--text)]">
          Turned down by {nameOf(campaign.approvedBy)} {when(campaign.approvedAt)}
          {campaign.approvalNote ? `: “${campaign.approvalNote}”` : '.'} Change it and ask again.
        </p>
      ) : (
        <p className="text-[var(--text)]">
          This campaign reaches {need?.audience?.toLocaleString('en-IN')} people, more than the{' '}
          {need?.threshold?.toLocaleString('en-IN')} that need approval. Someone other than you
          approves it; until then it cannot be launched
          {campaign.status === 'SCHEDULED' ? ', and it waits at its scheduled time' : ''}.
        </p>
      )}

      {notLaunched &&
        ((status === 'pending' && canApprove) ||
          ((status === null || status === 'rejected') && canRequest)) && (
          <div className="flex flex-wrap items-end gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={status === 'pending' ? 'A note (optional)' : 'What it is for (optional)'}
              aria-label="Note"
              className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-white px-2 py-1.5 text-sm"
            />
            {status === 'pending' ? (
              <>
                <Button
                  size="sm"
                  isLoading={decideM.isPending && decideM.variables === true}
                  disabled={decideM.isPending}
                  onClick={() => decideM.mutate(true)}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={decideM.isPending && decideM.variables === false}
                  disabled={decideM.isPending}
                  onClick={() => decideM.mutate(false)}
                >
                  Turn down
                </Button>
              </>
            ) : (
              <Button size="sm" isLoading={requestM.isPending} onClick={() => requestM.mutate()}>
                {status === 'rejected' ? 'Ask again' : 'Ask for approval'}
              </Button>
            )}
          </div>
        )}
    </div>
  );
}
