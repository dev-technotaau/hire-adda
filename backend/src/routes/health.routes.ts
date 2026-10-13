import { Router } from 'express';
import { checkHealth, checkLiveness, checkReadiness } from '../controllers/health.controller';
import { optionalAuth } from '../middleware/auth';

const router = Router();

// optionalAuth lets signed-in admins see the details (see showDetails); probes
// send no token, so it costs them nothing.
router.get('/', optionalAuth, checkHealth);
router.get('/live', checkLiveness);
router.get('/ready', optionalAuth, checkReadiness);

export default router;
