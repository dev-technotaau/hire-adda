'use client';

import { motion } from 'framer-motion';
import {
  Search,
  FileText,
  Crown,
  UserRound,
  Briefcase,
  ListChecks,
  IndianRupee,
  EyeOff,
  GraduationCap,
} from 'lucide-react';
import OfferingCard, { type OfferingCardData } from '@/components/auth/OfferingCard';
import { PremiumPriceLine } from '@/components/billing/plan-terms/PremiumOffer';
import { ROUTES } from '@/constants/routes';

/**
 * "What Hire Adda Offers" — the candidate (job-seeker) auth (login/register)
 * offerings section. Presents the candidate offering *categories* as premium
 * cards: the paid Premium plan (deep-links to the candidate pricing section)
 * alongside the core free offerings, each with its own contextual CTA.
 *
 * Light-mode only. Sibling of EmployerOfferings.
 */
const CATEGORIES: OfferingCardData[] = [
  {
    title: 'Candidate Premium',
    description:
      'Know exactly how you fit every job, hear first about strong matches, and stand out to recruiters.',
    features: [
      'Match Coach on every job',
      'Instant alerts for strong matches',
      'Fresher and career-move toolkits for your stage',
      'Stage alerts, pay insights, and an anonymous profile for experienced candidates',
      'Top visibility, verified badge & profile boost',
      'Recruiter contact & Call / WhatsApp HR',
    ],
    href: `${ROUTES.BILLING.PRICING_CANDIDATE}#candidate_premium`,
    ctaLabel: 'View plans',
    icon: Crown,
    accent: 'violet',
    badge: 'Premium',
    highlight: true,
    price: <PremiumPriceLine className="mb-4" />,
  },
  {
    title: 'Search & Apply',
    description: 'Browse thousands of live jobs across India and apply in a single click.',
    features: ['Thousands of live jobs', 'One-click apply', 'Smart job alerts'],
    href: ROUTES.PUBLIC.JOBS,
    ctaLabel: 'Browse jobs',
    icon: Search,
    accent: 'blue',
  },
  {
    title: 'Resume Builder',
    description:
      'Turn your profile into a polished, ATS-friendly resume with a live preview: 2 templates free, all 15 with Premium.',
    features: [
      '15 designer templates, ATS-friendly',
      'Your colours, fonts and sections; one page in a click',
      'Free to start, unlimited PDF downloads',
      'A guided first resume for freshers',
    ],
    href: ROUTES.BILLING.PRICING_CANDIDATE,
    ctaLabel: 'Learn more',
    icon: FileText,
    accent: 'emerald',
  },
];

/**
 * Free for every career stage (27 Nov 2026; docs/candidate-career-stage/
 * STAGE-FEATURES.md §9.1): what a fresher and an experienced candidate get
 * for their stage, by group, alongside the offerings above.
 */
const STAGE_GROUPS: OfferingCardData[] = [
  {
    title: 'Jobs for your stage',
    description:
      'Lists that leave out what you can’t apply for, from what each job states, not a guess.',
    features: [
      'Jobs open to freshers, internships included',
      'Jobs at your level, a year either side',
      'Jobs that take your notice period',
      'Jobs open to your degree or batch',
      'Walk-in drives near you',
    ],
    href: ROUTES.AUTH.REGISTER_CANDIDATE,
    ctaLabel: 'Create your free account',
    icon: Briefcase,
    accent: 'blue',
  },
  {
    title: 'Know what employers want',
    description: 'From live jobs at your stage, not opinion.',
    features: [
      'The skills jobs at your stage ask for, and which you list',
      'Companies hiring freshers in your city',
    ],
    href: ROUTES.AUTH.REGISTER_CANDIDATE,
    ctaLabel: 'Create your free account',
    icon: ListChecks,
    accent: 'emerald',
  },
  {
    title: 'Pay you can plan around',
    description: 'What your role and level pay, always with how many jobs it comes from.',
    features: ['Pay for your role and level', 'Shown only where 20 or more jobs back it'],
    href: ROUTES.AUTH.REGISTER_CANDIDATE,
    ctaLabel: 'Create your free account',
    icon: IndianRupee,
    accent: 'amber',
  },
  {
    title: 'A first resume, guided',
    description: 'For freshers: what your resume leads with, and how to write each line.',
    features: [
      'What a fresher’s resume leads with',
      'An example line for each project and internship',
    ],
    href: ROUTES.AUTH.REGISTER_CANDIDATE,
    ctaLabel: 'Create your free account',
    icon: GraduationCap,
    accent: 'violet',
  },
  {
    title: 'Search privately, on your terms',
    description: 'For the experienced: look for your next job without your employer seeing.',
    features: [
      'Hide your profile from your current employer',
      'Serving notice? Say so, with your last day',
      'Back after a break: jobs that welcome it',
    ],
    href: ROUTES.AUTH.REGISTER_CANDIDATE,
    ctaLabel: 'Create your free account',
    icon: EyeOff,
    accent: 'blue',
  },
];

export default function CandidateOfferings() {
  return (
    <section id="candidate-offerings" className="bg-[var(--bg)] px-4 py-16 sm:py-20">
      <div className="mx-auto max-w-7xl">
        {/* ── Header ── */}
        <motion.div
          className="mx-auto max-w-2xl text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
            <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
            For job seekers
          </span>
          <h2 className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
            What Hire Adda Offers
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            Everything you need to land your next job — go Premium to get discovered, search and
            apply to live jobs, and build a standout resume for free.
          </p>
        </motion.div>

        {/* ── Category cards ── */}
        <div className="mt-12 grid grid-cols-1 items-stretch gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map((category, i) => (
            <motion.div
              key={category.title}
              className="h-full"
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.4, delay: Math.min(i * 0.08, 0.4) }}
            >
              <OfferingCard {...category} />
            </motion.div>
          ))}
        </div>

        {/* ── Free for every career stage ── */}
        <motion.div
          className="mx-auto mt-16 max-w-2xl text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          <h3 className="text-2xl font-extrabold text-[var(--text)] sm:text-3xl">
            Free for your career stage
          </h3>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            Fresher or experienced, Hire Adda shapes your jobs, your skills and your pay to where
            you are.
          </p>
        </motion.div>
        <div className="mt-10 grid grid-cols-1 items-stretch gap-6 sm:grid-cols-2 lg:grid-cols-6">
          {STAGE_GROUPS.map((group, i) => (
            <motion.div
              key={group.title}
              // Three, then two centred under them
              className={`h-full lg:col-span-2 ${i === 3 ? 'lg:col-start-2' : ''}`}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.4, delay: Math.min(i * 0.08, 0.4) }}
            >
              <OfferingCard {...group} />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
