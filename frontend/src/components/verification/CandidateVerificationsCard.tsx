'use client';

import { Briefcase, Fingerprint, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import { employmentPeriod, employmentProof } from '@/components/verification/CandidateTrustChips';
import type { VerifiedEmployment } from '@/types/candidate';

/**
 * The employer's candidate page: what the candidate's verifications prove
 * (backend candidate-trust.ts). Nothing without verifications.
 */
export default function CandidateVerificationsCard({
  idVerified,
  verifiedEmployments = [],
}: {
  idVerified?: boolean;
  verifiedEmployments?: VerifiedEmployment[];
}) {
  if (!idVerified && verifiedEmployments.length === 0) return null;
  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-[var(--success)]" />
        <h2 className="text-base font-semibold text-[var(--text)]">Verified by Hire Adda</h2>
      </div>
      <ul className="space-y-3 text-sm">
        {idVerified && (
          <li className="flex items-start gap-2.5">
            <Fingerprint className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
            <div className="min-w-0">
              <p className="font-medium text-[var(--text)]">ID verified</p>
              <p className="text-xs text-[var(--text-muted)]">
                Our team checked their government photo ID.
              </p>
            </div>
          </li>
        )}
        {verifiedEmployments.map((e, i) => {
          const details = [e.designation, employmentPeriod(e)].filter(Boolean).join(' · ');
          return (
            <li key={i} className="flex items-start gap-2.5">
              <Briefcase className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
              <div className="min-w-0">
                <p className="font-medium break-words text-[var(--text)]">
                  {e.companyName ? `Worked at ${e.companyName}` : 'Past job verified'}
                </p>
                {details && (
                  <p className="text-xs break-words text-[var(--text-secondary)]">{details}</p>
                )}
                <p className="text-xs text-[var(--text-muted)]">{employmentProof(e)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
