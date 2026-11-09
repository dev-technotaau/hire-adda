'use client';

import { useQuery } from '@tanstack/react-query';
import { companyIdentityService } from '@/services/company-integrity.service';
import { INTEGRITY_STATUS_KEY } from '@/components/company-integrity/IntegrityBanner';

/**
 * Whether the employer's company sends its jobs to our team before they go
 * live: it isn't verified (backend services/job-review.service.ts, 10 Nov
 * 2026). Read from the status the company notices use (one cached request).
 * Until it loads, `needsReview` is false; the API applies the rule either way.
 */
export function useJobReviewMode() {
  const { data, isLoading } = useQuery({
    queryKey: INTEGRITY_STATUS_KEY,
    queryFn: () => companyIdentityService.me(),
    staleTime: 60_000,
  });
  const company = data?.company ?? null;
  return {
    loading: isLoading,
    /** Jobs go to our team first, and can't be scheduled: the company isn't
     *  verified (and the rule is on, which the server says) */
    needsReview: Boolean(company && (company.jobsNeedReview ?? !company.isVerified)),
    /** Jobs waiting for review now */
    jobsInReview: company?.jobsInReview ?? 0,
    /** A GST or identity verification is with the reviewers */
    verificationPending: Boolean(company?.verificationPending),
  };
}
