/**
 * What staff can do to a job from the admin and super-admin Jobs pages, by
 * the state it's in (backend admin.service updateJobStatus, 11 Nov 2026).
 *
 * The pages used to show Approve and Reject on every job. On a live job,
 * Approve did nothing and Reject took it down, under labels meant for the
 * review queue, and the reason typed for it was thrown away.
 *
 * - Waiting for review: Approve puts it live; Reject sends it back to the
 *   employer as a draft, with the reason.
 * - Live or paused: Take down. A native job is closed and the employer is
 *   told the reason; an external job is hidden for good, the reason on its
 *   warehouse record.
 * - Closed or expired: Reopen. A native job whose paid time has ended gets
 *   new listing time from staff, with no job credit (backend job-credit
 *   staffGrantPatch).
 * - Draft: Publish now, ahead of any schedule.
 */

export type JobModerationAction = 'approve' | 'reject' | 'takeDown' | 'reopen' | 'publish';
type GoLiveAction = Extract<JobModerationAction, 'approve' | 'reopen' | 'publish'>;
type RemoveAction = Extract<JobModerationAction, 'reject' | 'takeDown'>;

export interface ModeratedJob {
  id: string;
  status: string;
  origin?: string | null;
  title?: string | null;
}

/** The action that puts the job live, and the one that takes it off (null: none fits). */
export function moderationActionsFor(job: Pick<ModeratedJob, 'status'>): {
  goLive: GoLiveAction | null;
  remove: RemoveAction | null;
} {
  switch (job.status) {
    case 'PENDING_REVIEW':
      return { goLive: 'approve', remove: 'reject' };
    case 'OPEN':
    case 'PAUSED':
      return { goLive: null, remove: 'takeDown' };
    case 'CLOSED':
    case 'EXPIRED':
      return { goLive: 'reopen', remove: null };
    case 'DRAFT':
      return { goLive: 'publish', remove: null };
    default:
      return { goLive: null, remove: null };
  }
}

/** A rejection's or takedown's reason: the employer reads it (the API wants 5 or more). */
export const MODERATION_REASON_MIN = 5;
export const MODERATION_REASON_MAX = 1000;

/** Button label, tooltip and the message once it's done. */
export function moderationCopy(
  action: JobModerationAction,
  external: boolean,
): { label: string; tooltip: string; done: string } {
  switch (action) {
    case 'approve':
      return {
        label: 'Approve',
        tooltip: 'Approve it: it goes live and the employer is told',
        done: "Job approved: it's live",
      };
    case 'reject':
      return {
        label: 'Reject',
        tooltip: 'Send it back to the employer with your reason',
        done: 'Sent back to the employer with your reason',
      };
    case 'takeDown':
      return external
        ? {
            label: 'Take down',
            tooltip:
              "Hide this external job for good: later syncs from its source don't bring it back",
            done: 'Job taken down',
          }
        : {
            label: 'Take down',
            tooltip: 'Close this live job: the employer is told your reason',
            done: 'Job taken down: the employer has been told why',
          };
    case 'reopen':
      return external
        ? {
            label: 'Reopen',
            tooltip: 'Publish its warehouse record again',
            done: "Job reopened: it's live",
          }
        : {
            label: 'Reopen',
            tooltip:
              'Put it live again. If its paid time has ended, it gets new listing time without a job credit',
            done: "Job reopened: it's live",
          };
    case 'publish':
      return {
        label: 'Publish now',
        tooltip: 'Put this draft live now, ahead of any schedule',
        done: "Job published: it's live",
      };
  }
}
