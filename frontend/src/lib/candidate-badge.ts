import type { VerificationRequest } from '@/types/verification';

/**
 * Candidate Premium's Verified badge (backend services/candidate-trust.ts).
 *
 * Verifying is free for every candidate, and employers see an approved ID
 * check ("ID verified") and each verified job on their own. The Verified
 * badge comes with Candidate Premium, and shows only with the plan AND an
 * ID check that stands: bought with a verified ID, it shows at once;
 * bought without one, it waits until the ID check is approved.
 */

/** The plan feature the Verified badge comes with. */
export const CANDIDATE_BADGE_FEATURE = 'feature.candidate_verified_badge';

/** Under the badge feature wherever plan features are listed. */
export const BADGE_FEATURE_NOTE = 'Shows once your ID is verified (verifying is free).';

export const isBadgeFeature = (key: string | null | undefined): boolean =>
  key === CANDIDATE_BADGE_FEATURE;

/** Where a candidate's own identity check stands. */
export type IdCheckState = 'verified' | 'in_review' | 'changes_requested' | 'none';

/** From the candidate's own requests (GET /verifications/mine). */
export function idCheckStateOf(
  requests: ReadonlyArray<Pick<VerificationRequest, 'type' | 'status' | 'revokedAt'>>,
): IdCheckState {
  const identity = requests.filter((r) => r.type === 'IDENTITY');
  if (identity.some((r) => r.status === 'APPROVED' && !r.revokedAt)) return 'verified';
  if (identity.some((r) => r.status === 'PENDING')) return 'in_review';
  if (identity.some((r) => r.status === 'REQUESTED_CHANGES')) return 'changes_requested';
  return 'none';
}

/** The verification page, opened on the identity form. */
export const ID_CHECK_HREF = '/candidate/verification?start=IDENTITY';

/** What a candidate on Premium is told while the badge waits on their ID check. */
export const BADGE_WAITING_COPY: Record<
  Exclude<IdCheckState, 'verified'>,
  { title: string; body: string; cta: string }
> = {
  none: {
    title: 'Verify your ID to show your Verified badge',
    body: 'Your Verified badge shows to employers once your ID is verified. It is free and takes a few minutes: upload a government photo ID, such as a masked Aadhaar, PAN card or passport.',
    cta: 'Verify my ID',
  },
  in_review: {
    title: 'Your Verified badge is waiting on your ID check',
    body: 'Our team is checking your ID. Your Verified badge shows to employers as soon as it is approved.',
    cta: 'View my ID check',
  },
  changes_requested: {
    title: 'Update your ID check to show your Verified badge',
    body: 'Our team asked for a change to your ID check. Update it, and your Verified badge shows once it is approved.',
    cta: 'Update my ID check',
  },
};
