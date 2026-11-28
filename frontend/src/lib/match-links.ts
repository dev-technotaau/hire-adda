import type { ApplicantStanding, MatchLabel, ProfileSection } from '@/types/match';

/** The word for a score, as the match engine gives it: Excellent 85+, Strong 70+, Good 55+, Fair 40+. */
export function matchLabelFor(score: number): MatchLabel {
  if (score >= 85) return 'Excellent';
  if (score >= 70) return 'Strong';
  if (score >= 55) return 'Good';
  if (score >= 40) return 'Fair';
  return 'Low';
}

/**
 * Small readers for Candidate Premium's matching pages (20 Nov 2026): where
 * on the profile a coach step is made, and how a standing among applicants
 * reads (a band, never a count).
 */

/** The candidate profile section a step is made in (the profile page's `?section=`). */
const SECTION_OF: Record<ProfileSection, string> = {
  skills: 'skills',
  roles: 'preferences',
  locations: 'preferences',
  // Expected salary and the notice period are under Experience (27 Nov 2026:
  // these went to Preferences, which doesn't have them)
  salary: 'experience',
  jobTypes: 'preferences',
  workModes: 'preferences',
  notice: 'experience',
  shift: 'preferences',
  languages: 'languages',
  licence: 'personal',
  education: 'education',
  experience: 'experience',
};

/** Where on the profile to make a step. */
export function profileHref(section?: ProfileSection, focus?: string): string {
  if (!section) return '/candidate/profile';
  return `/candidate/profile?section=${SECTION_OF[section]}${focus ? `&focus=${encodeURIComponent(focus)}` : ''}`;
}

/** How a standing among applicants reads. */
/** "Top 25% of freshers who applied", by match (STAGE-FEATURES FP3, EP3) */
export function peerStandingText(peers: NonNullable<ApplicantStanding['peers']>): string | null {
  if (peers.tooFew || !peers.band) return null;
  const share =
    peers.band === 'TOP_10'
      ? 'Top 10%'
      : peers.band === 'TOP_25'
        ? 'Top 25%'
        : peers.band === 'TOP_50'
          ? 'Top half'
          : 'Lower half';
  return `${share} of ${peers.label} who applied`;
}

export function standingText(standing: ApplicantStanding): string {
  if (standing.tooFew || !standing.band) return 'Too few applicants to compare yet';
  switch (standing.band) {
    case 'TOP_10':
      return 'Top 10% of applicants by match';
    case 'TOP_25':
      return 'Top 25% of applicants by match';
    case 'TOP_50':
      return 'Top half of applicants by match';
    default:
      return 'Lower half of applicants by match';
  }
}
