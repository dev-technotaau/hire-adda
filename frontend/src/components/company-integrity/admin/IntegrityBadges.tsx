'use client';

import { BadgeCheck, Building2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import type { CaseStatus, IntegrityStatus, Severity } from '@/types/company-integrity';

/** Small pieces the integrity console shares: severity, status, a company's name with its flags. */

const SEVERITY_VARIANT: Record<Severity, 'error' | 'warning' | 'info' | 'neutral'> = {
  CRITICAL: 'error',
  HIGH: 'error',
  MEDIUM: 'warning',
  LOW: 'neutral',
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge variant={SEVERITY_VARIANT[severity]} size="sm" className="whitespace-nowrap">
      {severity === 'CRITICAL'
        ? '‼ Critical'
        : severity.charAt(0) + severity.slice(1).toLowerCase()}
    </Badge>
  );
}

const STATUS_VARIANT: Record<CaseStatus, 'warning' | 'success' | 'neutral'> = {
  OPEN: 'warning',
  RESOLVED: 'success',
  DISMISSED: 'neutral',
};

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  return (
    <Badge variant={STATUS_VARIANT[status]} size="sm">
      {status === 'OPEN' ? 'Open' : status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
    </Badge>
  );
}

export function IntegrityStatusBadge({ status }: { status: IntegrityStatus }) {
  if (status === 'CLEAR') return null;
  return (
    <Badge variant={status === 'RESTRICTED' ? 'error' : 'warning'} size="sm">
      {status === 'RESTRICTED' ? 'Restricted' : 'Held for review'}
    </Badge>
  );
}

export function CompanyCell({
  company,
}: {
  company: {
    companyName: string;
    logo: string | null;
    isVerified: boolean;
    integrityStatus: IntegrityStatus;
    claimStatus?: string;
  } | null;
}) {
  if (!company) return <span className="text-[var(--text-muted)]">—</span>;
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
        {company.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={company.logo} alt="" className="h-full w-full object-contain" />
        ) : (
          <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
        )}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1 font-medium text-[var(--text)]">
          <span className="break-words">{company.companyName}</span>
          {company.isVerified && (
            <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-label="Verified" />
          )}
          <IntegrityStatusBadge status={company.integrityStatus} />
        </div>
        {company.claimStatus === 'UNCLAIMED' && (
          <div className="text-xs text-[var(--text-muted)]">Unclaimed page</div>
        )}
      </div>
    </div>
  );
}
