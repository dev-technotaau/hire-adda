import {
  BadgeCheck,
  BellRing,
  FileText,
  Footprints,
  PhoneCall,
  Rocket,
  SlidersHorizontal,
  Target,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

/**
 * Candidate Premium, as the pages tell it (20 Nov 2026): every plan feature
 * (backend seed-plans.ts CAND_PREMIUM, the keys below) in nine capabilities,
 * each with its illustration, the words for it, and where a holder uses it;
 * the free plan beside Premium; and the plan's features in groups. The plan
 * cards and checkout list the features from the plan itself; this says
 * what they do. Keep both in step when the plan changes.
 */

export type PremiumArtName =
  | 'coach'
  | 'oneStep'
  | 'alerts'
  | 'priorities'
  | 'compare'
  | 'visibility'
  | 'verified'
  | 'resume'
  | 'contact';

export type PremiumAccent =
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'blue'
  | 'indigo'
  | 'sky'
  | 'teal'
  | 'fuchsia'
  | 'rose';

export interface PremiumCapability {
  /** Its anchor on the pricing page (`premium-<id>`) */
  id: string;
  title: string;
  /** On the illustration: what it is, in a word or two */
  tag: string;
  description: string;
  points: string[];
  chips: string[];
  /** The plan features it is (seed-plans.ts keys) */
  features: string[];
  icon: LucideIcon;
  accent: PremiumAccent;
  art: PremiumArtName;
  /** Where a holder uses it */
  use: { label: string; href: string };
}

export const PREMIUM_CAPABILITIES: PremiumCapability[] = [
  {
    id: 'coach',
    title: 'Match Coach on every job',
    tag: 'Why and why not',
    description:
      'See exactly how you fit each job: every requirement checked against your profile, what holds your match down, and the steps that would raise it.',
    points: [
      'Every requirement checked: met, partly met or missing',
      'Steps that raise your match, each with its new score',
      'A clear verdict and a ready application note',
    ],
    chips: ['Met', 'Partly met', 'Missing', 'Apply now'],
    features: ['feature.candidate_match_coach'],
    icon: Target,
    accent: 'violet',
    art: 'coach',
    use: { label: 'Open any job', href: '/candidate/jobs' },
  },
  {
    id: 'one-step',
    title: 'One step away & skill gaps',
    tag: 'What you’re missing',
    description:
      'Find the jobs one true change to your profile would make a good match, and the skills your target role asks for most that you don’t list yet.',
    points: [
      'Jobs at 35–54% that one step lifts to 60% or more',
      'The skills your target role asks for most',
      'How many more jobs each skill would open up',
    ],
    chips: ['Add a skill', 'Open to relocating', 'Join sooner'],
    features: ['feature.candidate_one_step_jobs', 'feature.candidate_skill_gaps'],
    icon: Footprints,
    accent: 'emerald',
    art: 'oneStep',
    use: { label: 'See jobs one step away', href: '/candidate/recommendations?view=one-step' },
  },
  {
    id: 'alerts',
    title: 'Instant alerts for strong matches',
    tag: 'Hear first',
    description:
      'Jobs that fit you 70% or more reach you right away, not in tomorrow’s digest, so you can apply while the job is fresh.',
    points: [
      'In the app, by push, email and WhatsApp',
      'Up to 3 instant alerts a day',
      'Your quiet hours always respected',
    ],
    chips: ['70%+ matches', 'WhatsApp', 'Push', 'Email'],
    features: ['feature.candidate_priority_alerts'],
    icon: BellRing,
    accent: 'amber',
    art: 'alerts',
    use: { label: 'See your matches', href: '/candidate/recommendations' },
  },
  {
    id: 'priorities',
    title: 'Your priorities, your search',
    tag: 'Your way',
    description:
      'Tell us what matters most and every list follows it; search by match, by the jobs you qualify for, or by jobs one step away.',
    points: [
      'Up to 3 priorities, most important first',
      'Search filters: 60%, 70% or 80% and up',
      'Only the jobs you qualify for, in one tap',
    ],
    chips: ['Better pay', 'Remote work', 'Close to me', 'A step up'],
    features: ['feature.candidate_smart_ranking', 'feature.candidate_search_filters'],
    icon: SlidersHorizontal,
    accent: 'blue',
    art: 'priorities',
    use: { label: 'Set your priorities', href: '/candidate/recommendations' },
  },
  {
    id: 'compare',
    title: 'How you compare, matched first',
    tag: 'Your standing',
    description:
      'See where your match sits among each job’s applicants, and lead equal fits whenever employers look at their matches.',
    points: [
      'Your band: top 10%, top 25% or top half',
      'Ahead of equal fits in job matches and applicant lists',
      'Never a count of anyone',
    ],
    chips: ['Top 25%', 'Matched first'],
    features: ['feature.candidate_applicant_standing', 'feature.candidate_top_visibility'],
    icon: Trophy,
    accent: 'indigo',
    art: 'compare',
    use: { label: 'See your applications', href: '/candidate/applications' },
  },
  {
    id: 'visibility',
    title: 'Top visibility & Profile Boost',
    tag: 'Get seen',
    description:
      'Rise to the top of recruiter searches for your skills, and boost your profile for 7 days whenever you’re ready.',
    points: [
      'Top of recruiter searches for your skills',
      '7 days of Profile Boost, started when you choose',
      'More recruiters see your profile while it runs',
    ],
    chips: ['Top of search', '7-day boost'],
    features: ['feature.candidate_top_visibility', 'feature.candidate_profile_boost'],
    icon: Rocket,
    accent: 'sky',
    art: 'visibility',
    use: { label: 'Start your boost', href: '/candidate' },
  },
  {
    id: 'verified',
    title: 'Verified badge',
    tag: 'Trusted',
    description:
      'Show recruiters you’re real: the Verified badge on your profile, applications and search results, once your ID is verified.',
    points: [
      'On your profile, applications and search results',
      'A free, one-time ID check',
      'Trust before the first call',
    ],
    chips: ['Verified', 'ID checked'],
    features: ['feature.candidate_verified_badge'],
    icon: BadgeCheck,
    accent: 'teal',
    art: 'verified',
    use: { label: 'Verify your ID', href: '/candidate/verification' },
  },
  {
    id: 'resume',
    title: 'AI Resume Premium',
    tag: 'Stand out',
    description:
      'Four premium resume templates laid out from your profile, and 5 AI resume parses a month so every new version fills your profile.',
    points: [
      'Modern, Executive, Minimal and Tech templates',
      '5 AI resume parses a month (1 on the free plan)',
      'Built from your profile, no retyping',
    ],
    chips: ['Modern', 'Executive', 'Minimal', 'Tech'],
    features: ['feature.candidate_ai_resume_premium', 'feature.resume_parse'],
    icon: FileText,
    accent: 'fuchsia',
    art: 'resume',
    use: { label: 'Open your resume', href: '/candidate/profile?section=resume' },
  },
  {
    id: 'contact',
    title: 'Talk to the people hiring',
    tag: 'Direct lines',
    description:
      'Reach recruiters directly: their contact once you’re shortlisted, Call or WhatsApp HR on jobs that offer it, and priority support from our team.',
    points: [
      'The recruiter’s name, email and phone when shortlisted',
      'Call or WhatsApp HR on walk-in, urgent and entry-level jobs',
      'Priority WhatsApp support',
    ],
    chips: ['Call HR', 'WhatsApp HR', 'Priority support'],
    features: [
      'feature.recruiter_contact',
      'feature.direct_hr_contact',
      'feature.whatsapp_priority',
    ],
    icon: PhoneCall,
    accent: 'rose',
    art: 'contact',
    use: { label: 'See your applications', href: '/candidate/applications' },
  },
];

/** A row of the free plan beside Premium: true included, false not, text a level. */
export interface ComparisonRow {
  label: string;
  free: boolean | string;
  premium: boolean | string;
}

export const PREMIUM_COMPARISON: Array<{ group: string; rows: ComparisonRow[] }> = [
  {
    group: 'Matching',
    rows: [
      { label: 'Match score and reasons on every job', free: true, premium: true },
      {
        label: 'Match Coach: every requirement, steps with scores, a verdict, a note',
        free: 'Preview',
        premium: true,
      },
      { label: 'Jobs one step from a good match', free: false, premium: true },
      { label: 'Skill gaps for your target role', free: false, premium: true },
      { label: 'Your priorities in every list', free: false, premium: true },
      { label: 'Search by match & jobs you qualify for', free: false, premium: true },
      { label: 'How you compare among applicants', free: false, premium: true },
    ],
  },
  {
    group: 'Alerts',
    rows: [
      { label: 'Job match alerts', free: 'Daily digest', premium: 'Instant for 70%+ matches' },
      { label: 'Saved-search job alerts', free: true, premium: true },
    ],
  },
  {
    group: 'Getting seen',
    rows: [
      { label: 'Recruiter search ranking', free: 'Standard', premium: 'Top visibility' },
      { label: 'Ahead of equal fits on employers’ lists', free: false, premium: true },
      { label: 'Profile Boost', free: false, premium: '7 days' },
      { label: 'Verified badge', free: false, premium: 'With a free ID check' },
    ],
  },
  {
    group: 'Resume',
    rows: [
      { label: 'Resume templates', free: '1', premium: '5' },
      { label: 'AI resume parses', free: '1 a month', premium: '5 a month' },
    ],
  },
  {
    group: 'Contact & support',
    rows: [
      { label: 'Recruiter contact when shortlisted', free: false, premium: true },
      { label: 'Call or WhatsApp HR directly', free: false, premium: true },
      { label: 'Support', free: 'Standard', premium: 'Priority WhatsApp' },
    ],
  },
];

/** The plan's features in groups, for the checkout and the plan page (unknown keys: "More"). */
export const PREMIUM_FEATURE_GROUPS: Array<{
  id: string;
  title: string;
  icon: LucideIcon;
  keys: string[];
}> = [
  {
    id: 'match',
    title: 'Matching that understands you',
    icon: Target,
    keys: [
      'feature.candidate_match_coach',
      'feature.candidate_one_step_jobs',
      'feature.candidate_skill_gaps',
      'feature.candidate_smart_ranking',
      'feature.candidate_search_filters',
      'feature.candidate_applicant_standing',
    ],
  },
  {
    id: 'first',
    title: 'Hear first, get seen first',
    icon: BellRing,
    keys: [
      'feature.candidate_priority_alerts',
      'feature.candidate_top_visibility',
      'feature.candidate_profile_boost',
    ],
  },
  {
    id: 'standout',
    title: 'Stand out',
    icon: BadgeCheck,
    keys: [
      'feature.candidate_verified_badge',
      'feature.candidate_ai_resume_premium',
      'feature.resume_parse',
    ],
  },
  {
    id: 'contact',
    title: 'Talk to the people hiring',
    icon: PhoneCall,
    keys: ['feature.recruiter_contact', 'feature.direct_hr_contact', 'feature.whatsapp_priority'],
  },
];

/** The Candidate Premium plan's code (seed-plans.ts). */
export const CANDIDATE_PREMIUM_CODE = 'CAND_PREMIUM';
