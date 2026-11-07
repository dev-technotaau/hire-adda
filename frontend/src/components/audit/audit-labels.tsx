'use client';

import Badge from '@/components/ui/Badge';
import Tooltip from '@/components/ui/Tooltip';
import type { AuditIntegrityStatus } from '@/types/admin';
import type { AuditCategory, AuditEntry, AuditSeverity } from '@/types/audit';

/**
 * How the audit page names things (backend/src/audit, 6 Nov 2026): seals,
 * outcomes, categories, severities, record types and who acted.
 */

type Variant = 'success' | 'info' | 'warning' | 'error' | 'neutral' | 'secondary' | 'accent';

/** Each entry's seal, as the audit page reads it (backend services/audit-seal.ts) */
export const INTEGRITY: Record<
  AuditIntegrityStatus,
  { label: string; variant: Variant; note: string }
> = {
  VERIFIED: { label: 'Verified', variant: 'success', note: 'Unchanged since it was written.' },
  UNCHANGED_SINCE_SEALED: {
    label: 'Unchanged since sealed',
    variant: 'info',
    note: 'Sealed after it was written (an entry from before seals, or a module history copied in), and unchanged since. Earlier changes cannot be ruled out.',
  },
  MATCHES_WITHOUT_KEY: {
    label: 'Sealed without the key',
    variant: 'warning',
    note: 'It matches a seal made without the key, which an edit could have redone. It is sealed with the key once the key is set.',
  },
  CHANGED: {
    label: 'Changed',
    variant: 'error',
    note: 'It no longer matches its seal: changed in the database since it was sealed.',
  },
  OTHER_KEY: {
    label: 'Sealed with another key',
    variant: 'warning',
    note: 'Sealed with a key other than the current one, so it cannot be checked.',
  },
  NO_KEY: {
    label: 'Cannot check',
    variant: 'neutral',
    note: 'Sealed with the key, which is not set on this server.',
  },
  NOT_SEALED: {
    label: 'Not sealed yet',
    variant: 'neutral',
    note: 'Written before entries were sealed; it is sealed once the key is set.',
  },
};

export const OUTCOME: Record<string, { label: string; variant: Variant; note: string }> = {
  SUCCESS: { label: 'Done', variant: 'success', note: 'The action went through.' },
  FAILED: { label: 'Failed', variant: 'error', note: 'Refused or failed: nothing was changed.' },
  INCOMPLETE: {
    label: 'Incomplete',
    variant: 'warning',
    note: 'Not finished: the connection closed before the response, or it waits for a step (a sign-in for its second factor).',
  },
  UNKNOWN: {
    label: 'Not recorded',
    variant: 'neutral',
    note: 'From before outcomes were recorded (6 Nov 2026).',
  },
};

export const SEVERITY: Record<AuditSeverity, { label: string; variant: Variant }> = {
  INFO: { label: 'Info', variant: 'neutral' },
  NOTICE: { label: 'Notice', variant: 'info' },
  WARNING: { label: 'Warning', variant: 'warning' },
  CRITICAL: { label: 'Critical', variant: 'error' },
};

export const CATEGORY_LABEL: Record<AuditCategory, string> = {
  SECURITY: 'Security',
  ADMIN: 'Admin',
  FINANCE: 'Finance',
  USER: 'User actions',
  READ: 'Data access',
};

/** Okabe–Ito: one fixed hue per category, distinct under colour blindness (never red: that's failures). */
export const CATEGORY_COLOR: Record<AuditCategory | 'UNCATEGORISED', string> = {
  SECURITY: '#0072B2',
  ADMIN: '#E69F00',
  FINANCE: '#009E73',
  USER: '#CC79A7',
  READ: '#56B4E9',
  UNCATEGORISED: '#999999',
};

