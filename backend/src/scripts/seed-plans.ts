/**
 * Seed all Hire Adda plans into the database.
 *
 * Plans are sourced from `HireAdda_Plans_Pricing_Guide.pdf` and
 * mirror the public pricing page exactly.
 *
 * Run:    npx ts-node src/scripts/seed-plans.ts
 * Or:     npm run db:seed:plans (after wiring into package.json)
 *
 * Idempotent: re-running upserts plans by `code`. Safe to run on every
 * deploy.
 */
import dotenv from 'dotenv';
dotenv.config();

import {
  PlanCategory,
  PlanBillingCycle,
  PlanStatus,
  PlanFeatureKind,
  ResourceUnit,
} from '@prisma/client';
import { upsertPlanByCode } from '../services/plan.service';
import type { CreatePlanInput, PlanFeatureDTO } from '../types/billing.types';
import logger from '../config/logger';
import { disconnectPrisma } from '../config/prisma';

/** What a job-posting plan's CV unlocks are for (its plan page shows it under the feature) */
const JOB_PLAN_CV_UNLOCKS =
  "Unlock the contact details of candidates who match your live jobs, on each job's page or in Find Candidates: 1 CV unlock each. Searching the whole CV database is part of the CV Database plans.";

/** The paid job plans' boosts with "matched first" (20 Nov 2026) */
const TOP_LISTING_BOOST =
  "Your job is placed higher in job listings, and among a candidate's equally good matches it comes first in their recommendations and alerts.";
const TOP_SEARCH_VISIBILITY =
  "Your jobs rank at the top of job search, and among a candidate's equally good matches they come first in their recommendations and alerts.";

/**
 * The employer plans' matching features (20 Nov 2026), one per capability,
 * each checked by its own key (matching/engine.ts EMPLOYER_MATCHING; the CV
 * search's fit ranking comes with CV database access). Migration
 * 20261120150000_employer_premium_matching adds the same rows to live plans.
 */
const employerFeature =
  (key: string, label: string, description: string) =>
  (displayOrder: number): PlanFeatureDTO => ({
    key,
    label,
    description,
    kind: PlanFeatureKind.BOOLEAN,
    included: true,
    displayOrder,
  });
const EMPLOYER_MATCHING_FEATURES = {
  breakdown: employerFeature(
    'feature.applicant_breakdown',
    'Applicant breakdown & verdict',
    'Every applicant, and every profile you open, checked against your job: each requirement met, close or missing, what holds their match down, a verdict (shortlist, worth a look, a stretch, not a fit) and the one change to the job that would lift them most.'
  ),
  coach: employerFeature(
    'feature.job_coach',
    'Job coach: what limits your job',
    'On every job and while you write one: how many people fit it strongly or well, what rules out most of those who fit on role and skills, and the changes that would reach more of them, each with how many more good matches it brings.'
  ),
  priorities: employerFeature(
    'feature.hiring_priorities',
    'Hiring priorities in every list',
    'Say what matters most for a job (joining soon, close by, within budget, more experience, a verified identity, recently active, every must-have skill) and its applicants, matched candidates, close fits and CV search order follow it. Match scores stay the same.'
  ),
  closeFits: employerFeature(
    'feature.close_fits',
    'Close fits: one change from a good match',
    "People your job fits a little whom one change to it (a wider experience range, a skill made nice to have, another city) would make a good match, each with that change and the score they'd reach."
  ),
  alerts: employerFeature(
    'feature.strong_match_alerts',
    'Instant alerts for strong matches',
    'Strong matches (80%+) reach you at once instead of in the daily digest: new people who fit a live job (counts only) and strong applicants. Up to 5 a day; your quiet hours still apply.'
  ),
  benchmark: employerFeature(
    'feature.job_benchmark',
    'How your job compares',
    'How your job compares with similar jobs at other companies on pay, experience and skills asked, applicant quality and interest, as bands. Never counts or names.'
  ),
  searchAlerts: employerFeature(
    'feature.fit_search_alerts',
    'Saved-search alerts with strong fits',
    "Your saved searches' alerts also say how many of the new people fit one of your jobs strongly. CV Pro reads 5 saved searches, Enterprise 10."
  ),
  fitRanking: employerFeature(
    'feature.cv_fit_ranking',
    'Rank results by fit to your jobs',
    'Order any search by how well each person fits one of your jobs, keep only those above a match you choose, and see the top reasons on every result.'
  ),
};

