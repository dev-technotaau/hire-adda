'use client';

import { useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Crown, Check, Zap, ArrowRight, Headset } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { usePricingHref } from '@/lib/pricing-href';
import { CANDIDATE_PREMIUM_CODE, PLAN_CODE_CATEGORY } from '@/constants/billing';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useCandidatePremium } from '@/hooks/use-candidate-premium';
import {
  checkoutHref as checkoutFor,
  creditLines,
  monthsLabel,
  optionFor,
  textForTerm,
} from '@/lib/plan-terms';
import { formatPaise } from '@/types/billing';
import TermPicker from '@/components/billing/plan-terms/TermPicker';

/**
 * Feature → recommended plan + benefit copy. Drives the upgrade modal so
 * each entry point gets context-tailored messaging instead of a generic
 * "go to /pricing" prompt.
 *
 * Mirrors `seed-plans.ts` — adding a new feature means a row here so the
 * upsell modal can market it correctly.
 */
interface UpgradeMeta {
  /** Plan code to deep-link the primary CTA into checkout. */
  planCode: string;
  planName: string;
  pricePaise: number;
  /** Headline above the value list. */
  title: string;
  /** Sub-headline / value statement. */
  subtitle: string;
  /** 4-6 bullet-point benefits the user gets when they upgrade. */
  bullets: string[];
  /** Pricing line shown above the CTA, e.g. "₹999 / 30 days". Candidate Premium's comes from the live plan. */
  priceLabel: string;
}

