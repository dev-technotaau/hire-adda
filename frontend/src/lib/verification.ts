import { verificationService } from '@/services/verification.service';
import { formatDate } from '@/lib/utils';
import { openDocumentInNewTab } from '@/lib/open-document';
import type {
  IdDocumentType,
  VerificationRequest,
  VerificationStatus,
  VerificationType,
} from '@/types/verification';

/**
 * Shared by the requester pages (candidate, employer) and the review queue:
 * labels, the status people see, where a request's SLA stands, and opening
 * its document.
 */

export type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const VERIFICATION_TYPE_LABELS: Record<VerificationType, string> = {
  GST: 'GST verification',
  IDENTITY: 'Identity verification',
  EMPLOYMENT: 'Employment verification',
};

export const ID_DOCUMENT_OPTIONS: Array<{ value: IdDocumentType; label: string }> = [
  { value: 'PAN', label: 'PAN card' },
  { value: 'AADHAAR', label: 'Aadhaar card' },
  { value: 'PASSPORT', label: 'Passport' },
  { value: 'DRIVING_LICENCE', label: 'Driving licence' },
  { value: 'VOTER_ID', label: 'Voter ID' },
  { value: 'OTHER', label: 'Other government ID' },
];

/** A revoked approval reads REJECTED in the data; people see "Revoked". */
export type DisplayStatus = VerificationStatus | 'REVOKED';

export function displayStatus(
  v: Pick<VerificationRequest, 'status'> & { revokedAt?: string | null },
): DisplayStatus {
  return v.revokedAt ? 'REVOKED' : v.status;
}

export const STATUS_META: Record<DisplayStatus, { label: string; variant: BadgeVariant }> = {
  PENDING: { label: 'Pending review', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'error' },
  REQUESTED_CHANGES: { label: 'Changes requested', variant: 'info' },
  REVOKED: { label: 'Revoked', variant: 'neutral' },
};

/** Requests a reviewer can still decide. */
export const isOpen = (v: Pick<VerificationRequest, 'status'>) =>
  v.status === 'PENDING' || v.status === 'REQUESTED_CHANGES';

/**
 * Where a request's review deadline stands: time left while it waits for
 * us, paused while it waits for the user, met or missed once decided.
 */
export function slaState(
  v: Pick<VerificationRequest, 'status' | 'slaDeadline' | 'reviewedAt'>,
  now: number = Date.now(),
): { label: string; variant: BadgeVariant; tooltip: string } | null {
  if (!v.slaDeadline) return null;
  const deadline = new Date(v.slaDeadline).getTime();
  const due = formatDate(v.slaDeadline, 'MMM dd, yyyy, h:mm a');
  if (v.status === 'PENDING') {
    const hoursLeft = (deadline - now) / 3_600_000;
    if (hoursLeft < 0) return { label: 'Overdue', variant: 'error', tooltip: `Was due ${due}` };
    if (hoursLeft < 24) {
      return {
        label: `${Math.max(1, Math.round(hoursLeft))}h left`,
        variant: 'warning',
        tooltip: `Due ${due}`,
      };
    }
    return {
      label: `${Math.ceil(hoursLeft / 24)}d left`,
      variant: 'success',
      tooltip: `Due ${due}`,
    };
  }
  if (v.status === 'REQUESTED_CHANGES') {
    return {
      label: 'Paused',
      variant: 'neutral',
      tooltip: "Waiting for the user's changes. A new deadline starts when they resubmit.",
    };
  }
  if (v.reviewedAt) {
    return new Date(v.reviewedAt).getTime() <= deadline
      ? { label: 'Met', variant: 'success', tooltip: `Decided before the deadline (${due})` }
      : { label: 'Missed', variant: 'error', tooltip: `Decided after the deadline (${due})` };
  }
  return null;
}

export const EVENT_LABELS: Record<string, string> = {
  SUBMITTED: 'Submitted',
  RESUBMITTED: 'Updated and resubmitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CHANGES_REQUESTED: 'Changes requested',
  REVOKED: 'Revoked',
  ESCALATED: 'Escalated',
  AUTO_ESCALATED: 'Escalated automatically: the deadline passed',
  SLA_SET: 'Deadline changed',
  CHAIN_SET: 'Approval chain set',
  CHAIN_CLEARED: 'Approval chain removed',
  LEVEL_APPROVED: 'Approved at one level of the chain',
  EMPLOYER_CONTACTED: 'Previous employer contacted',
  EMPLOYER_CONFIRMED: 'Previous employer confirmed the employment',
  EMPLOYER_DENIED: 'Previous employer denied the employment',
  DOCUMENT_VIEWED: 'Document opened',
};

export const eventVariant = (type: string): BadgeVariant =>
  type === 'APPROVED' || type === 'EMPLOYER_CONFIRMED'
    ? 'success'
    : type === 'REJECTED' || type === 'REVOKED' || type === 'EMPLOYER_DENIED'
      ? 'error'
      : type === 'CHANGES_REQUESTED' || type === 'ESCALATED' || type === 'AUTO_ESCALATED'
        ? 'warning'
        : 'neutral';

/**
 * Open a request's document in a new tab. The API sends the file itself
 * (there is no storage link to hand out); the tab is opened first because a
 * popup opened after an await is blocked.
 */
export async function openVerificationDocument(id: string): Promise<void> {
  await openDocumentInNewTab(() => verificationService.getDocumentBlob(id));
}
