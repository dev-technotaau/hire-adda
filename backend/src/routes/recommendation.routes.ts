import { requireTeamPermission } from '../middleware/team-permission';
import { Router } from 'express';
import * as recommendationController from '../controllers/recommendation.controller';
import * as employerMatchingController from '../controllers/employer-matching.controller';
import { HIRING_PRIORITIES, MAX_HIRING_PRIORITIES } from '../matching/hiring-priorities';
import { protect } from '../middleware/auth';
import { audit } from '../middleware/audit';
import { restrictTo } from '../middleware/rbac';
import { cache } from '../middleware/cache';
import { planGate } from '../middleware/plan-gate';
import { validate } from '../validators/validate';
import { DISMISS_REASONS } from '../matching/signals';
import { MATCH_PRIORITIES, MAX_PRIORITIES } from '../matching/priorities';
import { Role } from '@prisma/client';
import { z } from 'zod';

const router = Router();

router.use(protect);

// The candidate's matches (matching/engine.ts keeps the ordered list ten
// minutes; the route's cache is shorter, so a dismissal shows quickly)
router.get(
  '/jobs',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 60, perUser: true }),
  recommendationController.getRecommendedJobs
);
// How they fit one job (its page)
router.get(
  '/jobs/:jobId/match',
  restrictTo(Role.CANDIDATE),
  validate({ params: z.object({ jobId: z.string().uuid() }) }),
  cache({ ttl: 120, perUser: true }),
  recommendationController.getJobMatch
);
// Search pages (20 Nov 2026): a candidate's match on the jobs a page lists
// (the public jobs directory, a company's jobs tab: one page for everyone,
// so their badges come after it), searches to offer them, and how companies'
// open jobs fit them (the companies search's badges, "Companies hiring for
// you", "Best fit for you"). Briefly cached: a profile edit shows soon.
const idsQuery = validate({ query: z.object({ ids: z.string().max(4000) }) });
router.get(
  '/jobs/match',
  restrictTo(Role.CANDIDATE),
  idsQuery,
  cache({ ttl: 120, perUser: true }),
  recommendationController.matchListedJobs
);
router.get(
  '/searches',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 300, perUser: true }),
  recommendationController.getSuggestedSearches
);
router.get(
  '/companies/fit',
  restrictTo(Role.CANDIDATE),
  idsQuery,
  cache({ ttl: 120, perUser: true }),
  recommendationController.getCompanyFits
);
router.get(
  '/companies/search',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 60, perUser: true }),
  recommendationController.searchCompaniesForYou
);
router.get(
  '/companies',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 300, perUser: true }),
  recommendationController.getCompaniesForYou
);
// Candidate Premium (20 Nov 2026; matching/coach.ts, priorities.ts): the match
// coach for one job, jobs one step away, skill gaps for the target role, the
// candidate's priorities and where they stand among applicants. Each answer
// says itself what a free plan gets (engine.ts holdsPremium), so nothing here
// is a plan gate. Briefly cached: a profile edit shows soon.
router.get(
  '/jobs/one-step',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 120, perUser: true }),
  recommendationController.getOneStepJobs
);
router.get(
  '/jobs/:jobId/coach',
  restrictTo(Role.CANDIDATE),
  validate({ params: z.object({ jobId: z.string().uuid() }) }),
  cache({ ttl: 60, perUser: true }),
  recommendationController.getJobCoach
);
router.get(
  '/skill-gaps',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 300, perUser: true }),
  recommendationController.getSkillGaps
);
router.get('/priorities', restrictTo(Role.CANDIDATE), recommendationController.getMatchPriorities);
router.put(
  '/priorities',
  restrictTo(Role.CANDIDATE),
  validate({
    body: z.object({
      priorities: z.array(z.enum(MATCH_PRIORITIES)).max(MAX_PRIORITIES),
    }),
  }),
  recommendationController.setMatchPriorities
);
// Candidate Premium's matching for their career stage (STAGE-FEATURES FP1, EP2)
router.get(
  '/stage-coach',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 300, perUser: true }),
  recommendationController.getStageCoach
);
router.get(
  '/applications/standing',
  restrictTo(Role.CANDIDATE),
  validate({ query: z.object({ jobIds: z.string().max(4000) }) }),
  cache({ ttl: 120, perUser: true }),
  recommendationController.getApplicantStandings
);
router.post(
  '/jobs/:jobId/dismiss',
  restrictTo(Role.CANDIDATE),
  validate({
    params: z.object({ jobId: z.string().uuid() }),
    body: z.object({ reason: z.enum(DISMISS_REASONS).optional() }).optional(),
  }),
  recommendationController.dismissRecommendation
);
// "Recommended for you" on the Find Candidates page: part of the CV database,
// so its plan and its search results, as the search (9 Nov 2026; before, any
// employer with an open job got these, and they used no search results).
// Cached briefly: it says whose contacts are unlocked
router.get(
  '/candidates',
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('candidates.search'),
  planGate({
    require: ['feature.cv_db_access'],
    minResource: { unit: 'SEARCH_RESULT', amount: 1 },
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  cache({ ttl: 60, perUser: true }),
  recommendationController.getRecommendedCandidatesForEmployer
);
// A job's matched candidates (its page): for job-posting plans, whose CV
// unlocks are spent here, and live jobs only (9 Nov 2026: before, any
// employer got them for any job, drafts too, so copies made to order browsed
// the CV database). Cached briefly: it says whose contacts are unlocked
router.get(
  '/candidates/:jobId',
  restrictTo(Role.EMPLOYER, Role.ADMIN, Role.SUPER_ADMIN),
  requireTeamPermission('candidates.search'),
  planGate({
    require: ['feature.job_post'],
    skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
  }),
  cache({ ttl: 60, perUser: true }),
  recommendationController.getRecommendedCandidates
);

// The employer job plans' matching (20 Nov 2026; employer-matching.controller):
// the job coach on a job and while writing one, close fits, a job's hiring
// priorities, how it compares, and an applicant's or candidate's breakdown.
// Each answer says itself what the plan gets (engine.ts employerMay), so
// none is a plan gate. Briefly cached: an edit to the job shows soon.
const jobParams = validate({ params: z.object({ jobId: z.string().uuid() }) });
const text = (max: number) => z.string().max(max).nullish();
const texts = (max: number, items: number) => z.array(z.string().max(max)).max(items).optional();
router.get(
  '/employer/jobs/:jobId/coach',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.view'),
  jobParams,
  cache({ ttl: 120, perUser: true }),
  employerMatchingController.getJobCoach
);
router.post(
  '/employer/job-coach',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  validate({
    body: z.object({
      jobId: z.string().uuid().optional(),
      title: z.string().max(200),
      // The job's Role (28 Nov 2026, D9): another name for it, read as the title
      role: text(100),
      roleCategory: text(200),
      department: text(200),
      skillsRequired: texts(100, 50),
      niceToHaveSkills: texts(100, 50),
      location: text(300),
      additionalLocations: texts(200, 30),
      workMode: text(30),
      experienceMin: z.number().min(0).max(60).nullish(),
      experienceMax: z.number().min(0).max(60).nullish(),
      experienceLevel: text(30),
      salaryMin: z.number().min(0).max(1_000_000_000).nullish(),
      salaryMax: z.number().min(0).max(1_000_000_000).nullish(),
      salaryType: text(30),
      salaryDisclosed: z.boolean().nullish(),
      currency: text(10),
      type: text(30),
      functionalArea: text(60),
      industry: text(200),
      educationRequired: text(30),
      specificDegrees: texts(60, 30),
      shiftType: text(30),
      noticePeriodPreference: texts(30, 10),
      languagesRequired: z
        .array(z.object({ language: z.string().max(60) }))
        .max(20)
        .optional(),
      drivingLicenseRequired: text(30),
    }),
  }),
  employerMatchingController.draftJobCoach
);
router.get(
  '/employer/jobs/:jobId/close-fits',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('candidates.search'),
  jobParams,
  cache({ ttl: 120, perUser: true }),
  employerMatchingController.getCloseFits
);
router.get(
  '/employer/jobs/:jobId/priorities',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.view'),
  jobParams,
  employerMatchingController.getHiringPriorities
);
router.put(
  '/employer/jobs/:jobId/priorities',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.manage'),
  validate({
    params: z.object({ jobId: z.string().uuid() }),
    body: z.object({
      priorities: z.array(z.enum(HIRING_PRIORITIES)).max(MAX_HIRING_PRIORITIES),
    }),
  }),
  audit('JOB_UPDATE', 'JobPost', { idParam: 'jobId' }),
  employerMatchingController.setHiringPriorities
);
router.get(
  '/employer/jobs/:jobId/benchmark',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('jobs.view'),
  jobParams,
  cache({ ttl: 300, perUser: true }),
  employerMatchingController.getJobBenchmark
);
router.get(
  '/employer/applications/:applicationId/breakdown',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('applications.view'),
  validate({ params: z.object({ applicationId: z.string().uuid() }) }),
  cache({ ttl: 60, perUser: true }),
  employerMatchingController.getApplicationBreakdown
);
router.get(
  '/employer/candidates/:candidateId/breakdown',
  restrictTo(Role.EMPLOYER),
  requireTeamPermission('candidates.search'),
  validate({
    params: z.object({ candidateId: z.string().uuid() }),
    query: z.object({ jobId: z.string().uuid() }),
  }),
  cache({ ttl: 60, perUser: true }),
  employerMatchingController.getCandidateBreakdown
);

export default router;