const UPGRADE_PRESETS: Record<string, UpgradeMeta> = {
  // ─── Candidate Premium (₹199 / 30d) ──────────────────────────
  'feature.candidate_ai_resume_premium': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Unlock the Premium Resume Builder',
    subtitle:
      'All 15 templates and full design control: any colour, every font, fine-tuned spacing, up to 5 versions aimed at different roles.',
    bullets: [
      'All 15 resume templates (2 on free), with full design control',
      'Verified Badge on your profile and search results',
      '7 days of Profile Boost — appear at the top',
      'Top visibility in recruiter searches',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
      'Priority support over WhatsApp',
    ],
  },
  'feature.resume_parse': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Get 5 AI resume parses a month',
    subtitle:
      'The free plan includes one AI resume parse a month. Premium gives you five, so every new version of your resume can fill your profile.',
    bullets: [
      '5 AI resume parses a month (vs. 1 on free)',
      'All 15 resume templates & full design control',
      'Verified Badge on your profile',
      '7 days of Profile Boost',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
      'Priority WhatsApp support',
    ],
  },
  'feature.candidate_verified_badge': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Get the Verified Badge',
    // The badge needs a verified ID too (lib/candidate-badge.ts): say so up front
    subtitle:
      'Stand out to recruiters. The Verified badge shows on your profile once your ID is verified: verifying is free, and if your ID is already verified, the badge shows as soon as you upgrade.',
    bullets: [
      'Verified badge shown to every recruiter, once your ID is verified',
      'All 15 resume templates & full design control',
      '7 days of Profile Boost',
      'Top visibility in candidate search',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
      'Priority WhatsApp support',
    ],
  },
  'feature.candidate_profile_boost': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Boost your profile to the top',
    subtitle:
      '7 days of priority placement in recruiter searches. Boosted profiles get 4× more views.',
    bullets: [
      '7 days Profile Boost included',
      'Verified Badge on every listing',
      'Top visibility in search results',
      'All 15 resume templates & full design control',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
      'Priority WhatsApp support',
    ],
  },
  'feature.recruiter_contact': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'See the recruiter’s contact',
    subtitle:
      'You’re shortlisted. Get the recruiter’s name, designation, email and phone and reach them directly.',
    bullets: [
      'Recruiter contact (name, email, phone) once you’re shortlisted',
      'Call HR or WhatsApp HR on walk-in, urgent and entry-level jobs',
      'Verified Badge on your profile',
      '7 days of Profile Boost',
      'Top visibility in recruiter searches',
      'Priority WhatsApp support',
    ],
  },
  'feature.direct_hr_contact': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Call or WhatsApp HR directly',
    subtitle:
      'Skip the wait on walk-in, urgent and entry-level jobs: get the recruiter’s number and talk to them today.',
    bullets: [
      'Call HR or WhatsApp HR on jobs that offer it',
      'Recruiter contact (name, email, phone) once you’re shortlisted',
      'Verified Badge on your profile',
      '7 days of Profile Boost',
      'Top visibility in recruiter searches',
      'Priority WhatsApp support',
    ],
  },
  'feature.candidate_top_visibility': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Reach recruiters first',
    subtitle:
      'Premium profiles surface at the top of every recruiter search. Get noticed before the competition.',
    bullets: [
      'Top of recruiter search results',
      'Verified Badge for instant trust',
      '7 days Profile Boost',
      'All 15 resume templates & full design control',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
      'Priority WhatsApp support',
    ],
  },
  // Premium matching (20 Nov 2026; backend matching/coach.ts, priorities.ts)
  'feature.candidate_match_coach': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Know exactly how you fit every job',
    subtitle:
      'The Match Coach checks every requirement, says what holds your match down, and shows the steps that would raise it, with the score each one reaches.',
    bullets: [
      'Every requirement checked: met, partly met or missing',
      'The steps that would raise your match, with the score each reaches',
      'Jobs one step away from a good match',
      'The skills your target role asks for most',
      'Where you stand among other applicants',
      'A ready application note from what fits',
    ],
  },
  'feature.candidate_priority_alerts': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Hear about strong matches first',
    subtitle:
      'Jobs that fit you 70% or more reach you right away, not in tomorrow’s digest. Your quiet hours still apply.',
    bullets: [
      'Instant alerts for jobs that fit you 70% or more',
      'In the app, by push, email and WhatsApp',
      'Match Coach on every job',
      'Your priorities in every list you see',
      'Top visibility in recruiter searches',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  // Stage features (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md §9.1)
  'feature.candidate_stage_alerts': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Alerts for your stage',
    subtitle:
      'Hear when a walk-in drive opens near you, a job takes your notice period, or a new job is open to your degree and batch.',
    bullets: [
      'Walk-in drives near you, with the date and venue',
      'Jobs that accept your notice period, counted from your last working day',
      'New jobs open to your degree, field of study or batch',
      'In the app, by push, email and WhatsApp, your quiet hours kept',
      'Instant alerts for jobs that fit you 70% or more',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  'feature.candidate_pay_insights': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Know what your role pays',
    subtitle:
      'What jobs in your role and level pay in your city and across India, by company size, and where your own pay sits.',
    bullets: [
      'Pay by city and across India, from jobs that state it',
      'Pay by company size',
      'Where your current or expected pay sits',
      'On jobs with pay: how it compares with your current CTC',
      'Next-level roles you’re close to',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  'feature.candidate_career_toolkit': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Plan your next move',
    subtitle:
      'How each job’s pay compares with your current CTC, the next-level roles you’re one step from, and your standing among applicants at your level.',
    bullets: [
      'Pay against your current CTC on jobs that show pay',
      'Next-level roles you’re close to, and the step that gets you there',
      'Your standing among applicants with similar years',
      'An anonymous profile until you accept an employer',
      'Instant alerts for jobs that fit you 70% or more',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  'feature.candidate_fresher_toolkit': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Land your first job',
    subtitle:
      'The skills that open the most jobs for you, a project to prove each one, your standing among freshers, and interview prep for a first job.',
    bullets: [
      'The one skill that opens the most entry-level jobs near you',
      'A project brief for each missing skill, and the resume line once done',
      'Your standing among freshers who applied',
      'Common questions for your role and the HR round, and a "tell me about yourself" draft',
      'Instant alerts for jobs that fit you 70% or more',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  'feature.candidate_anonymous_profile': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Search without being seen',
    subtitle:
      'For experienced candidates: employers see your experience and skills, not your name, photo or current company, until you accept their request to connect.',
    bullets: [
      'Name, photo, current company and contact details hidden from employers',
      'Employers ask to connect; you choose who sees you',
      'Employers you applied to still see you, as before',
      'Hide your profile from your current employer too',
      'Instant alerts for jobs that fit you 70% or more',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },
  'feature.candidate_smart_ranking': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Rank jobs by what matters to you',
    subtitle:
      'Say what matters most (pay, remote, close to you, a step up) and your recommendations and search follow it. Your match scores stay the same.',
    bullets: [
      'Up to 3 priorities, most important first',
      'Your recommendations and search order follow them',
      'Search by match: 60%, 70% or 80% and up',
      'Jobs one step away from a good match',
      'Match Coach on every job',
      'Instant alerts for strong matches',
    ],
  },
  'feature.candidate_one_step_jobs': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'See the jobs one step away',
    subtitle:
      'Jobs you fit a little that one true change to your profile would make a good match, each with that change and the score it would reach.',
    bullets: [
      'Jobs at 35–54% that one step lifts to 60% or more',
      'The exact change, and the score it reaches',
      'Skill gaps for your target role',
      'Match Coach on every job',
      'Instant alerts for strong matches',
      'Top visibility in recruiter searches',
    ],
  },
  'feature.candidate_skill_gaps': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Know the skills your next role asks for',
    subtitle:
      'Across the open jobs for your target role: the skills asked most that you don’t list, and how many more jobs each would make a good match.',
    bullets: [
      'The most-asked skills you don’t list yet',
      'How many more jobs each would open up',
      'The skills you already have that they want',
      'Jobs one step away from a good match',
      'Match Coach on every job',
      'Top visibility in recruiter searches',
    ],
  },
  'feature.candidate_search_filters': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Search by how well jobs fit you',
    subtitle:
      'Filter any job search by match, by the jobs you qualify for, or by jobs one step away, in any sort order.',
    bullets: [
      'Match filters: 60%, 70% or 80% and up',
      'Only the jobs you qualify for',
      'Jobs one step away, with the step',
      'Your priorities in every list',
      'Match Coach on every job',
      'Instant alerts for strong matches',
    ],
  },
  'feature.candidate_applicant_standing': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'See how you compare',
    subtitle:
      'Where your match sits among each job’s applicants: top 10%, top 25% or top half. Never a count of anyone.',
    bullets: [
      'Your band among each job’s applicants',
      'The way to raise it, on the job’s Match Coach',
      'Matched first among equal fits for employers',
      'Recruiter contact when you’re shortlisted',
      'Instant alerts for strong matches',
      'Verified Badge and 7 days of Profile Boost',
    ],
  },

  // ─── Employer Premium (₹999 / 30d) ───────────────────────────
  'feature.urgent_hiring_badge': {
    planCode: 'EMP_PREMIUM',
    planName: 'Employer Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'Mark jobs as Urgent Hiring',
    subtitle:
      'Urgent jobs are highlighted with a red badge and shown above standard listings. Fill roles up to 5× faster.',
    bullets: [
      'Urgent Hiring badge on every job',
      'Top search visibility for all your jobs',
      '3 job posts (vs. 1 free), 30 days each',
      '20 CV unlocks included',
      'Unlimited applications + priority support',
    ],
  },
  'feature.top_listing_boost': {
    planCode: 'EMP_STANDARD',
    planName: 'Employer Standard',
    pricePaise: 49_900,
    priceLabel: '₹499 / 15 days',
    title: 'Boost your job to the top',
    subtitle:
      'Boosted jobs sit above standard listings on the candidate search results page — 3× more applications on average.',
    bullets: [
      'Top Listing Boost included',
      '10 CV unlocks for candidates matching your jobs',
      '250 applications per job',
      'Candidate contact details access',
      'WhatsApp support',
    ],
  },
  // The Free plan lists a job in one location (feature.job_locations: 1); the
  // paid job plans set no limit
  'feature.job_locations': {
    planCode: 'EMP_STANDARD',
    planName: 'Employer Standard',
    pricePaise: 49_900,
    priceLabel: '₹499 / 15 days',
    title: 'Post your job in more locations',
    subtitle:
      'The Free plan lists a job in one location. A paid job plan lists it in every city you are hiring in.',
    bullets: [
      'A job in as many locations as you need',
      '15 days live, up to 250 applications',
      'Top Listing Boost included',
      '10 CV unlocks for candidates matching your jobs',
      'WhatsApp support',
    ],
  },
  'feature.top_search_visibility': {
    planCode: 'EMP_PREMIUM',
    planName: 'Employer Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'Top of every search',
    subtitle:
      'Premium jobs always rank first in candidate search. The first 3 listings receive ~70% of clicks.',
    bullets: [
      'Top Search Visibility on every job',
      'Urgent Hiring badge available',
      '3 job posts, 30 days live',
      '20 CV unlocks + contact access',
      'Unlimited applications',
    ],
  },
  'feature.unlimited_applications': {
    planCode: 'EMP_PREMIUM',
    planName: 'Employer Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'Remove the application limit',
    subtitle:
      'Free and Standard plans cap applications. Premium employers receive unlimited applications per job.',
    bullets: [
      'Unlimited applications per job',
      '3 job posts, 30 days live',
      '20 CV unlocks included',
      'Top search visibility + Urgent badge',
      'Priority WhatsApp support',
    ],
  },

  // ─── The employer plans' matching (20 Nov 2026; backend matching/employer-coach.ts) ───
  'feature.applicant_breakdown': {
    planCode: 'EMP_STANDARD',
    planName: 'Standard',
    pricePaise: 49_900,
    priceLabel: '₹499 / 15 days',
    title: 'See why each applicant fits, or doesn’t',
    subtitle:
      'Every applicant checked against your job: each requirement met, close or missing, what holds their match down, and a clear verdict.',
    bullets: [
      'Every requirement checked for every applicant',
      'A verdict: shortlist, worth a look, a stretch, not a fit',
      'The one change to the job that would lift them most',
      'The job coach: what limits your job and what reaches more people',
      'Hiring priorities that order your applicants your way',
      'Top listing boost + 10 CV unlocks',
    ],
  },
  'feature.job_coach': {
    planCode: 'EMP_STANDARD',
    planName: 'Standard',
    pricePaise: 49_900,
    priceLabel: '₹499 / 15 days',
    title: 'See what limits your job',
    subtitle:
      'How many people fit your job, what rules most of them out, and the changes that would reach more, each with how many more good matches it brings.',
    bullets: [
      'Strong and good matches among people like your job',
      'What rules out most of those who fit on role and skills',
      'Changes that reach more people, each scored',
      'What people in the role have and expect',
      'The applicant breakdown and hiring priorities',
      'Top listing boost + 10 CV unlocks',
    ],
  },
  'feature.hiring_priorities': {
    planCode: 'EMP_STANDARD',
    planName: 'Standard',
    pricePaise: 49_900,
    priceLabel: '₹499 / 15 days',
    title: 'Order your applicants your way',
    subtitle:
      'Say what matters most for a job, like joining soon, close by or within budget, and its applicants and matches follow it. Match scores stay the same.',
    bullets: [
      'Up to three priorities per job, in order',
      'Applicants, matched candidates and CV search follow them',
      'The applicant breakdown and verdict',
      'The job coach on every job',
      'Top listing boost + 10 CV unlocks',
    ],
  },
  'feature.close_fits': {
    planCode: 'EMP_PREMIUM',
    planName: 'Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'Find people one change from a good match',
    subtitle:
      'People your job fits a little whom one change, like a wider experience range or another city, would make a good match, each with that change.',
    bullets: [
      'Close fits on every live job, with the change for each',
      'Instant alerts for strong matches',
      'How your job compares with similar jobs',
      'The job coach and applicant breakdown',
      '3 job posts, 30 days live, 20 CV unlocks',
    ],
  },
  'feature.strong_match_alerts': {
    planCode: 'EMP_PREMIUM',
    planName: 'Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'Hear about strong matches at once',
    subtitle:
      'People who fit your job 80% or more reach you right away, not in tomorrow’s digest, and strong applicants are flagged as they apply.',
    bullets: [
      'Instant alerts for strong matches, up to 5 a day',
      'Strong applicants flagged as they apply',
      'Close fits one change from a good match',
      'How your job compares with similar jobs',
      '3 job posts, 30 days live, 20 CV unlocks',
    ],
  },
  'feature.job_benchmark': {
    planCode: 'EMP_PREMIUM',
    planName: 'Premium',
    pricePaise: 99_900,
    priceLabel: '₹999 / 30 days',
    title: 'See how your job compares',
    subtitle:
      'Your pay, the experience and skills you ask, your applicants’ fit and interest, beside similar jobs at other companies. Bands only, never names.',
    bullets: [
      'Pay, experience and skills beside similar jobs',
      'Applicant quality and interest beside similar jobs',
      'Close fits and instant strong-match alerts',
      'The job coach and applicant breakdown',
      '3 job posts, 30 days live, 20 CV unlocks',
    ],
  },
  'feature.fit_search_alerts': {
    planCode: 'CVDB_PRO',
    planName: 'CV Pro',
    pricePaise: 3_99_900,
    priceLabel: '₹3 999 / 30 days',
    title: 'Know which new people fit your jobs',
    subtitle:
      'Your saved searches’ alerts also say how many of the new people fit one of your jobs strongly.',
    bullets: [
      'Strong fits counted in every saved-search alert',
      'Full applicant breakdown on every profile',
      'Close fits and must-have filters in search',
      'Hiring priorities in the search order',
      '500 CV unlocks, advanced filters',
    ],
  },
  'feature.cv_fit_ranking': {
    planCode: 'CVDB_LITE',
    planName: 'CV Lite',
    pricePaise: 1_99_900,
    priceLabel: '₹1 999 / 15 days',
    title: 'Rank the CV database by fit to your jobs',
    subtitle:
      'Order any search by how well each person fits one of your jobs, keep only those above a match you choose, and see why each one fits.',
    bullets: [
      'Results ranked by fit to your jobs',
      'A minimum-match filter',
      'Top reasons on every result',
      '200 CV unlocks, 500 search results',
    ],
  },

  // ─── CV Database (₹1 999 / 15d, ₹3 999 / 30d) ───────────────
  'feature.cv_db_access': {
    planCode: 'CVDB_PRO',
    planName: 'CV Pro',
    pricePaise: 3_99_900,
    priceLabel: '₹3 999 / 30 days',
    title: 'Access the full CV database',
    subtitle:
      'Search across thousands of vetted candidate profiles, unlock contact details and reach out directly.',
    bullets: [
      '500 CV unlocks included',
      'Up to 1500 search results',
      'Advanced filters (skills, location, salary)',
      'Direct contact details for unlocked candidates',
      'Priority support, 30 days validity',
    ],
  },
  'feature.advanced_filters': {
    planCode: 'CVDB_PRO',
    planName: 'CV Pro',
    pricePaise: 3_99_900,
    priceLabel: '₹3 999 / 30 days',
    title: 'Unlock advanced filters',
    subtitle:
      'Drill down by salary range, notice period, certifications, projects and more. Find the right fit faster.',
    bullets: [
      'Advanced filters (salary, notice, certs, projects)',
      '500 CV unlocks (vs. 200 on Lite)',
      'Up to 1500 search results',
      'Direct contact details',
      'Priority support',
    ],
  },
  'feature.contact_details': {
    planCode: 'CVDB_LITE',
    planName: 'CV Lite',
    pricePaise: 1_99_900,
    priceLabel: '₹1 999 / 15 days',
    title: 'See candidate contact details',
    subtitle:
      'Free plans show only profile previews. Unlock email and phone with any CV plan and reach out instantly.',
    bullets: [
      '200 CV unlocks included',
      'Direct candidate email + phone',
      'Up to 500 search results',
      'Basic search filters',
      '15 days validity',
    ],
  },
  'feature.bulk_download': {
    planCode: 'CVDB_ENTERPRISE',
    planName: 'CV Enterprise',
    pricePaise: 0,
    priceLabel: 'Custom pricing',
    title: 'Bulk-download candidate CVs',
    subtitle:
      'Enterprise teams can export thousands of CVs at once. Talk to our sales team for custom pricing.',
    bullets: [
      '1000+ CV access (custom volume)',
      'Bulk CV download',
      'Multi-user team seats',
      'Custom search quota',
      'Dedicated account manager',
    ],
  },
  'feature.multi_seat': {
    planCode: 'CVDB_ENTERPRISE',
    planName: 'CV Enterprise',
    pricePaise: 0,
    priceLabel: 'Custom pricing',
    title: 'Add team members to your account',
    subtitle:
      'Multi-seat access lets recruiters across your team search and unlock CVs together — usage shared from one quota pool.',
    bullets: [
      'Multiple recruiter seats',
      '1000+ CV access (custom volume)',
      'Bulk CV download',
      'Custom search quota',
      'Dedicated account manager',
    ],
  },

  // ─── Assisted Hiring (priced per quote since 27 Nov 2026) ───
  'feature.assisted_hiring': {
    planCode: 'ASSIST_HIRING',
    planName: 'Assisted Hiring',
    pricePaise: 0,
    priceLabel: 'Priced to your roles',
    title: 'Let our team find candidates for you',
    subtitle:
      'Tell us the roles you are hiring for, how many people and at what level. We price it to your need and deliver screened, matched candidates for every role on Hire Adda.',
    bullets: [
      'Requirement discussion call with a specialist',
      'Matched candidates for every role, by its level and vacancies',
      'Candidates from Hire Adda and beyond, with their CVs',
      'Export every candidate, or all CVs as one ZIP',
      'WhatsApp support throughout',
    ],
  },

  // ─── Priority support (CAND_PREMIUM / EMP_PREMIUM / CVDB_PRO) ──
  'feature.whatsapp_priority': {
    planCode: 'CAND_PREMIUM',
    planName: 'Candidate Premium',
    pricePaise: 19_900,
    priceLabel: '₹199 for 30 days',
    title: 'Get priority WhatsApp support',
    subtitle:
      'Premium members get replies on WhatsApp in under 30 minutes — versus 24h on the free tier. Plus all other Premium perks.',
    bullets: [
      'Priority WhatsApp support — under 30 min replies',
      'Verified Badge on your profile',
      'All 15 resume templates & full design control',
      '7 days Profile Boost',
      'Top visibility in recruiter searches',
      'Recruiter contact when shortlisted + Call / WhatsApp HR',
    ],
  },
  'feature.priority_support': {
    planCode: 'CVDB_PRO',
    planName: 'CV Pro',
    pricePaise: 3_99_900,
    priceLabel: '₹3 999 / 30 days',
    title: 'Get priority recruiter support',
    subtitle:
      'CV Pro and higher plans include priority email + WhatsApp support — your tickets get triaged ahead of free-tier requests.',
    bullets: [
      'Priority support across email + WhatsApp',
      '500 CV unlocks, 1500 search results',
      'Advanced filters (salary, notice, certs, projects)',
      'Direct contact details for all unlocks',
      '30 days validity',
    ],
  },
};