const PLANS: CreatePlanInput[] = [
  // ===========================================================
  // Candidate Plans
  // ===========================================================
  {
    code: 'CAND_PREMIUM',
    name: 'Candidate Premium',
    slug: 'candidate-premium',
    category: PlanCategory.CANDIDATE_PREMIUM,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 19_900, // ₹199
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 30,
    trialDays: 0,
    displayOrder: 10,
    highlight: true,
    badgeText: 'Most Popular',
    shortDescription:
      'Match Coach, Instant Strong-Match Alerts, Premium Resume Builder, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      // Premium matching (20 Nov 2026), listed first: one feature per
      // capability, each checked by its own key (matching/engine.ts
      // PREMIUM_MATCHING; priority alerts in jobs/matching.worker.ts). Live
      // databases got these rows from migration 20261120120000.
      {
        key: 'feature.candidate_match_coach',
        label: 'Match Coach on every job',
        description:
          'On every job: each requirement checked against your profile, what holds your match down, the steps that would raise it with the score each reaches, whether to apply, and a ready application note.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 1,
      },
      {
        key: 'feature.candidate_priority_alerts',
        label: 'Instant alerts for strong matches',
        description:
          'Jobs that fit you 70% or more reach you right away, in the app, by push, email and WhatsApp, instead of in the once-a-day digest. Up to 3 a day; your quiet hours still apply.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 2,
      },
      {
        key: 'feature.candidate_one_step_jobs',
        label: 'Jobs one step from a good match',
        description:
          'Jobs you fit a little that one true change to your profile would make a good match (60% or more), each with that change and the score it would reach.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 3,
      },
      {
        key: 'feature.candidate_skill_gaps',
        label: 'Skill gaps for your target role',
        description:
          "The skills the open jobs for your target role ask for most that you don't list, how often each is asked, and how many more jobs each would make a good match.",
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 4,
      },
      {
        key: 'feature.candidate_smart_ranking',
        label: 'Your priorities in every list',
        description:
          'Say what matters most (pay, remote, close to you, a step up, using your skills, the newest jobs, easy apply) and your recommendations and search order follow it. Your match scores stay the same.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 5,
      },
      {
        key: 'feature.candidate_search_filters',
        label: 'Search by match & jobs you qualify for',
        description:
          'Filter your job search by match (60%, 70% or 80% and up), by the jobs you qualify for, and by jobs one step away.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 6,
      },
      {
        key: 'feature.candidate_applicant_standing',
        label: 'How you compare among applicants',
        description:
          "Where your match sits among a job's applicants: top 10%, top 25%, top half or lower half. Never a count.",
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 7,
      },
      // The career-stage features (27 Nov 2026; STAGE-FEATURES.md §9.1), by
      // group, each checked by its own key (config/stage-features.ts). Live
      // databases got these rows from migration 20261127160000.
      {
        key: 'feature.candidate_fresher_toolkit',
        label: 'Fresher toolkit',
        description:
          'The skills that open the most entry-level jobs near you, a project to prove each one with the resume line once done, your standing among freshers who applied, and interview prep for a first job with a "tell me about yourself" draft made from your profile.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 8,
      },
      {
        key: 'feature.candidate_career_toolkit',
        label: 'Career-move toolkit',
        description:
          "Each job's pay against your current CTC, the next-level roles you're one step from and the step that gets you there, and your standing among applicants with similar years.",
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 9,
      },
      {
        key: 'feature.candidate_stage_alerts',
        label: 'Stage alerts',
        description:
          'Alerts within the hour when a walk-in drive opens near you, a job takes your notice period, or a new job is open to your degree and batch. Your quiet hours still apply.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 11,
      },
      {
        key: 'feature.candidate_pay_insights',
        label: 'Pay insights',
        description:
          'What your role and level pay in your city and across India, by company size, and where your own pay sits, each from at least 20 jobs that state their pay.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 12,
      },
      {
        // Says who it's for (30 Nov 2026): a fresher can't turn it on. Live
        // databases got this wording from migration 20261130130000.
        key: 'feature.candidate_anonymous_profile',
        label: 'Anonymous profile for experienced candidates',
        description:
          'For experienced candidates: employers see your experience and skills but not your name, photo, current company or contact details until you accept their request to connect. Employers you applied to see you as before.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 13,
      },
      {
        // The resume builder's premium side (25 Nov 2026): 13 premium templates
        // and the full design panel (services/resume-design.ts). Live
        // databases got this wording from migration 20261125120000.
        key: 'feature.candidate_ai_resume_premium',
        label: 'Premium Resume Builder',
        description:
          'All 15 resume templates (13 premium designs beyond the 2 free ones) and full control in the resume builder: any colour, every font pairing, fine-tuned spacing, sidebar layouts, skill bars, hiding single entries, a title and summary for each resume, and up to 5 saved resume versions.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 10,
      },
      {
        // Monthly AI resume parses (free plan: 1). Live databases got this row
        // from migration 20261008150000. See resume-parse-quota.service.
        key: 'feature.resume_parse',
        label: '5 AI Resume Parses a Month',
        description:
          '5 AI resume parses a month to fill your profile from your resume (1 a month on the free plan).',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 5,
        included: true,
        displayOrder: 15,
      },
      {
        key: 'feature.candidate_verified_badge',
        label: 'Verified Badge',
        description:
          'The Verified badge on your profile, applications and search results, once your ID is verified (a free, one-time check).',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.candidate_profile_boost',
        label: '7 Days Profile Boost',
        description:
          '7 days of Profile Boost, started when you choose: your profile rises in recruiter searches while it runs.',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 7,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.whatsapp_priority',
        label: 'Priority WhatsApp Support',
        description: 'Priority support over WhatsApp from the Hire Adda team.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        // Also "matched first": Premium leads equal fits on employers' lists
        // (matching/engine.ts paidCandidateVisibility, 20 Nov 2026)
        key: 'feature.candidate_top_visibility',
        label: 'Top visibility & matched first',
        description:
          "Top of recruiter searches for your skills, and ahead of equal fits wherever employers see their matches: a job's matched candidates, their recommendations and applicant lists.",
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      // The two recruiter-contact features. Live databases got these rows
      // from migration 20261008120000.
      {
        // The recruiter's contact in an application once shortlisted.
        key: 'feature.recruiter_contact',
        label: 'Recruiter contact when shortlisted',
        description:
          "The recruiter's name, designation, email and phone in your application once you're shortlisted, where the employer shares them.",
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
      {
        // "Call HR" / "WhatsApp HR" on walk-in, urgent and entry-level jobs.
        key: 'feature.direct_hr_contact',
        label: 'Call or WhatsApp HR directly',
        description:
          'Call HR or WhatsApp HR directly on the walk-in, urgent and entry-level jobs that offer it.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 70,
      },
    ],
    resources: [{ unit: ResourceUnit.BOOST_DAYS, quantity: 7, perPeriodReset: false }],
    // 3 months at once (23 Dec 2026): the same plan for 90 days with its
    // credits three times over (21 boost days), ₹98 less than three of 30
    // days. Live databases got it from migration 20261223180000.
    terms: [{ months: 3, validityDays: 90, pricePaise: 49_900 }], // ₹499
  },

  // ===========================================================
  // Employer Job-Post Plans
  // ===========================================================
  {
    code: 'EMP_FREE',
    name: 'Free Job Post',
    slug: 'employer-free',
    category: PlanCategory.EMPLOYER_JOB_POST,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 0,
    currency: 'INR',
    gstRatePercent: 0, // ₹0 — no tax
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 7,
    displayOrder: 10,
    shortDescription: 'Try Hire Adda — 1 free job post for 7 days',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.job_post',
        label: '1 Job Post',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 1,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.job_validity',
        label: '7 Days Validity',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 7,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.job_locations',
        label: '1 Location',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 1,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.applications',
        label: 'Up to 50 Applications',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 50,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.basic_dashboard',
        label: 'Basic Candidate Dashboard Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.standard_listing',
        label: 'Standard Listing Visibility',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
    ],
    resources: [
      { unit: ResourceUnit.JOB_POST, quantity: 1 },
      { unit: ResourceUnit.JOB_DAYS_LIVE, quantity: 7 },
      { unit: ResourceUnit.APPLICATIONS, quantity: 50 },
    ],
  },
  {
    code: 'EMP_STANDARD',
    name: 'Standard',
    slug: 'employer-standard',
    category: PlanCategory.EMPLOYER_JOB_POST,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 49_900, // ₹499
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 15,
    displayOrder: 20,
    shortDescription: 'Applicant breakdown, job coach, top listing boost + 10 CV unlocks',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.job_post',
        label: '1 Job Post',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 1,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.job_validity',
        label: '15 Days Live',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 15,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.applications',
        label: 'Up to 250 Applications',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 250,
        included: true,
        displayOrder: 30,
      },
      // The job plans' matching (20 Nov 2026, matching/engine.ts EMPLOYER_MATCHING)
      EMPLOYER_MATCHING_FEATURES.breakdown(31),
      EMPLOYER_MATCHING_FEATURES.coach(32),
      EMPLOYER_MATCHING_FEATURES.priorities(33),
      {
        key: 'feature.top_listing_boost',
        label: 'Top Listing Boost & matched first',
        description: TOP_LISTING_BOOST,
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        // Spent on the candidates matching the company's live jobs, on each
        // job's page: the plan has no CV database search (19 Nov 2026; it
        // was "10 Database CV Access", migration job_plan_cv_unlock_labels)
        key: 'feature.cv_unlock',
        label: '10 CV Unlocks for Candidates Matching Your Jobs',
        description: JOB_PLAN_CV_UNLOCKS,
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 10,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.contact_details',
        label: 'Candidate Contact Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
      {
        key: 'feature.whatsapp_support',
        label: 'WhatsApp Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 70,
      },
      {
        // Webhooks & API (services/webhooks/plan.ts reads it), 11 Nov 2026
        key: 'feature.webhooks_api',
        label: 'Webhooks & API',
        description:
          'Send hiring events to your own systems and read your jobs and applications through the API.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 80,
      },
    ],
    resources: [
      { unit: ResourceUnit.JOB_POST, quantity: 1 },
      { unit: ResourceUnit.JOB_DAYS_LIVE, quantity: 15 },
      { unit: ResourceUnit.APPLICATIONS, quantity: 250 },
      { unit: ResourceUnit.CV_UNLOCK, quantity: 10, carryForwardCap: 20 },
    ],
  },
  {
    code: 'EMP_PREMIUM',
    name: 'Premium',
    slug: 'employer-premium',
    category: PlanCategory.EMPLOYER_JOB_POST,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 99_900, // ₹999
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 30,
    displayOrder: 30,
    highlight: true,
    badgeText: 'Best Value',
    shortDescription:
      '3 job posts, job coach, close fits, instant strong-match alerts, 20 CV unlocks',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.job_post',
        label: '3 Job Posts',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 3,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.job_validity',
        label: '30 Days Live',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 30,
        included: true,
        displayOrder: 20,
      },
      // The job plans' matching (20 Nov 2026, matching/engine.ts EMPLOYER_MATCHING)
      EMPLOYER_MATCHING_FEATURES.breakdown(21),
      EMPLOYER_MATCHING_FEATURES.coach(22),
      EMPLOYER_MATCHING_FEATURES.closeFits(23),
      EMPLOYER_MATCHING_FEATURES.alerts(24),
      EMPLOYER_MATCHING_FEATURES.benchmark(25),
      EMPLOYER_MATCHING_FEATURES.priorities(26),
      {
        // As on Standard: the candidates matching the company's live jobs
        // (was "Access to 20 Database CVs")
        key: 'feature.cv_unlock',
        label: '20 CV Unlocks for Candidates Matching Your Jobs',
        description: JOB_PLAN_CV_UNLOCKS,
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 20,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.top_search_visibility',
        label: 'Top Search Visibility & matched first',
        description: TOP_SEARCH_VISIBILITY,
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.unlimited_applications',
        label: 'Unlimited Applications',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.whatsapp_priority',
        label: 'Priority WhatsApp Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
      {
        key: 'feature.urgent_hiring_badge',
        label: 'Urgent Hiring Badge',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 70,
      },
      {
        key: 'feature.contact_details',
        label: 'Candidate Contact Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 80,
      },
      {
        // Webhooks & API (services/webhooks/plan.ts reads it), 11 Nov 2026
        key: 'feature.webhooks_api',
        label: 'Webhooks & API',
        description:
          'Send hiring events to your own systems and read your jobs and applications through the API.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 90,
      },
    ],
    resources: [
      { unit: ResourceUnit.JOB_POST, quantity: 3 },
      { unit: ResourceUnit.JOB_DAYS_LIVE, quantity: 30 },
      // Unlimited applications represented as a very high cap for ledger sanity
      { unit: ResourceUnit.APPLICATIONS, quantity: 1_000_000 },
      { unit: ResourceUnit.CV_UNLOCK, quantity: 20, carryForwardCap: 40 },
    ],
  },

  // ===========================================================
  // Talent Vault / HireDex CV Database
  // ===========================================================
  {
    code: 'CVDB_LITE',
    name: 'CV Lite',
    slug: 'cvdb-lite',
    category: PlanCategory.EMPLOYER_CV_DATABASE,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 1_99_900, // ₹1 999
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 15,
    displayOrder: 10,
    shortDescription: '200 CV unlocks + 500 search results, ranked by fit to your jobs',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.cv_db_access',
        label: 'CV Database Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 5,
      },
      EMPLOYER_MATCHING_FEATURES.fitRanking(7),
      {
        key: 'feature.cv_unlock',
        label: 'Access to 200 Database CVs',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 200,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.search_result',
        label: 'Up to 500 Search Results',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 500,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.basic_filters',
        label: 'Basic Filters',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.single_seat',
        label: 'Single User Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.cv_validity',
        label: '15 Days Validity',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 15,
        included: true,
        displayOrder: 50,
      },
      {
        // Webhooks & API (services/webhooks/plan.ts reads it), 11 Nov 2026
        key: 'feature.webhooks_api',
        label: 'Webhooks & API',
        description:
          'Send hiring events to your own systems and read your jobs and applications through the API.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 45,
      },
    ],
    resources: [
      { unit: ResourceUnit.CV_UNLOCK, quantity: 200, carryForwardCap: 100 },
      { unit: ResourceUnit.SEARCH_RESULT, quantity: 500 },
      { unit: ResourceUnit.SEAT, quantity: 1 },
    ],
  },
  {
    code: 'CVDB_PRO',
    name: 'CV Pro',
    slug: 'cvdb-pro',
    category: PlanCategory.EMPLOYER_CV_DATABASE,
    billingCycle: PlanBillingCycle.ONE_TIME,
    basePricePaise: 3_99_900, // ₹3 999
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 30,
    displayOrder: 20,
    highlight: true,
    badgeText: 'Recommended',
    shortDescription: '500 CV unlocks, advanced & match filters, close fits, contact details',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.cv_db_access',
        label: 'CV Database Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 5,
      },
      EMPLOYER_MATCHING_FEATURES.fitRanking(7),
      EMPLOYER_MATCHING_FEATURES.breakdown(31),
      EMPLOYER_MATCHING_FEATURES.closeFits(32),
      EMPLOYER_MATCHING_FEATURES.priorities(33),
      EMPLOYER_MATCHING_FEATURES.searchAlerts(34),
      {
        key: 'feature.cv_unlock',
        label: 'Access to 500 Database CVs',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 500,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.search_result',
        label: 'Up to 1500 Search Results',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 1500,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.advanced_filters',
        label: 'Advanced Filters',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.contact_details',
        label: 'Contact Details Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.priority_support',
        label: 'Priority Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.cv_validity',
        label: '30 Days Validity',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 30,
        included: true,
        displayOrder: 60,
      },
      {
        // Webhooks & API (services/webhooks/plan.ts reads it), 11 Nov 2026
        key: 'feature.webhooks_api',
        label: 'Webhooks & API',
        description:
          'Send hiring events to your own systems and read your jobs and applications through the API.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 55,
      },
    ],
    resources: [
      { unit: ResourceUnit.CV_UNLOCK, quantity: 500, carryForwardCap: 200 },
      { unit: ResourceUnit.SEARCH_RESULT, quantity: 1500 },
      { unit: ResourceUnit.SEAT, quantity: 1 },
    ],
  },
  {
    code: 'CVDB_ENTERPRISE',
    name: 'CV Enterprise',
    slug: 'cvdb-enterprise',
    category: PlanCategory.EMPLOYER_CV_ENTERPRISE_CUSTOM,
    billingCycle: PlanBillingCycle.CUSTOM,
    basePricePaise: 0, // custom — actual price set on accepted offer
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: null,
    displayOrder: 30,
    badgeText: 'Custom',
    shortDescription: '1000+ CV access, multi-user, bulk download — talk to sales',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    isCustom: true,
    requiresQuote: true,
    features: [
      {
        key: 'feature.cv_db_access',
        label: 'CV Database Access',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 5,
      },
      EMPLOYER_MATCHING_FEATURES.fitRanking(7),
      EMPLOYER_MATCHING_FEATURES.breakdown(21),
      EMPLOYER_MATCHING_FEATURES.closeFits(22),
      EMPLOYER_MATCHING_FEATURES.priorities(23),
      EMPLOYER_MATCHING_FEATURES.searchAlerts(24),
      {
        key: 'feature.cv_unlock_unlimited',
        label: '1000+ CV Access / Custom',
        kind: PlanFeatureKind.TEXT,
        textValue: 'Custom volume',
        included: true,
        displayOrder: 10,
      },
      {
        // The super-admin sets each company's search results on its offer, a
        // number or unlimited (quote.service enterpriseOfferFeatures, 22 Nov
        // 2026), so the card no longer promises unlimited. The key stays: the
        // plan granted as it is ("Grant plan") has no SEARCH_RESULT pool and
        // searches unmetered, as before.
        key: 'feature.search_unlimited',
        label: 'Custom Search Quota',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.multi_seat',
        label: 'Team accounts with roles & permissions',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.bulk_download',
        label: 'Bulk CV Download',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.dedicated_support',
        label: 'Dedicated Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.contact_sales',
        label: 'Contact Sales Team',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
      {
        // Webhooks & API (services/webhooks/plan.ts reads it), 11 Nov 2026
        key: 'feature.webhooks_api',
        label: 'Webhooks & API',
        description:
          'Send hiring events to your own systems and read your jobs and applications through the API.',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 45,
      },
    ],
    resources: [],
  },

  // ===========================================================
  // Assisted Hiring
  // ===========================================================
  {
    code: 'ASSIST_HIRING',
    name: 'Assisted Hiring',
    slug: 'assisted-hiring',
    category: PlanCategory.EMPLOYER_ASSISTED_HIRING,
    billingCycle: PlanBillingCycle.ONE_TIME,
    // Priced per quote since 27 Nov 2026 (docs/assisted-hiring-quotes/PLAN.md):
    // the card asks for a quote, and each accepted offer is its own hidden
    // plan in this category. The price stays as the old list price only.
    basePricePaise: 1_49_900,
    requiresQuote: true,
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 5,
    displayOrder: 10,
    shortDescription:
      'Tell us the roles you are hiring for: we price it to your need and deliver matched candidates on Hire Adda',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.assisted_hiring',
        label: 'Assisted Hiring Service',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 5,
      },
      {
        key: 'feature.requirement_call',
        label: 'Requirement Discussion Call',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 10,
      },
      {
        key: 'feature.role_support',
        label: 'Any number of roles, each with its vacancies',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 20,
      },
      {
        key: 'feature.post_setup_assist',
        label: 'Optional job post on Hire Adda (never required)',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.matched_profiles',
        // No numbers: they follow Settings, and the quote form shows them
        label: 'Matched candidates for every role, by its level and vacancies',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.fast_sourcing',
        label: 'Fast Candidate Sourcing',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.whatsapp_support',
        label: 'WhatsApp Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 60,
      },
      {
        key: 'feature.assistance_validity',
        label: '5 Days Assistance',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 5,
        included: true,
        displayOrder: 70,
      },
    ],
    resources: [{ unit: ResourceUnit.MATCHED_PROFILE_EMAIL, quantity: 5 }],
  },

  // ===========================================================
  // Vendor Connect (subscription)
  // ===========================================================
  {
    code: 'VENDOR_CONNECT',
    name: 'Hire Adda Vendor Connect',
    slug: 'vendor-connect',
    category: PlanCategory.VENDOR_CONNECT,
    // Every 15 days (22 Nov 2026; ₹199 a month before): a CUSTOM cycle is
    // validityDays long (subscription.service isRecurringPlan)
    billingCycle: PlanBillingCycle.CUSTOM,
    basePricePaise: 49_900, // ₹499 every 15 days
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    hsnCode: '998314',
    validityDays: 15,
    displayOrder: 10,
    shortDescription:
      '30 employer connects, hiring requirements and a vendor listing — auto-renews every 15 days',
    status: PlanStatus.ACTIVE,
    isPublic: true,
    features: [
      {
        key: 'feature.vendor_leads',
        label: 'Receive Hiring Requirements',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 10,
      },
      {
        // The employer marketplace: every employer on Hire Adda (22 Nov 2026)
        key: 'feature.vendor_client_match',
        label: 'Browse Every Employer on Hire Adda',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 20,
      },
      {
        // The connect credits (VENDOR_LEAD below): one unlocks an employer's contact for good
        key: 'feature.vendor_connects',
        label: '30 Employer Connects',
        description:
          "Unlock an employer's contact person, email and phone: 1 connect each, and it stays unlocked. Connects renew every 15 days and don't carry over.",
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 30,
        included: true,
        displayOrder: 15,
      },
      {
        key: 'feature.vendor_listing',
        label: 'Vendor Listing on Platform',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 30,
      },
      {
        key: 'feature.vendor_priority_leads',
        label: 'Priority Access to New Leads',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 40,
      },
      {
        key: 'feature.whatsapp_support',
        label: 'WhatsApp Support',
        kind: PlanFeatureKind.BOOLEAN,
        included: true,
        displayOrder: 50,
      },
      {
        key: 'feature.vendor_validity',
        label: '15 Days Validity (auto-renew)',
        kind: PlanFeatureKind.COUNTABLE,
        countableLimit: 15,
        included: true,
        displayOrder: 60,
      },
    ],
    resources: [
      // 30 employer connects a cycle, none carried over: they expire with the cycle
      { unit: ResourceUnit.VENDOR_LEAD, quantity: 30, carryForwardCap: 0 },
    ],
  },
];

async function main() {
  logger.info(`Seeding ${PLANS.length} plans...`);
  let createdOrUpdated = 0;
  for (const plan of PLANS) {
    try {
      await upsertPlanByCode(plan);
      createdOrUpdated += 1;
      logger.info(`✔ ${plan.code} — ${plan.name} (₹${plan.basePricePaise / 100})`);
    } catch (err) {
      logger.error(`✘ Failed to seed ${plan.code}`, err);
      throw err;
    }
  }
  logger.info(`Seeded ${createdOrUpdated}/${PLANS.length} plans`);

  // Seed default fraud rules (Phase 10) — idempotent upsert by name
  try {
    const { seedDefaultFraudRules } = await import('../services/fraud.service');
    await seedDefaultFraudRules();
  } catch (err) {
    logger.warn('Fraud rule seeding skipped', err);
  }
}

main()
  .then(async () => {
    await disconnectPrisma();
    process.exit(0);
  })
  .catch(async (err) => {
    logger.error('Plan seeding failed', err);
    await disconnectPrisma();
    process.exit(1);
  });
