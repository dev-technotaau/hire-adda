'use client';

import Badge from '@/components/ui/Badge';

/**
 * What an employer told us in the first onboarding step, for staff (9 Nov
 * 2026): a company / business or an individual / proprietor, and whether it
 * hires for itself or for clients (a consultancy / staffing agency). The
 * employer can change both in Settings → Account type; staff pages read the
 * live company profile, so a change shows here at once.
 *
 * The employer's own wording ("Your own company") reads oddly to staff, so
 * these say it from the outside.
 */
export const ACCOUNT_TYPE_STAFF_LABELS: Record<string, string> = {
  COMPANY: 'Company / business',
  INDIVIDUAL: 'Individual / proprietor',
};

export const HIRING_TYPE_STAFF_LABELS: Record<string, string> = {
  DIRECT: 'Hires for itself',
  CONSULTANCY: 'Hires for clients (consultancy / staffing)',
};

/** Both as one line of text: for exports, filters and plain rows. */
export function employerTypeText(
  accountType: string | null | undefined,
  hiringType: string | null | undefined,
): string {
  return [
    accountType ? (ACCOUNT_TYPE_STAFF_LABELS[accountType] ?? accountType) : 'Account type not set',
    hiringType ? (HIRING_TYPE_STAFF_LABELS[hiringType] ?? hiringType) : 'Hiring for: not set',
  ].join(' · ');
}

/** Both as badges. */
export default function EmployerTypeTags({
  accountType,
  hiringType,
  size = 'sm',
}: {
  accountType: string | null | undefined;
  hiringType: string | null | undefined;
  size?: 'sm' | 'md';
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={accountType === 'COMPANY' ? 'info' : 'neutral'} size={size}>
        {accountType
          ? (ACCOUNT_TYPE_STAFF_LABELS[accountType] ?? accountType)
          : 'Account type not set'}
      </Badge>
      <Badge
        variant={
          hiringType === 'CONSULTANCY' ? 'warning' : hiringType === 'DIRECT' ? 'success' : 'neutral'
        }
        size={size}
      >
        {hiringType ? (HIRING_TYPE_STAFF_LABELS[hiringType] ?? hiringType) : 'Hiring for: not set'}
      </Badge>
    </span>
  );
}