export const ACTOR_TYPE_LABEL: Record<string, string> = {
  USER: 'A person',
  SYSTEM: 'The platform',
  WEBHOOK: 'A provider (webhook)',
  API: 'A partner (API key)',
  ANONYMOUS: 'No one signed in',
  UNKNOWN: 'Not recorded',
};

/** The record types the audit page always named, and their names in words. */
export const ENTITY_LABEL: Record<string, string> = {
  User: 'User',
  AdminRole: 'Admin Role',
  CandidateProfile: 'Candidate Profile',
  CompanyProfile: 'Company Profile',
  JobPost: 'Job Post',
  JobApplication: 'Job Application',
  Verification: 'Verification',
  SupportTicket: 'Support Ticket',
  TicketMacro: 'Canned Reply',
  TicketAutomationRule: 'Auto-reply Rule',
  HiringEnquiry: 'Hiring Enquiry',
  ContactMessage: 'Contact Message',
  SystemConfig: 'Settings',
  CompanyClaim: 'Company Claim',
  CompanyRegistrationMatch: 'Unclaimed Page Match',
  CompanyIdentityCase: 'Integrity Case',
  CompanyIdentityBlock: 'Identity Blocklist Entry',
  CompanyJoinRequest: 'Join Request',
  EmployerTeamMember: 'Team Seat',
  AssistedHiringRequest: 'Assisted Hiring Request',
  VendorLead: 'Vendor Request',
  AtsConnectRequest: 'ATS Connection Request',
  JobSourceBoard: 'External Jobs Board',
  JobSource: 'External Jobs Source',
  JobIngestRun: 'External Jobs Run',
  AuditLog: 'Audit Log',
  AuditExport: 'Audit Export',
  System: 'The Platform',
};

/** `CandidateProfile` → "Candidate Profile". */
export function entityLabel(entity: string): string {
  return ENTITY_LABEL[entity] ?? entity.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

/** Who acted, in words, when the entry links no account. */
export function actorFallback(
  entry: Pick<AuditEntry, 'actorId' | 'actorType' | 'details' | 'source'>,
): string {
  if (entry.actorId) return `Deleted account (${entry.actorId.slice(0, 8)}…)`;
  if (typeof entry.details?.actor === 'string') return entry.details.actor;
  if (entry.actorType && entry.actorType !== 'USER') {
    const base = ACTOR_TYPE_LABEL[entry.actorType] ?? entry.actorType;
    return entry.source ? `${base} · ${entry.source}` : base;
  }
  if (typeof entry.details?.url === 'string') return 'Deleted account';
  return 'The platform';
}

export function personName(entry: Pick<AuditEntry, 'user'>): string | null {
  const u = entry.user;
  if (!u) return null;
  return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email;
}

export function OutcomeBadge({ outcome, status }: { outcome: string | null; status?: unknown }) {
  const info = OUTCOME[outcome ?? 'UNKNOWN'] ?? OUTCOME.UNKNOWN;
  if (!outcome || outcome === 'SUCCESS') return null;
  return (
    <Tooltip content={`${info.note}${typeof status === 'number' ? ` (HTTP ${status})` : ''}`}>
      <Badge variant={info.variant} size="sm">
        {info.label}
      </Badge>
    </Tooltip>
  );
}

export function IntegrityBadge({ status }: { status: AuditIntegrityStatus | undefined }) {
  if (!status) return <span className="text-[var(--text-muted)]">-</span>;
  const info = INTEGRITY[status];
  return (
    <Tooltip content={info.note}>
      <Badge variant={info.variant} size="sm">
        {info.label}
      </Badge>
    </Tooltip>
  );
}

export function CategoryDot({ category }: { category: AuditCategory }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
      <span
        aria-hidden
        className="inline-block h-2 w-2 rounded-full"
        style={{ backgroundColor: CATEGORY_COLOR[category] ?? CATEGORY_COLOR.UNCATEGORISED }}
      />
      {CATEGORY_LABEL[category] ?? category}
    </span>
  );
}
