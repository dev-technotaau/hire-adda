import { verificationService } from '@/services/verification.service';
import { formatDate } from '@/lib/utils';
import { openDocumentInNewTab } from '@/lib/open-document';
import type {
  IdDocumentType,
  VerificationDocumentKind,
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
  { value: 'AADHAAR', label: 'Aadhaar card (masked)' },
  { value: 'PASSPORT', label: 'Passport' },
  { value: 'DRIVING_LICENCE', label: 'Driving licence' },
  { value: 'VOTER_ID', label: 'Voter ID' },
  { value: 'OTHER', label: 'Other government ID' },
];

/**
 * Aadhaar is sent masked: only the last 4 digits of the number show (UIDAI's
 * masked Aadhaar). We don't need the full number and shouldn't keep it.
 * Shown under the document picker when Aadhaar is chosen.
 */
export const MASKED_AADHAAR_GUIDANCE = {
  title: 'Send a masked Aadhaar',
  body: 'Only the last 4 digits of the Aadhaar number should be visible. Download a masked Aadhaar from myAadhaar (uidai.gov.in: Download Aadhaar, tick "Do you want a masked Aadhaar?"), or cover the first 8 digits on your copy before you upload it. Your name, photo and address should stay readable.',
  linkLabel: 'Open myAadhaar',
  link: 'https://myaadhaar.uidai.gov.in/',
} as const;

/**
 * How long verification files are kept (backend verification-maintenance.ts
 * RETENTION). The files are deleted; the request and its history stay.
 */
export const VERIFICATION_FILE_RETENTION = {
  /** A request turned down: after the decision */
  rejectedDays: 90,
  /** An approval withdrawn: after the revocation */
  revokedDays: 180,
  /** An approval a newer one replaced (a renewal): after the newer approval */
  supersededDays: 90,
} as const;

/** The retention rule in one sentence, for the forms' privacy note. */
export const RETENTION_SENTENCE = `We keep verification files only while they're needed: a request we turn down loses its files after ${VERIFICATION_FILE_RETENTION.rejectedDays} days, a withdrawn verification after ${VERIFICATION_FILE_RETENTION.revokedDays} days, and an approval a newer one replaces ${VERIFICATION_FILE_RETENTION.supersededDays} days after the newer approval.`;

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
  DOCUMENTS_PURGED: 'Files deleted under the retention rule (the record stays)',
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
export async function openVerificationDocument(
  id: string,
  /** One of a company's papers instead of the request's own document */
  kind?: VerificationDocumentKind,
): Promise<void> {
  await openDocumentInNewTab(() => verificationService.getDocumentBlob(id, kind));
}

/** A company's papers on a company account's identity request (short, for buttons and lists). */
export const COMPANY_DOCUMENT_LABEL: Record<VerificationDocumentKind, string> = {
  COMPANY_PAN: 'Company PAN card',
  REGISTRATION_CERTIFICATE: 'Registration certificate',
  AUTHORISATION_LETTER: 'Authorisation letter',
};
