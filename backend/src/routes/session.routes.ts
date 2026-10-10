import { Router } from 'express';
import { protect } from '../middleware/auth';
import { mfaLimiter } from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import { revokeOtherSessionsSchema } from '../schemas/session.schema';
import * as sessionController from '../controllers/session.controller';

const router = Router();
router.use(protect);

router.get('/', sessionController.listSessions);
router.get('/reauth', sessionController.getReauthMethods);
router.post('/reauth/email-code', mfaLimiter, sessionController.sendReauthCode);
router.delete('/:id', sessionController.revokeSession);
// Revoke all other sessions: takes the password or a verification code.
router.delete(
  '/',
  mfaLimiter,
  validate(revokeOtherSessionsSchema),
  sessionController.revokeAllSessions
);

export default router;
