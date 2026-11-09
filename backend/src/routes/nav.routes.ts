import { Router } from 'express';
import { protect } from '../middleware/auth';
import * as navController from '../controllers/nav.controller';

const router = Router();

// The signed-in user's own numbers
router.use(protect);

/**
 * @openapi
 * /api/v1/nav/counters:
 *   get:
 *     tags: [Navigation]
 *     summary: Sidebar attention counters for the signed-in user
 *     description: >
 *       The work waiting in each staff queue the caller may open, and what a
 *       candidate or employer has to act on, keyed by counter. Counters the
 *       caller may not see, and any that could not be counted, are absent.
 *     security: [{ bearerAuth: [] }]
 */
router.get('/counters', navController.getNavCounters);

export default router;
