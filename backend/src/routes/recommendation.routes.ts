import { requireTeamPermission } from '../middleware/team-permission';
import { Router } from 'express';
import * as recommendationController from '../controllers/recommendation.controller';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { cache } from '../middleware/cache';
import { planGate } from '../middleware/plan-gate';
import { Role } from '@prisma/client';

const router = Router();

router.use(protect);

router.get(
  '/jobs',
  restrictTo(Role.CANDIDATE),
  cache({ ttl: 300, perUser: true }),
  recommendationController.getRecommendedJobs
);
router.post(
  '/jobs/:jobId/dismiss',
  restrictTo(Role.CANDIDATE),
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

export default router;