const FALLBACK: UpgradeMeta = {
  planCode: 'CAND_PREMIUM',
  planName: 'Premium plan',
  pricePaise: 19_900,
  priceLabel: '₹199 for 30 days',
  title: 'Upgrade to unlock this feature',
  subtitle: 'Pick a plan that fits — your unused credit carries forward when you upgrade later.',
  bullets: ['Unlock premium features', 'Stand out from free users', 'Priority support'],
};

interface OpenArgs {
  /** Feature key, e.g. 'feature.candidate_verified_badge'. Drives copy + plan. */
  feature?: string;
  /** Override plan code if you want to push a specific plan regardless of feature. */
  targetPlanCode?: string;
  /** Override title — useful for resource-quota-exhausted prompts. */
  title?: string;
  /** Override subtitle. */
  subtitle?: string;
}

interface ModalState extends OpenArgs {
  isOpen: boolean;
}

/**
 * Hook that returns the modal element and an `open(args)` handler.
 *
 * Usage:
 *   const upgrade = useUpgradeModal();
 *   return (
 *     <>
 *       <button onClick={() => upgrade.open({ feature: 'feature.candidate_verified_badge' })}>...
 *       {upgrade.modal}
 *     </>
 *   );
 *
 * Render `upgrade.modal` once anywhere in the tree. Any descendant can call
 * `open()` to surface the upsell — the modal is portalled so DOM position
 * doesn't matter.
 */
