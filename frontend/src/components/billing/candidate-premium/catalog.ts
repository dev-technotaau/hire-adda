import {
  BadgeCheck,
  BellRing,
  EyeOff,
  FileUser,
  Footprints,
  GraduationCap,
  IndianRupee,
  PhoneCall,
  Rocket,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

/**
 * Candidate Premium, as the pages tell it (20 Nov 2026): every plan feature
 * (backend seed-plans.ts CAND_PREMIUM, the keys below) in fourteen capabilities (the five for
 * the career stage added 27 Nov 2026),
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
  | 'contact'
  // The career-stage features (27 Nov 2026; STAGE-FEATURES.md §9.1)
  | 'fresher'
  | 'careerMove'
  | 'stageAlerts'
  | 'pay'
  | 'anonymous';

export type PremiumAccent =
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'blue'
  | 'indigo'
  | 'sky'
  | 'teal'
  | 'fuchsia'
  | 'rose'
  | 'orange'
  | 'cyan'
  | 'purple'
  | 'lime'
  | 'slate';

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
  /**
   * Only for this career stage: a holder at the other one isn't pointed to it.
   * (Everyone sees it before buying, where its words say who it's for.)
   */
  stage?: 'FRESHER' | 'EXPERIENCED';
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
  // ── For the candidate's career stage (27 Nov 2026; STAGE-FEATURES.md §9.1) ──
  {
    id: 'fresher',
    title: 'Fresher toolkit',
    tag: 'Your first job',
    description:
      'The one skill that opens the most entry-level jobs near you, a project to prove it, where you stand among freshers, and interview prep for a first job.',
    points: [
      'The skills that open the most entry-level jobs, and how many',
      'A project for each, with the resume line once done',
      'Your standing among freshers who applied',
      'First-job interview prep and a “tell me about yourself” draft from your profile',
    ],
    chips: ['+ SQL: 120 more jobs', 'Project brief', 'Top 25% of freshers'],
    features: ['feature.candidate_fresher_toolkit'],
    icon: GraduationCap,
    accent: 'orange',
    art: 'fresher',
    use: { label: 'Open your dashboard', href: '/candidate' },
    stage: 'FRESHER',
  },
  {
    id: 'career-move',
    title: 'Career-move toolkit',
    tag: 'Your next move',
    description:
      'Plan the move, not just the next job: each job’s pay against your current CTC, the next-level roles you’re close to, and where you stand at your level.',
    points: [
      'Pay against your current CTC on jobs that show it',
      'Next-level roles you’re one step from, and the step',
      'Your standing among applicants with similar years',
    ],
    chips: ['+25–40% over your CTC', 'Senior roles: add Power BI'],
    features: ['feature.candidate_career_toolkit'],
    icon: TrendingUp,
    accent: 'cyan',
    art: 'careerMove',
    use: { label: 'Open your dashboard', href: '/candidate' },
    stage: 'EXPERIENCED',
  },
  {
    id: 'stage-alerts',
    title: 'Stage alerts',
    tag: 'Hear in time',
    description:
      'Within the hour: a walk-in drive opening near you, a job that takes your notice period, a new job open to your degree and batch.',
    points: [
      'Walk-in drives near you, with the date and venue',
      'Jobs that take your notice period, counted from your last day',
      'New jobs open to your degree, field or batch',
    ],
    chips: ['Walk-in near you', '30-day notice', '2026 batch'],
    features: ['feature.candidate_stage_alerts'],
    icon: BellRing,
    accent: 'purple',
    art: 'stageAlerts',
    use: { label: 'Turn on stage alerts', href: '/candidate' },
  },
  {
    id: 'pay',
    title: 'Pay insights',
    tag: 'Know your worth',
    description:
      'What your role and level pay in your city and across India, by company size, and where your own pay sits, from jobs that state their pay.',
    points: [
      'Pay in your city and across India',
      'Pay by company size',
      'Where your current or expected pay sits',
      'Always with how many jobs it comes from',
    ],
    chips: ['₹4–6 LPA', 'By city', 'By company size'],
    features: ['feature.candidate_pay_insights'],
    icon: IndianRupee,
    accent: 'lime',
    art: 'pay',
    use: { label: 'See your pay', href: '/candidate' },
  },
  {
    // Not for freshers (EP4): the description says who it's for on every card,
    // and where a holder uses it, a fresher's list leaves it out
    // (CandidatePremiumShowcase)
    id: 'anonymous',
    title: 'Anonymous profile',
    tag: 'Search quietly',
    description:
      'For experienced candidates: employers see your experience and skills, not your name, photo, current company or contact details, until you accept their request to connect.',
    points: [
      'Name, photo, company and contact kept back',
      'Employers ask to connect; you decide',
      'Employers you applied to see you as before',
    ],
    chips: ['Senior Data Analyst · 6 years', 'Request to connect'],
    features: ['feature.candidate_anonymous_profile'],
    icon: EyeOff,
    accent: 'slate',
    art: 'anonymous',
    use: { label: 'Turn it on in Settings', href: '/candidate/settings?tab=privacy' },
    stage: 'EXPERIENCED',
  },
  {
    id: 'visibility',
    title: 'Top visibility & Profile Boost',
    tag: 'Get seen',
    description:
      'Rise to the top of recruiter searches for your skills, and boost your profile for 7 days a month whenever you’re ready.',
    points: [
      'Top of recruiter searches for your skills',
      '7 days of Profile Boost (21 with 3 months), started when you choose',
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
    title: 'Premium Resume Builder',
    tag: 'Stand out',
    description:
      'All 15 resume templates and full design control, built from your profile with a live preview, plus 5 AI resume parses a month so every new version fills your profile.',
    points: [
      '13 premium templates: Executive, Modern, Minimal, Tech, Horizon, Duo, Campus, Studio, Chronicle, Scholar, Metro, Vertex and Prestige',
      'Any colour, every font pairing and fine-tuned margins, lines and spacing',
      'Up to 5 resume versions, each with its own title, summary and chosen entries',
      '5 AI resume parses a month (1 on the free plan)',
    ],
    chips: ['15 templates', 'Any colour', '9 font pairings', '5 versions'],
    features: ['feature.candidate_ai_resume_premium', 'feature.resume_parse'],
    icon: FileUser,
    accent: 'fuchsia',
    art: 'resume',
    use: { label: 'Open the Resume Builder', href: '/candidate/resume-builder' },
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

/**
 * The comparison table's anchor: every link to the table uses this. It must
 * not start with `premium-`, as the cards' anchors do (`premium-coach`). It
 * was `premium-compare`, also the "How you compare" card's, which comes first
 * on the page, so links to the table landed on that card (30 Nov 2026).
 */
export const PREMIUM_COMPARISON_ID = 'free-vs-premium';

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
    // The career-stage features (27 Nov 2026; STAGE-FEATURES.md §9.1)
    group: 'Your career stage',
    rows: [
      {
        label: 'Jobs open to freshers, at your level, taking your notice, open to your batch',
        free: true,
        premium: true,
      },
      {
        label: 'What jobs at your stage ask for; companies hiring freshers',
        free: true,
        premium: true,
      },
      { label: 'Walk-in drives near you', free: true, premium: true },
      { label: 'A guided first resume', free: true, premium: true },
      {
        label: 'Pay for your role and level',
        free: 'Across India',
        premium: 'By city, company size and your own pay',
      },
      {
        label: 'Alerts for walk-ins, your notice period and your batch',
        free: false,
        premium: true,
      },
      {
        label: 'The skills that open the most jobs, and a project for each',
        free: false,
        premium: true,
      },
      { label: 'Next-level roles you’re close to', free: false, premium: true },
      { label: 'Pay against your current CTC on every job with pay', free: false, premium: true },
      { label: 'Your standing among freshers or people at your level', free: false, premium: true },
      { label: 'Interview prep for a first job', free: false, premium: true },
      {
        label: 'Anonymous profile until you accept an employer (experienced candidates)',
        free: false,
        premium: true,
      },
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
      // For one month; 3 months come with 21 (lib/plan-terms.ts)
      { label: 'Profile Boost', free: false, premium: '7 days a month' },
      { label: 'Verified badge', free: false, premium: 'With a free ID check' },
    ],
  },
  {
    group: 'Resume',
    rows: [
      { label: 'Resume templates', free: '2', premium: 'All 15' },
      { label: 'Live preview of your own resume', free: true, premium: true },
      { label: 'Colours', free: '8', premium: '16 + any colour' },
      { label: 'Font pairings', free: '3', premium: 'All 9' },
      { label: 'Text size, spacing, page size and date style', free: true, premium: true },
      {
        label: 'Length for long profiles: full, focused, brief or one page',
        free: true,
        premium: true,
      },
      { label: 'Page numbers on longer resumes', free: true, premium: true },
      { label: 'Photo, contact details and sections shown your way', free: true, premium: true },
      { label: 'Reorder and rename sections', free: true, premium: true },
      { label: 'Fine-tuned margins, line height and spacing', free: false, premium: true },
      { label: 'Skill bars and dots, sidebar layouts', free: false, premium: true },
      { label: 'Hide single entries, a title and summary per resume', free: false, premium: true },
      { label: 'Saved resume versions', free: '1', premium: '5' },
      { label: 'PDF and plain-text downloads', free: 'Unlimited', premium: 'Unlimited' },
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
    // The career-stage features (27 Nov 2026; STAGE-FEATURES.md §9.1)
    id: 'stage',
    title: 'For your career stage',
    icon: GraduationCap,
    keys: [
      'feature.candidate_fresher_toolkit',
      'feature.candidate_career_toolkit',
      'feature.candidate_stage_alerts',
      'feature.candidate_pay_insights',
      'feature.candidate_anonymous_profile',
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

/** The Candidate Premium plan's code. */
export { CANDIDATE_PREMIUM_CODE } from '@/constants/billing';
