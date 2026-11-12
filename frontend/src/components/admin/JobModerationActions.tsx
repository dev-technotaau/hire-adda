'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, CheckCircle, RotateCcw, Send, XCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import {
  MODERATION_REASON_MAX,
  MODERATION_REASON_MIN,
  moderationActionsFor,
  moderationCopy,
  type JobModerationAction,
  type ModeratedJob,
} from '@/lib/job-moderation';
import type { ApiError } from '@/types/api';

interface JobModerationActionsProps {
  job: ModeratedJob;
  /** After a change, to refresh the page's lists and records */
  onChanged: () => void;
  /** List rows: smaller icons */
  compact?: boolean;
}

/**
 * The moderation buttons that fit the job's state (lib/job-moderation):
 * Approve and Reject while it waits for review, Take down while it's live,
 * Reopen once it's closed or expired, Publish now for a draft. Shared by
 * the admin and super-admin Jobs lists and job pages.
 */
export default function JobModerationActions({
  job,
  onChanged,
  compact = false,
}: JobModerationActionsProps) {
  const { goLive, remove } = moderationActionsFor(job);
  const external = job.origin === 'EXTERNAL';
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState('');
  const icon = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';

  const mutation = useMutation({
    mutationFn: (vars: {
      status: 'OPEN' | 'CLOSED';
      reason?: string;
      action: JobModerationAction;
    }) => adminService.moderateJob(job.id, { status: vars.status, reason: vars.reason }),
    onSuccess: (_res, vars) => {
      showToast.success(moderationCopy(vars.action, external).done);
      setConfirming(false);
      setRemoving(false);
      setReason('');
      onChanged();
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError)?.message || "That didn't go through");
    },
  });

  if (!goLive && !remove) return null;

  const goLiveCopy = goLive ? moderationCopy(goLive, external) : null;
  const removeCopy = remove ? moderationCopy(remove, external) : null;
  const title = job.title ? (
    <span className="font-medium text-[var(--text)]">{job.title}</span>
  ) : (
    'This job'
  );
  const reasonReady = reason.trim().length >= MODERATION_REASON_MIN;
  const closeRemove = () => {
    setRemoving(false);
    setReason('');
  };

  return (
    <>
      {goLive && goLiveCopy && (
        <Button
          variant="outline"
          size="sm"
          leftIcon={
            goLive === 'approve' ? (
              <CheckCircle className={icon} />
            ) : goLive === 'reopen' ? (
              <RotateCcw className={icon} />
            ) : (
              <Send className={icon} />
            )
          }
          className="border-[var(--success)]/30 text-[var(--success)]"
          tooltip={goLiveCopy.tooltip}
          disabled={mutation.isPending}
          onClick={() =>
            // Approving the review queue is quick; reopening and publishing
            // can give a job listing time, so they ask first
            goLive === 'approve'
              ? mutation.mutate({ status: 'OPEN', action: 'approve' })
              : setConfirming(true)
          }
        >
          {goLiveCopy.label}
        </Button>
      )}
      {remove && removeCopy && (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<XCircle className={icon} />}
          className="text-error border-error/30 hover:bg-[var(--error-light)]"
          tooltip={removeCopy.tooltip}
          onClick={() => setRemoving(true)}
        >
          {removeCopy.label}
        </Button>
      )}

      {goLive && goLive !== 'approve' && goLiveCopy && (
        <Modal
          isOpen={confirming}
          onClose={() => setConfirming(false)}
          title={goLive === 'publish' ? 'Publish this draft now?' : 'Reopen this job?'}
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => mutation.mutate({ status: 'OPEN', action: goLive })}
                isLoading={mutation.isPending}
              >
                {goLiveCopy.label}
              </Button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <CheckCircle className="h-5 w-5 shrink-0 text-[var(--success)]" />
            <p className="text-sm text-[var(--text-secondary)]">
              {goLive === 'publish' ? (
                <>{title} goes live now, ahead of any schedule.</>
              ) : external ? (
                <>{title} goes live again: its warehouse record is published again.</>
              ) : (
                <>
                  {title} goes live again. If its paid time has ended, it gets new listing time
                  without a job credit.
                </>
              )}
            </p>
          </div>
        </Modal>
      )}

      {remove && removeCopy && (
        <Modal
          isOpen={removing}
          onClose={closeRemove}
          title={remove === 'reject' ? 'Reject job' : 'Take down job'}
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={closeRemove}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() =>
                  mutation.mutate({ status: 'CLOSED', reason: reason.trim(), action: remove })
                }
                isLoading={mutation.isPending}
                disabled={!reasonReady}
              >
                {removeCopy.label}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="text-error h-5 w-5 shrink-0" />
              <p className="text-sm text-[var(--text-secondary)]">
                {remove === 'reject' ? (
                  <>
                    {title} goes back to the employer as a draft. They see your reason, and can edit
                    the job and send it again.
                  </>
                ) : external ? (
                  <>
                    {title} is a live external job. Taking it down hides it for good: later syncs
                    from its source don&apos;t bring it back.
                  </>
                ) : (
                  <>
                    {title} is live. Taking it down closes it: candidates can no longer find it or
                    apply. The employer is told your reason by email and on their job page.
                  </>
                )}
              </p>
            </div>
            <Textarea
              label="Reason"
              rows={3}
              placeholder={
                remove === 'reject'
                  ? 'What should the employer change?'
                  : 'Why is this job coming down?'
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={MODERATION_REASON_MAX}
              showCount
              helperText={
                remove === 'takeDown' && external
                  ? 'Saved on its warehouse record.'
                  : `The employer sees this. At least ${MODERATION_REASON_MIN} characters.`
              }
              required
            />
          </div>
        </Modal>
      )}
    </>
  );
}
