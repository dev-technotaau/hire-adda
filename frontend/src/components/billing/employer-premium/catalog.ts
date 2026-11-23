import {
  BellRing,
  ClipboardCheck,
  Footprints,
  Gauge,
  ListOrdered,
  Scale,
  Search,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

/**
 * The employer plans' matching, as the pages tell it (20 Nov 2026): the
 * features the job plans (Standard, Premium) and the CV database plans (Lite,
 * Pro, Enterprise) gained (backend seed-plans.ts, the keys below) as eight
 * capabilities, each with its illustration, the words for it, the plans that
 * have it and where a holder uses it; the plans side by side; and a plan's
 * features in groups. The plan cards and checkout list the features from the
 * plan itself; this says what they do. Keep both in step when a plan changes.
 */

export type EmployerArtName =
  | 'breakdown'
  | 'coach'
  | 'closeFits'
  | 'alerts'
  | 'priorities'
  | 'benchmark'
  | 'matchedFirst'
  | 'cvTools';

export type EmployerAccent =
  | 'blue'
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'indigo'
  | 'teal'
  | 'sky'
  | 'rose';

/** Which plans have a capability: the job plans, the CV plans, or both. */
export type EmployerPlanLine = 'jobs' | 'cv';

export interface EmployerCapability {
  /** Its anchor on the pricing page (`employer-<id>`) */
  id: string;
  title: string;
  /** On the illustration: what it is, in a word or two */
  tag: string;
  description: string;
  points: string[];
  chips: string[];
  /** The plan features it is (seed-plans.ts keys) */
  features: string[];
  /** The plans that have it, in words ("Standard & Premium") */
  plans: string;
  /** The plan lines it belongs to */
  lines: EmployerPlanLine[];
  /** The plan to buy for it */
  planCode: string;
  icon: LucideIcon;
  accent: EmployerAccent;
  art: EmployerArtName;
  /** Where a holder uses it */
  use: { label: string; href: string };
}

export const EMPLOYER_STANDARD_CODE = 'EMP_STANDARD';
export const EMPLOYER_PREMIUM_CODE = 'EMP_PREMIUM';
export const CV_LITE_CODE = 'CVDB_LITE';
export const CV_PRO_CODE = 'CVDB_PRO';
export const CV_ENTERPRISE_CODE = 'CVDB_ENTERPRISE';

/** The plans whose pages tell the matching (the job plans and the CV plans). */
export const EMPLOYER_MATCHING_PLAN_CODES = new Set([
  EMPLOYER_STANDARD_CODE,
  EMPLOYER_PREMIUM_CODE,
  CV_LITE_CODE,
  CV_PRO_CODE,
  CV_ENTERPRISE_CODE,
]);

/** The plan categories whose pages tell it. */
export const EMPLOYER_MATCHING_CATEGORIES = new Set([
  'EMPLOYER_JOB_POST',
  'EMPLOYER_CV_DATABASE',
  'EMPLOYER_CV_ENTERPRISE_CUSTOM',
]);

/** A plan line, from a plan's category. */
export function lineOfCategory(category: string | null | undefined): EmployerPlanLine | null {
  if (category === 'EMPLOYER_JOB_POST') return 'jobs';
  if (category === 'EMPLOYER_CV_DATABASE' || category === 'EMPLOYER_CV_ENTERPRISE_CUSTOM') {
    return 'cv';
  }
  return null;
}

export const EMPLOYER_CAPABILITIES: EmployerCapability[] = [
  {
    id: 'breakdown',
    title: 'Applicant breakdown & verdict',
    tag: 'Why and why not',
    description:
      'See exactly how each applicant fits your job: every requirement met, close or missing, what holds their match down, and a clear verdict.',
    points: [
      'Every requirement checked: met, close or missing',
      'Shortlist, worth a look, a stretch or not a fit',
      'The one change to the job that would lift them most',
    ],
    chips: ['Met', 'Close', 'Missing', 'Shortlist'],
    features: ['feature.applicant_breakdown'],
    plans: 'Standard, Premium, CV Pro & Enterprise',
    lines: ['jobs', 'cv'],
    planCode: EMPLOYER_STANDARD_CODE,
    icon: ClipboardCheck,
    accent: 'blue',
    art: 'breakdown',
    use: { label: 'Open your applicants', href: '/employer/applications' },
  },
  {
    id: 'coach',
    title: 'Job coach: what limits your job',
    tag: 'Reach more',
    description:
      'Before and after you post: how many people fit the job, what rules most of them out, and the changes that would reach more of them, each scored.',
    points: [
      'Strong and good matches among people like your job',
      'What rules out those who fit on role and skills',
      'What people in the role have and expect',
    ],
    chips: ['Wider range', 'Nice to have', 'Another city'],
    features: ['feature.job_coach'],
    plans: 'Standard & Premium',
    lines: ['jobs'],
    planCode: EMPLOYER_STANDARD_CODE,
    icon: Gauge,
    accent: 'violet',
    art: 'coach',
    use: { label: 'Open a job', href: '/employer/jobs' },
  },
  {
    id: 'priorities',
    title: 'Hiring priorities in every list',
    tag: 'Your way',
    description:
      'Say what matters most for a job and its applicants, matches and CV search follow it. The match scores stay the same.',
    points: [
      'Up to three per job, most important first',
      'Joining soon, close by, within budget and more',
      'Applicants, matched candidates and CV search follow it',
    ],
    chips: ['Can join soon', 'Close by', 'Within budget'],
    features: ['feature.hiring_priorities'],
    plans: 'Standard, Premium, CV Pro & Enterprise',
    lines: ['jobs', 'cv'],
    planCode: EMPLOYER_STANDARD_CODE,
    icon: ListOrdered,
    accent: 'teal',
    art: 'priorities',
    use: { label: 'Set a job’s priorities', href: '/employer/jobs' },
  },
  {
    id: 'close-fits',
    title: 'Close fits: one change away',
    tag: 'Hidden talent',
    description:
      'People your job fits a little whom one change to it would make a good match, each with that change and the score they’d reach.',
    points: [
      'A wider range, a skill made nice to have, another city',
      'Grouped by the change, with the score each reaches',
      'Unlock their contact from the job page',
    ],
    chips: ['54% → 68%', 'One change'],
    features: ['feature.close_fits'],
    plans: 'Premium, CV Pro & Enterprise',
    lines: ['jobs', 'cv'],
    planCode: EMPLOYER_PREMIUM_CODE,
    icon: Footprints,
    accent: 'emerald',
    art: 'closeFits',
    use: { label: 'Open a live job', href: '/employer/jobs' },
  },
  {
    id: 'alerts',
    title: 'Instant alerts for strong matches',
    tag: 'Hear first',
    description:
      'People who fit your job 80% or more reach you right away, not in tomorrow’s digest, and strong applicants are flagged as they apply.',
    points: [
      'In the app, by push, email and WhatsApp',
      'Up to 5 instant alerts a day',
      'Your quiet hours always respected',
    ],
    chips: ['80%+ matches', 'WhatsApp', 'Push'],
    features: ['feature.strong_match_alerts'],
    plans: 'Premium',
    lines: ['jobs'],
    planCode: EMPLOYER_PREMIUM_CODE,
    icon: BellRing,
    accent: 'amber',
    art: 'alerts',
    use: { label: 'See your jobs', href: '/employer/jobs' },
  },
  {
    id: 'benchmark',
    title: 'How your job compares',
    tag: 'Market view',
    description:
      'Your pay, the experience and skills you ask, and your applicants’ fit and interest, beside similar jobs at other companies.',
    points: [
      'Pay, experience and must-haves beside the market',
      'Applicant quality and interest beside similar jobs',
      'Bands only, never counts or names',
    ],
    chips: ['Top 25% pay', 'Asks more', 'Lower half'],
    features: ['feature.job_benchmark'],
    plans: 'Premium',
    lines: ['jobs'],
    planCode: EMPLOYER_PREMIUM_CODE,
    icon: Scale,
    accent: 'indigo',
    art: 'benchmark',
    use: { label: 'Open a live job', href: '/employer/jobs' },
  },
  {
    id: 'matched-first',
    title: 'Matched first among equal fits',
    tag: 'Seen first',
    description:
      'Paid jobs lead a candidate’s equally good matches in their recommendations and alerts, on top of the search boosts. Never above a better fit.',
    points: [
      'Premium jobs first, then Standard, among equal fits',
      'In recommendations, one-step lists and alerts',
      'Plus Top Listing Boost or Top Search Visibility',
    ],
    chips: ['Top of search', 'Matched first'],
    features: ['feature.top_listing_boost', 'feature.top_search_visibility'],
    plans: 'Standard & Premium',
    lines: ['jobs'],
    planCode: EMPLOYER_PREMIUM_CODE,
    icon: Trophy,
    accent: 'sky',
    art: 'matchedFirst',
    use: { label: 'Post a job', href: '/employer/jobs/new' },
  },
  {
    id: 'cv-tools',
    title: 'CV search by fit to your jobs',
    tag: 'Search smarter',
    description:
      'Rank any search by fit to one of your jobs, keep only strong matches, people with every must-have or close fits, and hear which new people fit.',
    points: [
      'Ranked by fit, with the top reasons on every result',
      'Minimum match, every must-have, close fits',
      'Saved-search alerts that count the strong fits',
    ],
    chips: ['70%+ match', 'Every must-have', 'Close fits'],
    features: ['feature.cv_fit_ranking', 'feature.fit_search_alerts', 'feature.advanced_filters'],
    plans: 'Every CV plan (more on Pro & Enterprise)',
    lines: ['cv'],
    planCode: CV_PRO_CODE,
    icon: Search,
    accent: 'rose',
    art: 'cvTools',
    use: { label: 'Search the CV database', href: '/employer/candidates' },
  },
];

/** A row of the plans side by side: true included, false not, text a level. */
export interface PlanComparisonRow {
  label: string;
  values: [boolean | string, boolean | string, boolean | string];
}

export interface PlanComparisonTable {
  id: EmployerPlanLine;
  title: string;
  subtitle: string;
  columns: [string, string, string];
  /** The column the brand tints (the plan most take) */
  highlight: 0 | 1 | 2;
  /** Where each column's plan is bought */
  codes: [string | null, string | null, string | null];
  groups: Array<{ group: string; rows: PlanComparisonRow[] }>;
}

export const EMPLOYER_COMPARISONS: PlanComparisonTable[] = [
  {
    id: 'jobs',
    title: 'Job plans, side by side',
    subtitle:
      'Every plan shows each applicant’s match and why. Standard explains every requirement and coaches the job; Premium finds the people you’d miss and tells you first.',
    columns: ['Free', 'Standard', 'Premium'],
    highlight: 2,
    codes: [null, EMPLOYER_STANDARD_CODE, EMPLOYER_PREMIUM_CODE],
    groups: [
      {
        group: 'Understanding applicants',
        rows: [
          { label: 'Match score on every applicant', values: [true, true, true] },
          { label: 'Top reasons and the main gap', values: [true, true, true] },
          { label: 'Best-match order for a job’s applicants', values: [true, true, true] },
          {
            label: 'Every requirement checked, a verdict, the change that lifts them',
            values: ['Preview', true, true],
          },
          { label: 'Hiring priorities in every list', values: [false, true, true] },
        ],
      },
      {
        group: 'Coaching the job',
        rows: [
          {
            label: 'Job coach: what limits it, changes that reach more',
            values: ['One line', true, true],
          },
          { label: 'What people in the role have and expect', values: [false, true, true] },
          { label: 'Close fits: one change from a good match', values: [false, false, true] },
          { label: 'How your job compares with similar jobs', values: [false, false, true] },
        ],
      },
      {
        group: 'Alerts & reach',
        rows: [
          {
            label: 'New people who fit your jobs',
            values: ['Daily digest', 'Daily digest', 'Instant for 80%+'],
          },
          { label: 'Strong applicants flagged as they apply', values: [false, false, true] },
          {
            label: 'Placement',
            values: ['Standard', 'Top listing boost', 'Top search visibility'],
          },
          { label: 'Ahead of equal fits in candidates’ matches', values: [false, true, true] },
        ],
      },
      {
        group: 'The plan',
        rows: [
          { label: 'Job posts', values: ['1', '1', '3'] },
          { label: 'Days live', values: ['7', '15', '30'] },
          { label: 'Applications', values: ['Up to 50', 'Up to 250', 'Unlimited'] },
          { label: 'CV unlocks for your matches', values: [false, '10', '20'] },
        ],
      },
    ],
  },
  {
    id: 'cv',
    title: 'CV database plans, side by side',
    subtitle:
      'Every CV plan ranks the database by fit to your jobs. Pro and Enterprise add the full breakdown, close fits and alerts that count the strong fits.',
    columns: ['CV Lite', 'CV Pro', 'Enterprise'],
    highlight: 1,
    codes: [CV_LITE_CODE, CV_PRO_CODE, CV_ENTERPRISE_CODE],
    groups: [
      {
        group: 'Searching by fit',
        rows: [
          { label: 'Results ranked by fit to one of your jobs', values: [true, true, true] },
          { label: 'Minimum-match filter', values: [true, true, true] },
          { label: 'Top reasons on every result', values: [true, true, true] },
          { label: 'Every must-have skill filter', values: [false, true, true] },
          { label: 'Close fits for a job', values: [false, true, true] },
          { label: 'Your job’s hiring priorities in the order', values: [false, true, true] },
        ],
      },
      {
        group: 'Understanding people',
        rows: [
          {
            label: 'Full breakdown and verdict on every profile',
            values: ['Preview', true, true],
          },
        ],
      },
      {
        group: 'Alerts',
        rows: [
          {
            label: 'Saved-search alerts',
            values: ['New people', 'With strong fits', 'With strong fits'],
          },
          { label: 'Saved searches read for alerts', values: ['5', '5', '10'] },
        ],
      },
      {
        group: 'The plan',
        rows: [
          { label: 'CV unlocks', values: ['200', '500', '1000+'] },
          // Enterprise: set per offer, a number or unlimited (22 Nov 2026)
          { label: 'Search results', values: ['500', '1,500', 'Custom'] },
          { label: 'Advanced filters', values: [false, true, true] },
          { label: 'Team accounts', values: [false, false, true] },
        ],
      },
    ],
  },
];

/** A plan's features in groups, for the checkout and the plan page (unknown keys: "More"). */
export const EMPLOYER_FEATURE_GROUPS: Array<{
  id: string;
  title: string;
  icon: LucideIcon;
  keys: string[];
}> = [
  {
    id: 'understand',
    title: 'Understand every applicant',
    icon: ClipboardCheck,
    keys: ['feature.applicant_breakdown', 'feature.hiring_priorities'],
  },
  {
    id: 'reach',
    title: 'Reach the right people',
    icon: Gauge,
    keys: [
      'feature.job_coach',
      'feature.close_fits',
      'feature.job_benchmark',
      'feature.cv_fit_ranking',
      'feature.advanced_filters',
      'feature.basic_filters',
    ],
  },
  {
    id: 'first',
    title: 'Hear first, get seen first',
    icon: BellRing,
    keys: [
      'feature.strong_match_alerts',
      'feature.fit_search_alerts',
      'feature.top_listing_boost',
      'feature.top_search_visibility',
      'feature.urgent_hiring_badge',
    ],
  },
  {
    id: 'plan',
    title: 'The plan',
    icon: Trophy,
    keys: [
      'feature.job_post',
      'feature.job_validity',
      'feature.job_locations',
      'feature.applications',
      'feature.unlimited_applications',
      'feature.cv_db_access',
      'feature.cv_unlock',
      'feature.cv_unlock_unlimited',
      'feature.search_result',
      'feature.search_unlimited',
      'feature.cv_validity',
      'feature.contact_details',
      'feature.single_seat',
      'feature.multi_seat',
      'feature.bulk_download',
    ],
  },
];