export function useUpgradeModal() {
  const [state, setState] = useState<ModalState>({ isOpen: false });

  const open = useCallback((args: OpenArgs = {}) => {
    setState({ isOpen: true, ...args });
  }, []);
  const close = useCallback(() => {
    setState((s) => ({ ...s, isOpen: false }));
  }, []);

  const meta = useMemo(() => {
    const base = state.feature ? UPGRADE_PRESETS[state.feature] : null;
    return base ?? FALLBACK;
  }, [state.feature]);

  const planCode = state.targetPlanCode ?? meta.planCode;
  const title = state.title ?? meta.title;
  const subtitle = state.subtitle ?? meta.subtitle;

  const modal = (
    <Modal isOpen={state.isOpen} onClose={close} size="lg">
      <UpgradeModalContent
        title={title}
        subtitle={subtitle}
        bullets={meta.bullets}
        planName={meta.planName}
        priceLabel={meta.priceLabel}
        planCode={planCode}
        onClose={close}
      />
    </Modal>
  );

  return { open, close, modal };
}

interface UpgradeModalContentProps {
  title: string;
  subtitle: string;
  bullets: string[];
  planName: string;
  priceLabel: string;
  planCode: string;
  onClose: () => void;
}

function UpgradeModalContent({
  title,
  subtitle,
  bullets,
  planName,
  priceLabel,
  planCode,
  onClose,
}: UpgradeModalContentProps) {
  // Candidate Premium is sold for one month or several: both are picked here,
  // at the live prices
  const premium = useCandidatePremium();
  const terms = planCode === CANDIDATE_PREMIUM_CODE && premium ? premium : null;
  const [months, setMonths] = useState(1);
  const picked = terms ? optionFor(terms.plan, months) : null;
  // The texts are written for one month: "7 days of Profile Boost"
  const forPicked = (text: string) =>
    terms && picked ? textForTerm(text, terms.plan, picked.months) : text;
  // CV Enterprise → quote flow. Holders of a DIFFERENT paid plan in the
  // target's category → the pro-rata upgrade flow (full-price checkout
  // would silently forfeit their remaining credit — the same transition
  // from a pricing PlanCard already routes via /billing/upgrade). Everyone
  // else → plain checkout.
  const { snapshot: entSnapshot } = useEntitlements();
  const targetCategory = PLAN_CODE_CATEGORY[planCode];
  const holdsOtherPaidInCategory = Boolean(
    targetCategory &&
    entSnapshot?.entitlements?.some(
      (e) =>
        e.status === 'ACTIVE' &&
        e.planCategory === targetCategory &&
        e.planCode !== planCode &&
        (e.planPricePaise ?? 0) > 0,
    ),
  );
  const checkoutHref =
    planCode === 'CVDB_ENTERPRISE'
      ? ROUTES.BILLING.QUOTE
      : // Priced per quote (27 Nov 2026): its own form, never an upgrade
        planCode === 'ASSIST_HIRING'
        ? '/billing/quote/assisted-hiring'
        : holdsOtherPaidInCategory
          ? `/billing/upgrade/${encodeURIComponent(planCode)}`
          : checkoutFor(planCode, picked?.months);
  // "View all plans" → role-scoped pricing surface
  // (/pricing/candidate or /pricing/employer based on the logged-in
  // user's role; vendors / unauthenticated fall back to /pricing).
  const allPlansHref = usePricingHref();

  return (
    <div>
      {/* Hero with gradient backdrop.
          Modal content area is `px-6 py-4`, so the bleed margins
          here MUST be `-mx-6 -mt-4` (not `-mt-6`) — otherwise the
          gradient pulls 8 px past the modal's top and the rounded
          corner clip visually crops the crown / title row.

          Note: NO custom close button here — the Modal shell renders
          its own X at `absolute top-4 right-4 z-10` whenever no
          `title` prop is passed. Adding a second one duplicated the
          affordance. The `pr-10` reserve below keeps long titles
          from running under that built-in X. */}
      <div className="relative -mx-4 -mt-4 overflow-hidden bg-gradient-to-br from-amber-100 via-orange-50 to-rose-50 px-4 py-7 sm:-mx-6 sm:px-6 dark:from-amber-900/30 dark:via-orange-900/20 dark:to-rose-900/20">
        {/* Blurred accent glow — the same depth treatment the plan cards use
            behind their category illustration. Decorative only. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 h-40 w-40 rounded-full bg-amber-400/30 blur-3xl"
        />
        {/* Crown + title on one row instead of stacked — fills the
            hero block visually and avoids the previous "small icon
            floating in the top-left, title hanging below" look. The
            `pr-10` reserve keeps the title from colliding with the
            Modal shell's built-in close button. */}
        <div className="relative flex items-start gap-4 pr-10">
          <div className="flex h-14 w-14 flex-none items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-md ring-1 ring-black/5">
            <Crown className="h-7 w-7" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
              {title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              {forPicked(subtitle)}
            </p>
          </div>
        </div>
      </div>

      {/* Benefits */}
      <div className="px-1 py-5">
        <p className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          What you get with {planName}
        </p>
        <ul className="space-y-2.5">
          {bullets.map((bullet) => (
            <li key={bullet} className="flex items-start gap-2.5 text-sm text-[var(--text)]">
              {/* White check on saturated emerald = strong figure /
                  ground separation. The earlier emerald-100 / emerald-700
                  combo washed both the icon stroke and the chip
                  background into a single hue, so the check read as
                  a vague green smudge instead of a tick. */}
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm dark:bg-emerald-600">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              <span>{forPicked(bullet)}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Pricing strip + CTAs.
          Same margin-math caveat as the hero — Modal's vertical
          padding is `py-4`, so the bleed here is `-mb-4` (was
          `-mb-6` which over-shot and visually clipped the
          "Tax inclusive · Cancel anytime" line at the modal's
          rounded bottom). */}
      <div className="-mx-4 -mb-4 border-t border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-4 sm:-mx-6 sm:px-6">
        {terms && picked && terms.options.length > 1 && (
          <div className="mb-3">
            <TermPicker
              options={terms.options}
              months={picked.months}
              onChange={setMonths}
              planName={planName}
              currency={terms.plan.currency}
            />
            {creditLines(terms.plan, picked.months).length > 0 && (
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                {creditLines(terms.plan, picked.months).join(' · ')}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {planName}
            </p>
            <p className="mt-0.5 text-lg font-bold text-[var(--text)]">
              {picked && terms
                ? `${formatPaise(picked.pricePaise, terms.plan.currency)} for ${
                    picked.months > 1 ? monthsLabel(picked.months) : `${picked.days ?? 30} days`
                  }`
                : priceLabel}
            </p>
            {picked && terms && picked.savingPaise > 0 && (
              <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                You save {formatPaise(picked.savingPaise, terms.plan.currency)} (
                {picked.savingPercent}%)
              </p>
            )}
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {terms
                ? 'GST inclusive · One payment, no automatic renewal'
                : 'Tax inclusive · Cancel anytime'}
            </p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <Link href={allPlansHref} onClick={onClose}>
              <Button variant="ghost" size="md" className="whitespace-nowrap max-sm:w-full">
                View all plans
              </Button>
            </Link>
            <Link href={checkoutHref} onClick={onClose}>
              <Button variant="primary" size="md" className="whitespace-nowrap max-sm:w-full">
                {planCode === 'CVDB_ENTERPRISE' ? (
                  <>
                    <Headset className="mr-1.5 h-4 w-4" /> Talk to sales
                  </>
                ) : planCode === 'ASSIST_HIRING' ? (
                  <>
                    <Headset className="mr-1.5 h-4 w-4" /> Get a quote
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </>
                ) : (
                  <>
                    <Zap className="mr-1.5 h-4 w-4" />{' '}
                    {picked && picked.months > 1
                      ? `Get ${monthsLabel(picked.months)}`
                      : `Upgrade to ${planName.replace(/^Candidate |^Employer /, '')}`}
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </>
                )}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default useUpgradeModal;
