'use client';

import { useQuery } from '@tanstack/react-query';
import { vendorService } from '@/services/vendor.service';

/**
 * What connecting with an employer needs beyond the Vendor Connect plan (22 Nov
 * 2026): a vendor profile, since employers are told which recruitment partner
 * connected, and a verified company, since contact details go only to verified
 * companies. The backend refuses a connect without them (vendor.service
 * connectEmployer); the marketplace and the job board read this to say which
 * is missing instead of offering a button that fails.
 */
export function useVendorConnectGate(enabled: boolean) {
  const profile = useQuery({
    queryKey: ['vendor', 'me'],
    queryFn: () => vendorService.getMyProfile(),
    enabled,
  });
  const eligibility = useQuery({
    queryKey: ['vendor', 'eligibility'],
    queryFn: () => vendorService.getEligibility(),
    enabled,
  });
  const companyUnverified = Boolean(eligibility.data?.verificationRequired);
  const needsProfile =
    enabled && !profile.isLoading && !profile.isError && !profile.data && !companyUnverified;
  return {
    profile: profile.data ?? null,
    hasCompany: Boolean(eligibility.data?.hasCompany),
    companyUnverified,
    needsProfile,
    /** Connecting is off until the missing step is done */
    blocked: companyUnverified || needsProfile,
    isLoading: enabled && (profile.isLoading || eligibility.isLoading),
    /** Why a connect button is off; null when it isn't */
    reason: companyUnverified
      ? 'Verify your company to connect with employers'
      : needsProfile
        ? 'Set up your vendor profile to connect'
        : null,
  };
}
