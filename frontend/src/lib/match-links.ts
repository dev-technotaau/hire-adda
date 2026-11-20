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
  salary: 'preferences',
  jobTypes: 'preferences',
  workModes: 'preferences',
  notice: 'preferences',
  shift: 'preferences',
  languages: 'languages',
  licence: 'personal',
  education: 'education',
  experience: 'experience',
};

/** Where on the profile to make a step. */
export function profileHref(section?: ProfileSection): string {
  return section ? `/candidate/profile?section=${SECTION_OF[section]}` : '/candidate/profile';
}

/** How a standing among applicants reads. */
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
